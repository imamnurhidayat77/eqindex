// Wallet ledger + purchase split (docs/WALLET_PLAN.md, P0).
// Money rule: 10 platform / 10 organizer / 80 photographer, fractions of
// gross, admin-configurable. Without an active organizer on the event the
// organizer share stays with the platform.

const DEFAULT_PLATFORM_RATE = 0.10;
const DEFAULT_ORGANIZER_RATE = 0.10;

// Pure math, unit-tested: platform absorbs rounding pennies.
function computeSplit(grossCents, platformRate, organizerRate, hasOrganizer) {
  const gross = Math.max(0, Math.round(Number(grossCents) || 0));
  const photographer = Math.round(gross * (1 - platformRate - organizerRate));
  const organizer = hasOrganizer ? Math.round(gross * organizerRate) : 0;
  return {
    photographerPayout: photographer,
    organizerPayout: organizer,
    platformFee: gross - photographer - organizer,
  };
}

function parseRate(v, fallback) {
  if (v === undefined || v === null || String(v).trim() === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) return fallback;
  return n;
}

async function getRates(pool) {
  const { rows } = await pool.query(
    `SELECT key, value FROM admin_settings WHERE key = ANY($1)`,
    [['platform_commission_rate', 'organizer_share_rate']]
  ).catch(() => ({ rows: [] }));
  const get = (k) => rows.find((r) => r.key === k)?.value;
  let platform = parseRate(get('platform_commission_rate'), DEFAULT_PLATFORM_RATE);
  let organizer = parseRate(get('organizer_share_rate'), DEFAULT_ORGANIZER_RATE);
  if (platform + organizer > 1) { // never let the photographer go negative
    organizer = Math.max(0, 1 - platform);
  }
  return { platform, organizer };
}

// Resolve which event (and organizer) a purchase belongs to, across all
// four item types. Returns { event_id, organizer_id, organizer_user_id }
// with nulls when unresolvable — never throws for missing links.
async function resolvePurchaseContext(pool, purchase) {
  const empty = { event_id: null, organizer_id: null, organizer_user_id: null };
  try {
    let eventId = null;
    if (purchase.media_id) {
      const r = await pool.query('SELECT event_id FROM media WHERE id = $1', [purchase.media_id]);
      eventId = r.rows[0]?.event_id || null;
    } else if (purchase.package_id) {
      const r = await pool.query('SELECT event_id FROM packages WHERE id = $1', [purchase.package_id]);
      eventId = r.rows[0]?.event_id || null;
    } else if (purchase.reel_order_id) {
      const r = await pool.query('SELECT event_id FROM reel_orders WHERE id = $1', [purchase.reel_order_id]);
      eventId = r.rows[0]?.event_id || null;
    } else if (purchase.credit_bundle_id) {
      const r = await pool.query('SELECT event_id FROM credit_bundles WHERE id = $1', [purchase.credit_bundle_id]);
      eventId = r.rows[0]?.event_id || null;
    }
    if (!eventId) return empty;
    const o = await pool.query(
      `SELECT o.id AS organizer_id, o.user_id AS organizer_user_id
         FROM events e JOIN organizers o ON o.id = e.organizer_id
        WHERE e.id = $1 AND o.is_active`,
      [eventId]
    );
    if (!o.rows.length) return { ...empty, event_id: eventId };
    return { event_id: eventId, organizer_id: o.rows[0].organizer_id, organizer_user_id: o.rows[0].organizer_user_id };
  } catch (e) {
    // Never fail a paid purchase over this: log loudly so a skipped
    // organizer share gets noticed and can be backfilled.
    console.error('[wallet] resolvePurchaseContext failed:', e.message);
    return empty;
  }
}

// Pure: the platform keeps gross minus both payouts, minus the part of the
// buyer's discount that no sponsor budget funds (applied = billed later).
function platformFeeAfterDiscount(grossCents, split, discountCents, appliedCents) {
  const unfunded = Math.max(0, (Number(discountCents) || 0) - (Number(appliedCents) || 0));
  return grossCents - split.photographerPayout - split.organizerPayout - unfunded;
}

// Record the immutable split for a paid purchase and credit the organizer
// wallet. Idempotent: no-ops when platform_fee_cents is already set.
// Must be called right after the pending -> paid transition.
async function recordPurchaseSplit(pool, purchaseId, { rates } = {}) {
  const p = await pool.query('SELECT * FROM purchases WHERE id = $1', [purchaseId]);
  const row = p.rows[0];
  if (!row || row.status !== 'paid' || row.platform_fee_cents !== null) return null;
  const { platform, organizer } = rates || await getRates(pool);
  const ctx = await resolvePurchaseContext(pool, row);
  // Sponsor discount (Option 2): the photographer is paid on the FULL
  // original price; the platform absorbs the discount out of its own fee
  // and underwrites collection from the sponsor (billed later).
  const gross = row.original_amount_cents || row.amount_cents;
  const discount = row.sponsor_budget_id ? Math.max(0, gross - row.amount_cents) : 0;
  const split = computeSplit(gross, platform, organizer, !!ctx.organizer_id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // What the sponsor will be billed for. Checkout reserved it, so this is
    // normally the whole discount; a paused or overrun budget funds less.
    let applied = 0;
    if (row.sponsor_budget_id && discount > 0) {
      // Lock the budget so concurrent paid purchases can't overspend it.
      const b = await client.query('SELECT * FROM sponsor_budgets WHERE id = $1 FOR UPDATE', [row.sponsor_budget_id]);
      if (b.rows.length && b.rows[0].status === 'active') {
        const remaining = Number(b.rows[0].agreed_cents) - Number(b.rows[0].spent_cents);
        applied = Math.min(discount, Math.max(0, remaining));
        await client.query('UPDATE sponsor_budgets SET spent_cents = spent_cents + $2 WHERE id = $1', [row.sponsor_budget_id, applied]);
        await client.query(
          `INSERT INTO sponsored_redemptions (purchase_id, budget_id, discount_cents)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [purchaseId, row.sponsor_budget_id, applied]
        );
      }
    }
    split.platformFee = platformFeeAfterDiscount(gross, split, discount, applied);
    await client.query(
      `UPDATE purchases SET platform_fee_cents = $2, photographer_payout_cents = $3,
          organizer_payout_cents = $4, organizer_id = $5
        WHERE id = $1 AND platform_fee_cents IS NULL`,
      [purchaseId, split.platformFee, split.photographerPayout, split.organizerPayout, ctx.organizer_id]
    );
    if (split.organizerPayout > 0 && ctx.organizer_user_id) {
      const cur = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [ctx.organizer_user_id]);
      if (cur.rows.length) {
        const after = Number(cur.rows[0].balance_cents) + split.organizerPayout;
        await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [ctx.organizer_user_id, after]);
        await client.query(
          `INSERT INTO wallet_transactions
             (user_id, kind, amount_cents, balance_after_cents, purchase_id)
           VALUES ($1, 'organizer_share', $2, $3, $4)`,
          [ctx.organizer_user_id, split.organizerPayout, after, purchaseId]
        );
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return { ...split, organizer_id: ctx.organizer_id };
}

// Shared paid-transition side effects: webhook (single + batch) and inline
// full-balance payment. Marks pending -> paid, bumps media counters, flips
// service rows, records the 10/10/80 split. Returns the paid purchase rows.
async function markPurchasesPaid(pool, ids, { paymentIntent = null, auditFn = null } = {}) {
  const { rows } = await pool.query(
    `UPDATE purchases SET status = 'paid', stripe_payment_intent = COALESCE(stripe_payment_intent, $2)
      WHERE id = ANY($1::UUID[]) AND status = 'pending' RETURNING id, media_id, package_id`,
    [ids, paymentIntent]
  );
  for (const r of rows) {
    await pool.query(
      `UPDATE media SET purchase_count = purchase_count + 1 WHERE id = $1
        OR id IN (SELECT media_id FROM package_items WHERE package_id = $2)`,
      [r.media_id, r.package_id]
    );
    await pool.query(
      `UPDATE reel_orders SET status = 'pending' WHERE purchase_id = $1 AND status = 'awaiting_payment'`,
      [r.id]
    ).catch(() => {});
    await pool.query(
      `UPDATE credit_bundles SET status = 'active' WHERE purchase_id = $1 AND status = 'awaiting_payment'`,
      [r.id]
    ).catch(() => {});
    try {
      await recordPurchaseSplit(pool, r.id);
    } catch (e) { console.error('[paid] split failed:', e.message); }
  }
  if (rows.length && auditFn) await auditFn(rows);
  return rows;
}

// Reserve balance for a pending purchase. MUST run inside the caller's DB
// transaction after that transaction locked the user row
// (SELECT ... FOR UPDATE). Sufficiency is measured against balance MINUS
// holds from the user's other pending purchases, so concurrent checkouts
// can't overspend the same cents.
async function reserveBalance(client, userId, amountCents, purchaseId) {
  const amt = Math.round(Number(amountCents) || 0);
  if (amt <= 0) return 0;
  const held = await client.query(
    `SELECT COALESCE(SUM(balance_used_cents), 0)::INT AS held FROM purchases
      WHERE buyer_user_id = $1 AND status = 'pending' AND id <> $2`,
    [userId, purchaseId]
  );
  const bal = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!bal.rows.length) throw Object.assign(new Error('account not found'), { status: 404 });
  const available = Number(bal.rows[0].balance_cents) - Number(held.rows[0].held);
  if (amt > available) {
    throw Object.assign(new Error('insufficient balance for this checkout'), { status: 409 });
  }
  const after = Number(bal.rows[0].balance_cents) - amt;
  await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [userId, after]);
  await client.query(
    `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id)
     VALUES ($1, 'spend', $2, $3, $4)`,
    [userId, -amt, after, purchaseId]
  );
  return amt;
}

// Release an unpaid hold: cancel the pending purchase and return the
// reserved balance. Recorded as 'refund' with an explicit reason — this is
// a hold release, never a refund of a completed payment (those stay final).
async function releaseHold(pool, purchaseId, reason) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = await client.query(
      `SELECT buyer_user_id, balance_used_cents FROM purchases WHERE id = $1 AND status = 'pending'`,
      [purchaseId]
    );
    const row = p.rows[0];
    const amt = Number(row?.balance_used_cents) || 0;
    if (!row || amt <= 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const bal = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [row.buyer_user_id]);
    if (!bal.rows.length) {
      await client.query('ROLLBACK');
      return null;
    }
    const after = Number(bal.rows[0].balance_cents) + amt;
    await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [row.buyer_user_id, after]);
    await client.query(
      `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id, reason)
       VALUES ($1, 'refund', $2, $3, $4, $5)`,
      [row.buyer_user_id, amt, after, purchaseId, reason || 'cancelled unpaid hold']
    );
    await client.query(`UPDATE purchases SET status = 'cancelled', balance_used_cents = 0 WHERE id = $1`, [purchaseId]);
    await client.query('COMMIT');
    return { refunded_cents: amt };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Janitor: release unpaid holds older than maxAgeHours (default 24, past any
// realistic Stripe redirect). Best-effort; callers ignore failures.
async function expireHolds(pool, maxAgeHours = 24) {
  const { rows } = await pool.query(
    `SELECT id FROM purchases WHERE status = 'pending' AND balance_used_cents > 0
      AND created_at < NOW() - ($1 || ' hours')::INTERVAL LIMIT 100`,
    [String(maxAgeHours)]
  ).catch(() => ({ rows: [] }));
  let n = 0;
  for (const r of rows) {
    try {
      const out = await releaseHold(pool, r.id, 'expired unpaid hold');
      if (out) n++;
    } catch (e) { console.error('[wallet] expire hold failed:', e.message); }
  }
  return n;
}

// Sponsor discounts are pre-agreed budgets billed to the sponsor later, so
// the platform fronts the money. Cap one discount at half the price so a
// sponsor setting can never give photos away (Charles/Imam, 2026-11-24).
const MAX_SPONSOR_DISCOUNT_RATE = 0.5;
function cappedSponsorDiscount(discountCents, priceCents) {
  const d = Math.round(Number(discountCents) || 0);
  const cap = Math.floor((Number(priceCents) || 0) * MAX_SPONSOR_DISCOUNT_RATE);
  return Math.max(0, Math.min(d, cap));
}

// A sponsor never funds a discount on its own purchase: putting its own
// logo on a photo or item is not exposure it pays a buyer for (Imam,
// 2026-11-25). SQL for budget alias b, buyerParam is the buyer's user id
// placeholder (NULL for guests, who then keep the discount).
const notOwnSponsorSql = (buyerParam) =>
  `NOT EXISTS (SELECT 1 FROM sponsors own WHERE own.id = b.sponsor_id AND own.user_id = ${buyerParam}::UUID)`;

// Photo budget left (alias b): agreed - spent - discounts held by open
// checkouts. An unpaid checkout stops holding after PHOTO_HOLD_HOURS, the
// same age at which expireHolds releases wallet holds and Stripe sessions end.
const PHOTO_HOLD_HOURS = 24;
const PHOTO_BUDGET_LEFT_SQL = `(b.agreed_cents - b.spent_cents - COALESCE((SELECT SUM(GREATEST(0, h.original_amount_cents - h.amount_cents))
  FROM purchases h WHERE h.sponsor_budget_id = b.id AND h.status = 'pending'
    AND h.created_at > NOW() - INTERVAL '${PHOTO_HOLD_HOURS} hours'), 0))`;

// Reserve sponsor discounts for rows about to be inserted as pending, in
// the caller's transaction. Locks each budget (id order, no deadlocks) and
// refuses with 409 when open checkouts already hold what is left, so N
// parallel checkouts can never all take the last discount.
// items: [{ budgetId, originalCents, amount }]
async function reserveSponsorDiscounts(client, items) {
  const need = {};
  for (const it of items || []) {
    if (!it?.budgetId || !it.originalCents) continue;
    need[it.budgetId] = (need[it.budgetId] || 0) + Math.max(0, it.originalCents - it.amount);
  }
  for (const id of Object.keys(need).sort()) {
    await client.query('SELECT id FROM sponsor_budgets WHERE id = $1 FOR UPDATE', [id]);
    const { rows } = await client.query(
      `SELECT ${PHOTO_BUDGET_LEFT_SQL} AS left_cents FROM sponsor_budgets b WHERE b.id = $1`, [id]);
    if (!rows.length || Number(rows[0].left_cents) < need[id]) {
      throw Object.assign(new Error('the sponsor discount just ran out — reload to see the current price'), { status: 409 });
    }
  }
}

// SQL guard every "is this budget spendable" query shares (alias b).
const SPONSOR_BUDGET_LIVE_SQL = "b.status = 'active' AND (b.ends_on IS NULL OR b.ends_on >= CURRENT_DATE)";
// A budget funds either photo or merchandise discounts (migration 109).
const SPONSOR_BUDGET_KINDS = ['photo', 'merch'];
const budgetKindOf = (v) => (SPONSOR_BUDGET_KINDS.includes(v) ? v : 'photo');

// Late organizer claim: sales at an event with no linked organizer keep the
// organizer share inside platform_fee_cents. When an admin links an
// organizer within ORGANIZER_CLAIM_DAYS after the event ends, that share
// moves from the platform to the organizer. After the window it stays with
// the platform. Uses the current organizer rate (sale-time rate isn't stored).
const ORGANIZER_CLAIM_DAYS = 90;

// Pure: the share to move for one purchase, capped by what the platform
// actually kept (a sponsor discount can shrink the platform fee).
function lateOrganizerShare(grossCents, platformFeeCents, organizerRate) {
  const share = Math.round(Math.max(0, Number(grossCents) || 0) * (Number(organizerRate) || 0));
  return Math.max(0, Math.min(share, Number(platformFeeCents) || 0));
}

// Idempotent: purchases that already carry an organizer_id are skipped, so
// re-linking or relinking to someone else never pays twice.
async function releaseLateOrganizerShares(pool, eventId, { rates } = {}) {
  const { organizer: rate } = rates || await getRates(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ev = await client.query(
      `SELECT o.id AS organizer_id, o.user_id,
          (COALESCE(e.date_end, e.date_start) + $2::INT >= CURRENT_DATE) AS in_window
         FROM events e JOIN organizers o ON o.id = e.organizer_id
        WHERE e.id = $1 AND o.is_active`,
      [eventId, ORGANIZER_CLAIM_DAYS]);
    const org = ev.rows[0];
    if (!org || !org.in_window || !org.user_id || rate <= 0) {
      await client.query('ROLLBACK');
      return { released: 0, cents: 0, in_window: !!org?.in_window };
    }
    const { rows } = await client.query(
      `SELECT p.id, COALESCE(p.original_amount_cents, p.amount_cents) AS gross, p.platform_fee_cents
         FROM purchases p
        WHERE p.status = 'paid' AND p.organizer_id IS NULL AND p.platform_fee_cents IS NOT NULL
          AND (p.media_id IN (SELECT id FROM media WHERE event_id = $1)
            OR p.package_id IN (SELECT id FROM packages WHERE event_id = $1)
            OR p.reel_order_id IN (SELECT id FROM reel_orders WHERE event_id = $1)
            OR p.credit_bundle_id IN (SELECT id FROM credit_bundles WHERE event_id = $1))
        FOR UPDATE OF p`,
      [eventId]);
    const bal = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [org.user_id]);
    if (!bal.rows.length) { await client.query('ROLLBACK'); return { released: 0, cents: 0, in_window: true }; }
    let balance = Number(bal.rows[0].balance_cents);
    let released = 0, cents = 0;
    for (const r of rows) {
      const share = lateOrganizerShare(r.gross, r.platform_fee_cents, rate);
      await client.query(
        `UPDATE purchases SET organizer_id = $2, organizer_payout_cents = $3,
            platform_fee_cents = platform_fee_cents - $3 WHERE id = $1`,
        [r.id, org.organizer_id, share]);
      if (share <= 0) continue;
      balance += share;
      await client.query(
        `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id, event_id, reason)
         VALUES ($1, 'organizer_share', $2, $3, $4, $5, 'late claim: sale before your account was linked')`,
        [org.user_id, share, balance, r.id, eventId]);
      released++; cents += share;
    }
    await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [org.user_id, balance]);
    await client.query('COMMIT');
    return { released, cents, in_window: true };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Pure: what undoing one refunded or charged-back purchase moves. The
// organizer gives back its share (only what is still in its wallet, the
// rest is a shortfall for an admin), an unbilled sponsor discount is
// released, a billed one is left for a manual credit note, and the buyer
// gets their wallet cents back only on a refund (never on a chargeback,
// where the bank already returned the card part).
function planReversal({ organizerPayout, organizerBalance, balanceUsed, redemption, returnBalance }) {
  const owed = Math.max(0, Number(organizerPayout) || 0);
  const take = Math.min(owed, Math.max(0, Number(organizerBalance) || 0));
  const disc = Math.max(0, Number(redemption?.discount_cents) || 0);
  return {
    organizerDebit: take,
    organizerShortfall: owed - take,
    sponsorRelease: redemption && !redemption.bill_id ? disc : 0,
    sponsorBilled: redemption && redemption.bill_id ? disc : 0,
    buyerCredit: returnBalance ? Math.max(0, Number(balanceUsed) || 0) : 0,
  };
}

// Undo the money side effects of a purchase that just went paid -> refunded
// (Stripe refund or dispute). Photographer payouts already drop out because
// settlement only sums status = 'paid'. Idempotent per purchase.
async function reversePurchase(pool, purchaseId, { reason, returnBalance = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = await client.query(
      `SELECT id, status, organizer_id, organizer_payout_cents, buyer_user_id, balance_used_cents
         FROM purchases WHERE id = $1 FOR UPDATE`, [purchaseId]);
    const row = p.rows[0];
    const seen = await client.query(
      `SELECT 1 FROM wallet_transactions WHERE purchase_id = $1 AND reason LIKE 'reversal:%' LIMIT 1`, [purchaseId]);
    if (!row || row.status !== 'refunded' || seen.rows.length) {
      await client.query('ROLLBACK');
      return null;
    }
    const note = `reversal: ${reason || 'payment reversed'}`;
    let orgUser = null, orgBalance = 0;
    if (row.organizer_id && Number(row.organizer_payout_cents) > 0) {
      const o = await client.query(
        `SELECT u.id, u.balance_cents FROM organizers o JOIN users u ON u.id = o.user_id
          WHERE o.id = $1 FOR UPDATE OF u`, [row.organizer_id]);
      if (o.rows.length) { orgUser = o.rows[0].id; orgBalance = Number(o.rows[0].balance_cents); }
    }
    const red = await client.query(
      'SELECT budget_id, discount_cents, bill_id FROM sponsored_redemptions WHERE purchase_id = $1 FOR UPDATE', [purchaseId]);
    const plan = planReversal({
      organizerPayout: orgUser ? row.organizer_payout_cents : 0,
      organizerBalance: orgBalance,
      balanceUsed: row.buyer_user_id ? row.balance_used_cents : 0,
      redemption: red.rows[0] || null,
      returnBalance,
    });
    if (plan.organizerDebit > 0) {
      const after = orgBalance - plan.organizerDebit;
      await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [orgUser, after]);
      await client.query(
        `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id, reason)
         VALUES ($1, 'adjust', $2, $3, $4, $5)`, [orgUser, -plan.organizerDebit, after, purchaseId, note]);
    }
    if (plan.sponsorRelease > 0) {
      const bid = red.rows[0].budget_id;
      await client.query('SELECT id FROM sponsor_budgets WHERE id = $1 FOR UPDATE', [bid]);
      await client.query('UPDATE sponsor_budgets SET spent_cents = GREATEST(0, spent_cents - $2) WHERE id = $1', [bid, plan.sponsorRelease]);
      await client.query('DELETE FROM sponsored_redemptions WHERE purchase_id = $1 AND bill_id IS NULL', [purchaseId]);
    }
    if (plan.buyerCredit > 0) {
      const b = await client.query('SELECT balance_cents FROM users WHERE id = $1 FOR UPDATE', [row.buyer_user_id]);
      if (b.rows.length) {
        const after = Number(b.rows[0].balance_cents) + plan.buyerCredit;
        await client.query('UPDATE users SET balance_cents = $2 WHERE id = $1', [row.buyer_user_id, after]);
        await client.query(
          `INSERT INTO wallet_transactions (user_id, kind, amount_cents, balance_after_cents, purchase_id, reason)
           VALUES ($1, 'refund', $2, $3, $4, $5)`, [row.buyer_user_id, plan.buyerCredit, after, purchaseId, note]);
      }
    }
    await client.query('COMMIT');
    if (plan.organizerShortfall > 0 || plan.sponsorBilled > 0) {
      console.error('[reversal] needs an admin', { purchaseId, ...plan });
    }
    return plan;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ---- Stripe card fee (Imam, 2026-11-29) ----
// The photographer, as the seller, pays the card fee out of their share.
// Platform and organizer keep their full rate of gross. Stripe charges one fee
// per charge, so a cart's fee is shared across its purchases in proportion to
// the cents each put on the card (largest remainder, sums exactly).
// rows: [{ id, stripe_amount_cents }] -> { [id]: feeCents }
function allocateStripeFee(feeCents, rows) {
  const fee = Math.max(0, Math.round(Number(feeCents) || 0));
  const list = (rows || []).map((r) => ({ id: r.id, card: Math.max(0, Math.round(Number(r.stripe_amount_cents) || 0)) }));
  const total = list.reduce((s, r) => s + r.card, 0);
  const out = {};
  if (!list.length) return out;
  if (total <= 0) { for (const r of list) out[r.id] = 0; return out; }
  let given = 0;
  const parts = list.map((r) => {
    const exact = (fee * r.card) / total;
    const whole = Math.floor(exact);
    given += whole;
    return { id: r.id, whole, rest: exact - whole };
  });
  parts.sort((a, b) => b.rest - a.rest);
  for (let i = 0; i < fee - given; i++) parts[i % parts.length].whole += 1;
  for (const p of parts) out[p.id] = p.whole;
  return out;
}

// Stripe NZ domestic card rate, only for rows whose real fee is not recorded.
const STRIPE_EST_RATE = 0.0175;
const STRIPE_EST_FIXED_CENTS = 30;
// SQL for one purchase's card fee (alias pu): the recorded fee, else an
// estimate on the card part only (no card part = no fee).
const STRIPE_FEE_SQL = `COALESCE(pu.stripe_fee_cents, CASE WHEN COALESCE(pu.stripe_amount_cents, pu.amount_cents) > 0
  THEN (ROUND(COALESCE(pu.stripe_amount_cents, pu.amount_cents) * ${STRIPE_EST_RATE}) + ${STRIPE_EST_FIXED_CENTS})::INT ELSE 0 END)`;

// True when STRIPE_FEE_SQL had to estimate (a card part with no recorded fee).
const STRIPE_FEE_ESTIMATED_SQL = '(pu.stripe_fee_cents IS NULL AND COALESCE(pu.stripe_amount_cents, pu.amount_cents) > 0)';

// Pure: what the photographer actually receives for one paid purchase.
// Never below zero: a fee bigger than the share stays a platform cost.
function photographerNetCents(shareCents, stripeFeeCents) {
  return Math.max(0, (Number(shareCents) || 0) - Math.max(0, Number(stripeFeeCents) || 0));
}

// Store the real fee of one Stripe charge on the purchases it paid for.
// Only fills rows that have no fee yet, so webhook retries are harmless.
async function recordStripeFee(pool, purchaseIds, feeCents) {
  if (!purchaseIds?.length || !Number.isFinite(Number(feeCents))) return null;
  const { rows } = await pool.query(
    'SELECT id, stripe_amount_cents, amount_cents FROM purchases WHERE id = ANY($1::UUID[])', [purchaseIds]);
  const split = allocateStripeFee(feeCents, rows.map((r) => ({ id: r.id, stripe_amount_cents: r.stripe_amount_cents ?? r.amount_cents })));
  for (const [id, cents] of Object.entries(split)) {
    await pool.query('UPDATE purchases SET stripe_fee_cents = $2 WHERE id = $1 AND stripe_fee_cents IS NULL', [id, cents]);
  }
  return split;
}

module.exports = { computeSplit, getRates, resolvePurchaseContext, recordPurchaseSplit, markPurchasesPaid, reserveBalance, releaseHold, expireHolds,
  ORGANIZER_CLAIM_DAYS, lateOrganizerShare, releaseLateOrganizerShares,
  MAX_SPONSOR_DISCOUNT_RATE, cappedSponsorDiscount, SPONSOR_BUDGET_LIVE_SQL,
  PHOTO_HOLD_HOURS, PHOTO_BUDGET_LEFT_SQL, reserveSponsorDiscounts, platformFeeAfterDiscount, planReversal, reversePurchase, SPONSOR_BUDGET_KINDS, budgetKindOf, notOwnSponsorSql,
  allocateStripeFee, STRIPE_FEE_SQL, STRIPE_FEE_ESTIMATED_SQL, photographerNetCents, recordStripeFee };
