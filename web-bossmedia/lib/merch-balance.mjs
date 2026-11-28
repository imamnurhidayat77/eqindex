// Account balance on a merch order. Same rule as the API (balanceToApply in
// api/src/routes/merch.js): take the balance up to the total, but never
// leave a card remainder below Stripe's NZ$0.50 minimum.
export const STRIPE_MIN_CENTS = 50;

export function balanceToApply(balanceCents, totalCents) {
  const total = Math.max(0, Math.round(Number(totalCents) || 0));
  const bal = Math.max(0, Math.round(Number(balanceCents) || 0));
  if (bal >= total) return total;
  return total - bal >= STRIPE_MIN_CENTS ? bal : Math.max(0, total - STRIPE_MIN_CENTS);
}

// What the pay card shows: how much balance goes on the order, what the
// card pays, and whether the buyer still gets to choose.
// order: { totalCents, balanceUsedCents, yourBalanceCents }, useBalance: the switch.
export function payPlan(order, useBalance) {
  const total = Number(order?.totalCents) || 0;
  const already = Number(order?.balanceUsedCents) || 0;
  if (already > 0) return { locked: true, choice: false, balance: already, card: Math.max(0, total - already) };
  const mine = Number(order?.yourBalanceCents) || 0;
  const take = balanceToApply(mine, total);
  const choice = take > 0;
  const balance = choice && useBalance ? take : 0;
  return { locked: false, choice, available: mine, balance, card: total - balance };
}
