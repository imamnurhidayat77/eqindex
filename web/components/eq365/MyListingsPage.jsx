'use client';
// My listings on EQ365: every tack listing the signed-in rider posted, with
// its status and what they can do next (edit, mark as sold, remove, view).
// Scope is the session user (GET /api/my-listings). Removing asks first.
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { priceLabel } from '../../lib/eq365.mjs';
import { listingState } from '../../lib/eq365-sell.mjs';
import { eqxCall } from '../../lib/eqx-api';
import { useAuth } from '../auth';
import { useConfirm } from '../useConfirm';
import css from './sell.module.css';

const SELL = '/eq365/sell';
const FILTERS = [['all', 'All'], ['live', 'Live'], ['draft', 'Pending review'], ['sold', 'Sold']];
const DATE = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
const NOTES = {
  posted: 'Thanks, your listing is in. The EQ365 team checks it, usually within a day, and you get an email when it is live.',
  saved: 'Your changes are saved.',
};

function Row({ l, onSold, onRemove }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const state = listingState(l);
  async function run(kind, fn) {
    if (busy) return;
    setBusy(kind); setErr('');
    try { await fn(); } catch (e) { setErr(e.message); setBusy(''); }
  }
  return (
    <li className={css.row} data-busy={!!busy}>
      {l.images?.[0] ? <img src={l.images[0]} alt="" className={css.rowImg} loading="lazy" /> : <span className={css.rowImg} />}
      <div className={css.rowBody}>
        <span className={css.badge} data-state={state.key}>{state.label}</span>
        <p className={css.rowTitle}>{l.title}</p>
        <span className={css.rowPrice}>{priceLabel(l)}</span>
        <span className={css.rowMeta}>{[l.category?.name, l.region, l.created_at && `Posted ${DATE.format(new Date(l.created_at))}`].filter(Boolean).join(' · ')}</span>
        {err && <p role="alert" className={css.err}>{err}</p>}
      </div>
      <div className={css.actions}>
        {l.status === 'live' && <Link href={`/eq365/p/${l.slug}`} className={css.action}>View</Link>}
        {l.status !== 'sold' && <Link href={`${SELL}?edit=${l.id}`} className={css.action}>Edit</Link>}
        {l.status === 'live' && (
          <button type="button" className={css.action} disabled={!!busy} onClick={() => run('sold', () => onSold(l))}>{busy === 'sold' ? 'Saving…' : 'Mark as sold'}</button>
        )}
        <button type="button" className={`${css.action} ${css.danger}`} disabled={!!busy} onClick={() => run('remove', () => onRemove(l))}>{busy === 'remove' ? 'Removing…' : 'Remove'}</button>
      </div>
    </li>
  );
}

export default function MyListingsPage() {
  const { user, loading } = useAuth();
  const params = useSearchParams();
  const note = NOTES[['posted', 'saved'].find((k) => params.get(k))];
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('all');
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    if (!user) return;
    eqxCall('/api/my-listings').then((r) => setRows(r.filter((x) => x.market === 'market'))).catch((e) => { setErr(e.message); setRows([]); });
  }, [user?.id]);

  async function close(l, status) {
    await eqxCall(`/api/my-listings/${l.id}/close`, { method: 'POST', body: { status } });
    setRows((list) => (status === 'archived' ? list.filter((x) => x.id !== l.id) : list.map((x) => (x.id === l.id ? { ...x, status } : x))));
  }
  async function remove(l) {
    const ok = await confirm({ title: 'Remove this listing?', body: `"${l.title}" comes off EQ365 and out of your listings. Buyers can no longer message you about it.`, confirmLabel: 'Remove listing' });
    if (ok) await close(l, 'archived');
    else throw Object.assign(new Error(''), { quiet: true });
  }

  if (loading) return <div className={`${css.sk} mt-2 h-64 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />;
  if (!user) {
    return (
      <section className={`${css.empty} mt-2`}>
        <h1 className={css.emptyTitle}>Log in to see your listings</h1>
        <Link href="/login?next=/eq365/mine" className={css.btn}>Log in <span aria-hidden="true">→</span></Link>
      </section>
    );
  }
  const count = (k) => (k === 'all' ? rows?.length : rows?.filter((r) => r.status === k).length) || 0;
  const shown = (rows || []).filter((r) => filter === 'all' || r.status === filter);
  return (
    <div className={css.page}>
      <div className={css.headRow}>
        <div className={css.top}>
          <h1 className={css.title}>My listings</h1>
          <p className={css.lead}>Everything you have posted on EQ365, and where each one is.</p>
        </div>
        <Link href={SELL} className={css.btn}>Post a listing <span aria-hidden="true">→</span></Link>
      </div>
      {note && <p role="status" className={css.banner}>{note}</p>}
      {err && <p role="alert" className={css.err}>{err}</p>}
      {rows === null ? (
        <div className="grid gap-3" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className={`${css.sk} animate-pulse motion-reduce:animate-none`} />)}</div>
      ) : !rows.length ? (
        <section className={css.empty}>
          <h2 className={css.emptyTitle}>No listings yet</h2>
          <p className={css.lead}>Got tack you no longer use? Post it free in a couple of minutes.</p>
          <Link href={SELL} className={css.btn}>Post a listing <span aria-hidden="true">→</span></Link>
        </section>
      ) : (
        <>
          <div className={css.tabs} role="group" aria-label="Show">
            {FILTERS.map(([k, label]) => (
              <button key={k} type="button" className={css.tab} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} ({count(k)})</button>
            ))}
          </div>
          {shown.length ? (
            <ul className={css.list}>
              {shown.map((l) => <Row key={l.id} l={l} onSold={(x) => close(x, 'sold')} onRemove={remove} />)}
            </ul>
          ) : <p className={css.lead}>Nothing here right now.</p>}
        </>
      )}
      {confirmDialog}
    </div>
  );
}
