'use client';
// My EQX listings (Imam 2026-12-11): change a listing, its photos, pause it,
// mark it sold or withdraw it. Scope is the session user (GET /api/my-listings).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../components/auth';
import { useConfirm } from '../../../components/useConfirm';
import { EqxIcon } from '../../../components/EqxTag';
import { ListingFields, ManualHorseFields, Photos, listingBody, listingDraft, manualHorse } from '../../../components/eqx/ListingForm';
import { BTN, BTN_GHOST, BTN_PRIMARY, H1, SUB } from '../../../lib/tokens';
import { EQX_STATUS, eqxPrice, eqxShares } from '../../../lib/eqx.mjs';
import { eqxCall } from '../../../lib/eqx-api';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';
const isPaused = (l) => l.status === 'archived' && l.details?.paused === true;
const STATE = {
  draft: ['Waiting for review', 'border-line text-muted'],
  live: ['Live', 'border-moss/40 text-moss'],
  paused: ['Paused', 'border-line text-body'],
  sold: ['Sold', 'border-line text-faint'],
};

function EditForm({ l, user, onSaved, onCancel }) {
  const manual = !l.horse;
  const [f, setF] = useState(() => listingDraft(l, user));
  const [horse, setHorse] = useState(() => manualHorse({ ...l.details, name: l.details?.name || l.title }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const body = listingBody(f);
    if (body.error) { setErr(body.error); return; }
    setBusy(true); setErr('');
    try { onSaved(await eqxCall(`/api/eqx/listings/${l.id}`, { method: 'PUT', body: { ...body, ...(manual ? { horse } : {}) } })); } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6 border-t border-line pt-5">
      {manual && <div><p className="mb-3 text-[13px] font-medium text-body">The horse</p><ManualHorseFields value={horse} onChange={setHorse} /></div>}
      <ListingFields value={f} onChange={setF} />
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className={BTN_GHOST} onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function MyListing({ l, user, confirm, onChange, onGone }) {
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const paused = isPaused(l);
  const [label, tone] = STATE[paused ? 'paused' : l.status] || [l.status, 'border-line text-muted'];
  const s = EQX_STATUS[l.listing_type];
  async function act(key, run) {
    if (busy) return;
    setBusy(key); setErr('');
    try { await run(); } catch (e) { setErr(e.message); }
    setBusy('');
  }
  const pause = (p) => act(p ? 'pause' : 'resume', async () => onChange(await eqxCall(`/api/eqx/listings/${l.id}/pause`, { method: 'POST', body: { paused: p } })));
  const close = async (status) => {
    const sold = status === 'sold';
    if (!(await confirm({
      title: sold ? `Mark ${l.title} as sold?` : `Withdraw ${l.title}?`,
      body: sold ? 'The listing shows as sold and can no longer be changed.' : 'The listing comes off EQX. You can list the horse again later.',
      confirmLabel: sold ? 'Mark as sold' : 'Withdraw', danger: !sold,
    }))) return;
    act(status, async () => {
      await eqxCall(`/api/my-listings/${l.id}/close`, { method: 'POST', body: { status } });
      if (sold) onChange({ ...l, status }); else onGone(l.id);
    });
  };
  return (
    <li className={`${PANEL} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-4">
          {l.images?.[0]
            ? <img src={l.images[0]} alt="" className="h-16 w-16 shrink-0 rounded-md object-cover" />
            : <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-dashed border-line text-[11px] text-faint">No photo</span>}
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
              {s && <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: s.color }}><EqxIcon status={s} size={12} />{s.label}</span>}
            </p>
            <p className="mt-1.5 text-[17px] font-semibold text-white [overflow-wrap:anywhere]">
              {l.status === 'live' || l.status === 'sold' ? <Link href={`/eqx/horse/${l.slug}`} className="text-white no-underline hover:underline">{l.title}</Link> : l.title}
            </p>
            <p className="text-[13px] text-muted">{[eqxPrice(l), eqxShares({ ...l, shares: l.details?.shares }), l.region, l.horse ? 'On EQIndex' : 'Not on EQIndex yet'].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
      </div>
      {l.status === 'draft' && <p className="text-[13px] text-muted">Our team checks new listings, usually within a day. We email you when it is live.</p>}
      {edit
        ? <EditForm l={l} user={user} onSaved={(row) => { onChange(row); setEdit(false); }} onCancel={() => setEdit(false)} />
        : l.status !== 'sold' && <Photos listing={l} onChange={(ph) => onChange({ ...l, ...ph })} />}
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      {!edit && l.status !== 'sold' && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <button type="button" className={BTN} onClick={() => setEdit(true)} disabled={!!busy}>Edit</button>
          {l.status === 'live' && <button type="button" className={BTN} disabled={!!busy} onClick={() => pause(true)}>{busy === 'pause' ? 'Pausing…' : 'Pause'}</button>}
          {paused && <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => pause(false)}>{busy === 'resume' ? 'Putting back…' : 'Put back live'}</button>}
          {(l.status === 'live' || paused) && <button type="button" className={BTN} disabled={!!busy} onClick={() => close('sold')}>{busy === 'sold' ? 'Saving…' : 'Mark as sold'}</button>}
          <button type="button" className={BTN_GHOST} disabled={!!busy} onClick={() => close('archived')}>{busy === 'archived' ? 'Withdrawing…' : 'Withdraw'}</button>
        </div>
      )}
    </li>
  );
}

export default function MyEqxListings() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent('/eqx/mine')}`);
  }, [loading, user]);
  useEffect(() => {
    if (!user) return;
    eqxCall('/api/my-listings').then((r) => setRows(r.filter((x) => x.market === 'x'))).catch((e) => { setErr(e.message); setRows([]); });
  }, [user?.id]);
  const update = (row) => setRows((rs) => rs.map((x) => (x.id === row.id ? { ...x, ...row } : x)));

  return (
    <div className="mx-auto max-w-[860px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={H1}>My listings</h1>
          <p className={`${SUB} mb-0`}>Your horses on EQX. Buyers’ messages reach you by email.</p>
        </div>
        <Link href="/eqx/list" className={`${BTN_PRIMARY} no-underline`}>List a horse</Link>
      </header>
      {err && <p role="alert" className="mb-4 text-sm text-blood">{err}</p>}
      {!rows ? <div className={`${PANEL} h-40 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : !rows.length ? (
          <section className={`${PANEL} text-center`}>
            <p className="text-[15px] font-semibold text-white">No listings yet</p>
            <p className="mt-1 text-sm text-muted">List a horse for sale, lease or syndication. It takes a few minutes.</p>
            <Link href="/eqx/list" className={`${BTN_PRIMARY} mt-4 inline-flex no-underline`}>List your horse</Link>
          </section>
        ) : (
          <ul className="flex flex-col gap-4">
            {rows.map((l) => <MyListing key={l.id} l={l} user={user} confirm={confirm} onChange={update} onGone={(id) => setRows((rs) => rs.filter((x) => x.id !== id))} />)}
          </ul>
        )}
      {confirmDialog}
    </div>
  );
}
