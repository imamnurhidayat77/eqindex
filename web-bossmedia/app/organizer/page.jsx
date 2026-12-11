'use client';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { nzdc, studio } from '../../lib/studio';
import { useAuthed } from '../../lib/use-authed';
import { Icon, SiteFooter, SiteHeader } from '../../components/figma';
import QrPosterModal from '../../components/QrPosterModal';
import EventFormDrawer from '../../components/EventFormDrawer';
import OrganizerHeader from '../../components/OrganizerHeader';
import { useDocumentTitle } from '../../lib/use-document-title';
import { fmtRange } from '../../lib/format';
import { fmtDay } from '../../lib/studio-format.mjs';
import { daysUntil, eventStatus, sharePercent, splitEvents } from '../../lib/organizer-events.mjs';
import { walletKindLabel, walletTxLabel } from '../../lib/wallet-labels.mjs';
import s from '../../components/Organizer.module.css';
import { canActAs } from '../../lib/roles.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function OrganizerPage() {
  useDocumentTitle('Organizer');
  const { user, loading } = useAuthed();
  const state = loading ? 'loading'
    : !user ? 'login'
    : (canActAs(user, 'ORGANIZER') ? 'ok' : 'denied');

  if (state === 'loading') {
    return <div className="studio-page"><main className="section-gutter st-hero"><p className="eyebrow">Organizers</p><p style={{ color: '#777' }}>Loading…</p></main></div>;
  }
  if (state === 'login') {
    return (
      <div className="studio-page"><main className="section-gutter st-hero">
        <p className="eyebrow">Organizers</p><h1>Sign in first.</h1>
        <p>This dashboard needs an organizer account. <Link href="/register/organizer">Apply here</Link>.</p>
        <p style={{ marginTop: 20 }}><Link href="/login?next=/organizer" className="st-btn">Sign in</Link></p>
      </main></div>
    );
  }
  if (state === 'denied') {
    return (
      <div className="studio-page"><main className="section-gutter st-hero">
        <p className="eyebrow">Organizers</p><h1>Not your dashboard.</h1>
        <p>Signed in as {user?.email}. This needs an organizer account. <Link href="/register/organizer">Apply here</Link>.</p>
      </main></div>
    );
  }
  // useSearchParams needs a Suspense boundary in the app router.
  return <Suspense fallback={null}><Dashboard user={user} /></Suspense>;
}

function Dashboard({ user }) {
  const router = useRouter();
  const tab = useSearchParams().get('tab') === 'balance' ? 'balance' : 'events';
  const [rows, setRows] = useState(null);
  const [wallet, setWallet] = useState(undefined);
  const [msg, setMsg] = useState(null);
  const [drawer, setDrawer] = useState(null); // { event } (event null = new)
  const [fresh, setFresh] = useState(null);
  const [claims, setClaims] = useState([]);

  const share = sharePercent(wallet?.organizer_share_rate);
  const loadWallet = useCallback(() => {
    studio.get('/api/my/wallet').then(setWallet).catch(() => setWallet(null));
  }, []);
  useEffect(() => {
    studio.get('/api/organizer/events').then((r) => setRows(r || []))
      .catch((e) => { setRows([]); setMsg({ err: true, text: e.message }); });
    studio.get('/api/organizer/claims').then((r) => setClaims(Array.isArray(r) ? r : [])).catch(() => setClaims([]));
    loadWallet();
  }, [loadWallet]);

  function onSaved(ev, how) {
    setRows((xs) => (how === 'created' ? [ev, ...(xs || [])] : (xs || []).map((x) => (x.id === ev.id ? { ...x, ...ev } : x))));
    setDrawer(null);
    setFresh(ev.id);
    if (tab !== 'events') router.replace('/organizer', { scroll: false });
    setMsg({ text: SAVED_MESSAGE[how]?.(ev) || 'Changes saved.' });
  }

  function onClaimed(c) {
    setDrawer(null);
    if (c?.id) setClaims((xs) => [{ ...c, status: 'pending' }, ...xs.filter((x) => x.id !== c.id)]);
    setMsg({ text: `Claim sent for ${c?.event_name || 'that event'}. Boss Media will link it to you, usually within a day.` });
  }

  const firstName = user?.name?.split(' ')[0] || 'organizer';
  return (
    <div className="studio-page">
      <SiteHeader />
      <main className="section-gutter">
        <OrganizerHeader active={tab} title="My events."
          lead={`Kia ora, ${firstName}. List your shows, and earn on every photo sold at them.`}
          action={(
            <button type="button" className={`st-btn ${s.press}`} onClick={() => setDrawer({ event: null })}>
              <span className={s.plus} aria-hidden="true">+</span> New event
            </button>
          )} />

        {msg && <p className={msg.err ? s.alert : s.notice} role={msg.err ? 'alert' : 'status'}>{msg.text}</p>}
        {tab === 'events' && <ClaimList claims={claims} />}

        {tab === 'events' && (
          <EventsTab rows={rows} wallet={wallet} fresh={fresh} share={share}
            onNew={() => setDrawer({ event: null })}
            onEdit={(ev) => setDrawer({ event: ev })}
            onQrMinted={(id, code) => setRows((xs) => xs.map((x) => (x.id === id ? { ...x, upload_code: code } : x)))}
            onError={(text) => setMsg({ err: true, text })} />
        )}
        {tab === 'balance' && <BalanceTab wallet={wallet} share={share} />}
      </main>
      <SiteFooter />
      {drawer && (
        <EventFormDrawer key={drawer.event?.id || 'new'} event={drawer.event} share={share}
          onClose={() => setDrawer(null)} onSaved={onSaved} onClaimed={onClaimed} />
      )}
    </div>
  );
}

/* ---------------- events ---------------- */
function EventsTab({ rows, wallet, fresh, share, onNew, onEdit, onQrMinted, onError }) {
  const [view, setView] = useState(null);
  const [qr, setQr] = useState(null);
  const [qrBusy, setQrBusy] = useState(null);

  if (rows === null) return <div className={s.skeleton} aria-busy="true" aria-label="Loading events" />;
  if (!rows.length) return <EmptyState onNew={onNew} share={share} />;

  const { current, past } = splitEvents(rows);
  const active = view || (current.length ? 'current' : 'past');
  const list = active === 'current' ? current : past;
  const totals = rows.reduce((t, ev) => ({
    photos: t.photos + (Number(ev.photo_count) || 0),
    gross: t.gross + (Number(ev.gross_cents) || 0),
  }), { photos: 0, gross: 0 });

  // Venue QR: mints the event's upload code on first use (idempotent).
  async function showQr(ev) {
    if (qrBusy) return;
    if (ev.upload_code) { setQr({ event: ev, code: ev.upload_code }); return; }
    setQrBusy(ev.id);
    try {
      const j = await studio.post(`/api/organizer/events/${ev.id}/upload-code`, {});
      const code = j?.data?.upload_code || j?.upload_code;
      if (!code) throw new Error('Could not make a QR code. Try again.');
      onQrMinted(ev.id, code);
      setQr({ event: ev, code });
    } catch (e) { onError(e.message); }
    setQrBusy(null);
  }

  return (
    <>
      <dl className={s.kpis}>
        <div className={s.kpi}><dt>Upcoming</dt><dd>{current.length}</dd><span>{current.length === 1 ? 'event' : 'events'} live or ahead</span></div>
        <div className={s.kpi}><dt>Photos published</dt><dd>{totals.photos.toLocaleString('en-NZ')}</dd><span>across all your events</span></div>
        <div className={s.kpi}><dt>Photo sales</dt><dd>{nzdc(totals.gross)}</dd><span>gross at your events</span></div>
        <div className={s.kpi}><dt>Your balance</dt><dd>{wallet === undefined ? '…' : nzdc(wallet?.balance_cents || 0)}</dd>
          <Link href="/organizer/volunteers" className={s.kpiLink}>Share with crew <Icon name="arrow" size={13} /></Link></div>
      </dl>

      <div className={s.listHead}>
        <div className={s.segment} role="group" aria-label="Show events">
          <button type="button" aria-pressed={active === 'current'} onClick={() => setView('current')}>Upcoming <b>{current.length}</b></button>
          <button type="button" aria-pressed={active === 'past'} onClick={() => setView('past')}>Past <b>{past.length}</b></button>
        </div>
      </div>

      {!list.length ? (
        <p className={s.listEmpty}>
          {active === 'current' ? <>Nothing coming up. <button type="button" onClick={onNew}>List your next show</button></> : 'No past events yet.'}
        </p>
      ) : (
        <ul className={s.events}>
          {list.map((ev) => (
            <EventCard key={ev.id} ev={ev} fresh={fresh === ev.id} qrBusy={qrBusy === ev.id}
              onQr={() => showQr(ev)} onEdit={() => onEdit(ev)} />
          ))}
        </ul>
      )}
      {qr && <QrPosterModal qr={qr} onClose={() => setQr(null)} />}
    </>
  );
}

const SAVED_MESSAGE = {
  created: (ev) => `${ev.name} is submitted. Boss Media will check it, usually within a day, and it goes public once approved.`,
  resubmitted: (ev) => `${ev.name} is sent for review again.`,
};

function statusChip(ev) {
  if (ev.review_status === 'pending') return { status: 'review', label: 'Waiting for review' };
  if (ev.review_status === 'rejected') return { status: 'rejected', label: 'Not approved' };
  const status = eventStatus(ev);
  if (status === 'live') return { status, label: 'Live now' };
  if (status === 'past') return { status, label: 'Finished' };
  const n = daysUntil(ev.date_start);
  return { status, label: n === 1 ? 'Tomorrow' : `In ${n} days` };
}

// Claims on existing events: waiting ones, plus decisions from the last 30 days.
const CLAIM_LABEL = { pending: 'Waiting for review', approved: 'Approved', rejected: 'Not approved' };
function ClaimList({ claims }) {
  const shown = (claims || []).filter((c) => c.status !== 'approved');
  if (!shown.length) return null;
  return (
    <section className={s.claims} aria-labelledby="claims-title">
      <h2 id="claims-title">Your claims</h2>
      <ul>
        {shown.map((c) => (
          <li key={c.id}>
            <div>
              <strong>{c.event_name}</strong>
              <span>{[c.venue, c.date_start && fmtRange(c.date_start, c.date_end || c.date_start)].filter(Boolean).join(' · ')}</span>
              {c.status === 'rejected' && c.decided_note && <span>Boss Media: {c.decided_note}</span>}
            </div>
            <span className={s.chip} data-status={c.status === 'pending' ? 'review' : 'rejected'}>{CLAIM_LABEL[c.status]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EventCard({ ev, fresh, qrBusy, onQr, onEdit }) {
  const start = String(ev.date_start || '').slice(0, 10);
  const chip = statusChip(ev);
  const where = [ev.venue, ev.region].filter(Boolean).join(' · ');
  return (
    <li className={s.event} data-fresh={fresh || undefined}>
      <div className={s.dateTile} aria-hidden="true">
        <span>{MONTHS[Number(start.slice(5, 7)) - 1] || '—'}</span>
        <strong>{Number(start.slice(8, 10)) || '—'}</strong>
      </div>
      <div className={s.eventMain}>
        <div className={s.eventTitle}>
          <h3>{ev.name}</h3>
          <span className={s.chip} data-status={chip.status}>{chip.label}</span>
        </div>
        <p className={s.eventMeta}>{fmtRange(ev.date_start, ev.date_end)}{where && <> · {where}</>}</p>
        {ev.review_status === 'rejected' && ev.review_note && <p className={s.eventMeta}>Boss Media: {ev.review_note}</p>}
      </div>
      <dl className={s.eventStats}>
        <div><dt>Photos</dt><dd>{Number(ev.photo_count || 0).toLocaleString('en-NZ')}</dd></div>
        <div><dt>Sales</dt><dd>{nzdc(ev.gross_cents || 0)}</dd></div>
      </dl>
      <div className={s.eventActions}>
        {!ev.review_status && ev.slug && <Link href={`/events/${ev.slug}`} className={s.action}>View page</Link>}
        {!ev.review_status && (
          <button type="button" className={s.action} onClick={onQr} disabled={qrBusy}
            title="Printable QR so spectators can upload their photos">{qrBusy ? 'Making QR…' : 'Venue QR'}</button>
        )}
        <button type="button" className={s.action} onClick={onEdit}>Edit</button>
      </div>
    </li>
  );
}

function EmptyState({ onNew, share }) {
  return (
    <section className={s.empty} aria-labelledby="empty-title">
      <p className={s.emptyEyebrow}>No events yet</p>
      <h2 id="empty-title">List your first show.</h2>
      <p className={s.emptyLead}>It takes about a minute. Here is what happens next.</p>
      <ol className={s.steps}>
        <li><b>1</b><div><strong>List the show</strong><span>Name, venue and dates. Boss Media checks it, usually within a day. Already listed? Claim it instead.</span></div></li>
        <li><b>2</b><div><strong>Riders pre-book</strong><span>Once Boss Media opens pre-book for your show, riders book photo and video coverage before the day.</span></div></li>
        <li><b>3</b><div><strong>You earn {share}</strong><span>Of every photo, video and credit sale at the event, to share with your volunteers.</span></div></li>
      </ol>
      <button type="button" className={`st-btn ${s.press}`} onClick={onNew}>
        <span className={s.plus} aria-hidden="true">+</span> Create your first event
      </button>
    </section>
  );
}

/* ---------------- balance: organizer share ledger ---------------- */
function BalanceTab({ wallet, share }) {
  if (wallet === undefined) return <div className={s.skeleton} aria-busy="true" aria-label="Loading balance" />;
  if (wallet === null) return <p className={s.alert} role="alert">Could not load your balance. Refresh to try again.</p>;
  const tx = wallet.transactions || [];
  return (
    <>
      <div className={s.balance}>
        <div>
          <p className={s.balanceLabel}>Available balance</p>
          <strong className={s.balanceValue}>{nzdc(wallet.balance_cents)}</strong>
          <p className={s.balanceNote}>{share === 'a share' ? 'Your share' : share} of every sale at your events lands here. It can’t be cashed out. Share it with your crew so they can buy photos.</p>
        </div>
        <Link href="/organizer/volunteers" className="st-btn">Share with volunteers <Icon name="arrow" size={15} /></Link>
      </div>
      <div className={`st-card table-scroll ${s.ledger}`}>
        <table className="st-table">
          <thead><tr><th>What</th><th>Note</th><th>Date</th><th className={s.num}>Amount</th></tr></thead>
          <tbody>
            {tx.map((t, i) => {
              const cents = Number(t.amount_cents);
              return (
                <tr key={`${t.created_at}-${i}`}>
                  <td>{walletKindLabel(t.kind)}</td>
                  <td className={s.muted}>{t.kind === 'grant' || t.kind === 'grant_received' ? walletTxLabel(t) : (t.reason || '—')}</td>
                  <td className={s.muted}>{fmtDay(t.created_at)}</td>
                  <td className={s.num} data-neg={cents < 0 || undefined}>{cents < 0 ? '−' : '+'}{nzdc(Math.abs(cents))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!tx.length && <p className={s.ledgerEmpty}>No movements yet. Your share appears here after the first photo sale at one of your events.</p>}
      </div>
    </>
  );
}
