'use client';
// "My horses" on the EQEvents account page (GET /me/horses): horses this
// account entered, saved or is linked to, with their EQIndex record and the
// claim and EQX steps; and names entered as text only, which can be linked
// with "Find on EQIndex" (saves the pick on the account's saved horse).
// The Garage (migration 168): how you are linked to each horse; the primary
// owner adds co-owners and agents, lets them manage the EQX listing, and
// transfers the horse to another member, who accepts it here.
import Link from 'next/link';
import { useState } from 'react';
import { BTN, BTN_GHOST, BTN_PRIMARY, CARD, H2 } from '../lib/tokens';
import { FIELD } from './AdminForm';
import { fmtDay } from '../lib/dates';
import { hrefFor } from '../lib/products';
import Combobox from './Combobox';
import { useNameLookup } from './useNameLookup';

const CHIP = 'inline-flex h-6 items-center rounded-full border px-2.5 text-[12px] whitespace-nowrap';
const ACTION = `${BTN} inline-flex h-10 items-center whitespace-nowrap no-underline`;

const RELATION = { owner: 'Owner', co_owner: 'Co-owner', agent: 'Agent' };
const ADDABLE = [['co_owner', 'Co-owner'], ['agent', 'Agent']];
const GHOST = `${BTN_GHOST} cursor-pointer underline decoration-line underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50`;
const PANEL = 'mt-3 rounded-lg border border-line bg-black/20 px-4 py-3';

// How you are linked to the horse, as chips.
function LinkChips({ h }) {
  const linkChip = h.is_primary ? ['Primary owner', 'border-moss/50 text-moss']
    : h.relation ? [RELATION[h.relation], 'border-line text-body']
      : h.verified_owner ? ['Verified owner', 'border-moss/50 text-moss'] : null;
  return (
    <>
      {linkChip && <span className={`${CHIP} ${linkChip[1]}`}>{linkChip[0]}</span>}
      {!h.is_primary && h.can_manage_listing && <span className={`${CHIP} border-line text-muted`}>Manages EQX listing</span>}
      {h.claim_status === 'pending' && <span className={`${CHIP} border-ember/60 text-ember`}>Claim pending</span>}
      {h.conflict && h.is_primary && <span className={`${CHIP} border-ember/60 text-ember`}>Ownership being checked</span>}
      {h.listed && <span className={`${CHIP} border-line text-muted`}>On EQX</span>}
    </>
  );
}

// An open transfer: the receiver accepts or declines, the sender can cancel.
function TransferBanner({ h, t, api, onChange }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function act(what) {
    if (busy) return;
    setBusy(what); setErr('');
    try { await api(`/me/transfers/${t.id}/${what}`, { method: 'POST' }); await onChange(); }
    catch (e) { setErr(e.message); setBusy(''); }
  }
  const until = fmtDay(t.expires_at);
  return (
    <div className={`${PANEL} border-gold/40`} role="status">
      <p className="text-[13px] text-body">
        {t.incoming
          ? <><span className="font-semibold text-white">{t.from_name || 'The owner'} wants to transfer {h.name} to you.</span> Accept to become its primary owner. Open until {until}.</>
          : <><span className="font-semibold text-white">Transfer to {t.to_name || t.to_email} is waiting.</span> They have until {until} to accept{t.keep_as_co_owner ? ', and you stay on as a co-owner' : ''}.</>}
      </p>
      {err && <p role="alert" className="mt-1 text-[13px] text-blood">{err}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {t.incoming && <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => act('accept')}>{busy === 'accept' ? 'Accepting…' : 'Accept'}</button>}
        <button type="button" className={`${BTN} cursor-pointer disabled:opacity-50`} disabled={!!busy} onClick={() => act('cancel')}>
          {busy === 'cancel' ? (t.incoming ? 'Declining…' : 'Cancelling…') : t.incoming ? 'Decline' : 'Cancel transfer'}
        </button>
      </div>
    </div>
  );
}

// Primary owner: the other people on the horse, and adding someone.
function ManagePeople({ h, api, onChange }) {
  const [people, setPeople] = useState(h.people || []);
  const [f, setF] = useState({ email: '', relation: 'co_owner', can_manage_listing: false });
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const base = `/me/horses/${h.id}/people`;
  async function add(e) {
    e.preventDefault();
    if (busy) return;
    if (!f.email.trim()) { setErr('Enter the email address of their EQIndex account'); return; }
    setBusy('add'); setErr('');
    try {
      const row = await api(base, { method: 'POST', body: { ...f, email: f.email.trim() } });
      setPeople((p) => [...p, row]);
      setF({ email: '', relation: 'co_owner', can_manage_listing: false });
    } catch (x) { setErr(x.message); }
    setBusy('');
  }
  // Optimistic: the tick changes at once and goes back if saving fails.
  async function toggle(p) {
    const next = !p.can_manage_listing;
    setPeople((all) => all.map((x) => (x.user_id === p.user_id ? { ...x, can_manage_listing: next } : x)));
    setErr('');
    try { await api(`${base}/${p.user_id}`, { method: 'PATCH', body: { can_manage_listing: next } }); }
    catch (x) {
      setPeople((all) => all.map((y) => (y.user_id === p.user_id ? { ...y, can_manage_listing: !next } : y)));
      setErr(x.message);
    }
  }
  async function remove(p) {
    if (busy) return;
    setBusy(p.user_id); setErr('');
    try { await api(`${base}/${p.user_id}`, { method: 'DELETE' }); setPeople((all) => all.filter((x) => x.user_id !== p.user_id)); await onChange(); }
    catch (x) { setErr(x.message); }
    setBusy('');
  }
  return (
    <div className={PANEL}>
      <p className="text-[13px] font-semibold text-white">People on {h.name}</p>
      <p className="mb-2 text-[12px] text-muted">Only you, the primary owner, list {h.name} on EQX. Tick someone to let them change, pause or mark the listing sold.</p>
      {people.length ? (
        <ul className="divide-y divide-rowline">
          {people.map((p) => (
            <li key={p.user_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[14px] text-white"><span className="[overflow-wrap:anywhere]">{p.name || p.email}</span><span className={`${CHIP} border-line text-body`}>{RELATION[p.relation]}</span></p>
                <p className="text-[12px] text-muted [overflow-wrap:anywhere]">{p.email}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-body">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-white" checked={p.can_manage_listing} onChange={() => toggle(p)} />
                  Manages EQX listing
                </label>
                <button type="button" className={GHOST} disabled={!!busy} onClick={() => remove(p)}
                  aria-label={`Remove ${p.name || p.email} from ${h.name}`}>{busy === p.user_id ? 'Removing…' : 'Remove'}</button>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="py-1 text-[13px] text-muted">Nobody else yet.</p>}
      <form onSubmit={add} className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]" noValidate>
        <input className={`${FIELD} h-10 w-full text-[16px] sm:text-sm`} type="email" inputMode="email" autoComplete="off" maxLength={254}
          placeholder="Their EQIndex account email" aria-label="Email of the person to add" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <div className="flex gap-1" role="radiogroup" aria-label="Add them as">
          {ADDABLE.map(([k, label]) => (
            <label key={k} className={`flex h-10 cursor-pointer items-center rounded-md border px-3 text-[13px] transition-[border-color,color] duration-150 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-white/15 ${f.relation === k ? 'border-muted bg-card2 text-white' : 'border-line text-body hover:text-white'}`}>
              <input type="radio" name={`rel-${h.id}`} value={k} checked={f.relation === k} onChange={() => setF({ ...f, relation: k })} className="sr-only" />{label}
            </label>
          ))}
        </div>
        <button type="submit" className={`${BTN} h-10 cursor-pointer disabled:opacity-50`} disabled={!!busy}>{busy === 'add' ? 'Adding…' : 'Add'}</button>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-body sm:col-span-3">
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-white" checked={f.can_manage_listing} onChange={(e) => setF({ ...f, can_manage_listing: e.target.checked })} />
          Let them manage the EQX listing
        </label>
      </form>
      {err && <p role="alert" className="mt-2 text-[13px] text-blood">{err}</p>}
    </div>
  );
}

// Primary owner: hand the horse to another member (they accept in My horses).
function TransferForm({ h, api, onChange, onCancel }) {
  const [f, setF] = useState({ email: '', keep_as_co_owner: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    if (!f.email.trim()) { setErr('Enter the email address of their EQIndex account'); return; }
    setBusy(true); setErr('');
    try { await api(`/me/horses/${h.id}/transfer`, { method: 'POST', body: { ...f, email: f.email.trim() } }); await onChange(); }
    catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <form onSubmit={send} className={PANEL} noValidate>
      <p className="text-[13px] font-semibold text-white">Transfer ownership of {h.name}</p>
      <p className="mb-2 text-[12px] text-muted">The new owner accepts in their account within 14 days. Until then nothing changes, and you can cancel.</p>
      <input className={`${FIELD} h-10 w-full text-[16px] sm:text-sm`} type="email" inputMode="email" autoComplete="off" maxLength={254}
        placeholder="New owner's EQIndex account email" aria-label="New owner's email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <label className="mt-2 flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-body">
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-white" checked={f.keep_as_co_owner} onChange={(e) => setF({ ...f, keep_as_co_owner: e.target.checked })} />
        Keep me on as a co-owner
      </label>
      {err && <p role="alert" className="mb-2 text-[13px] text-blood">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Sending…' : 'Send transfer'}</button>
        <button type="button" className={GHOST} onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function LinkedHorse({ h, api, onChange }) {
  const [open, setOpen] = useState(null); // 'people' | 'transfer'
  const pending = h.claim_status === 'pending';
  const owner = h.is_primary || h.verified_owner;
  const profile = hrefFor(`/horses/${h.slug || h.id}`);
  const flip = (what) => setOpen((o) => (o === what ? null : what));
  const changed = async () => { setOpen(null); await onChange(); };
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <Link href={profile} className="font-semibold text-white underline decoration-line underline-offset-4 hover:decoration-white [overflow-wrap:anywhere]">{h.name}</Link>
            <LinkChips h={h} />
          </p>
          <p className="mt-0.5 text-[13px] text-muted">{h.last_entered ? `Last entered ${fmtDay(h.last_entered)}` : 'Not entered yet'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* The claim form is on the horse's EQIndex profile (an admin checks it). */}
          {!owner && !h.relation && !pending && !h.transfer?.incoming && <Link href={profile} className={ACTION}>Claim</Link>}
          {(owner || pending) && !h.listed && !h.conflict && <Link href={hrefFor(`/eqx/list?horse=${h.id}`)} className={ACTION}>List on EQX</Link>}
          {h.is_primary && (
            <button type="button" className={`${ACTION} cursor-pointer`} aria-expanded={open === 'people'} onClick={() => flip('people')}>
              Manage people{h.people?.length ? <span className="ml-1.5 tabular-nums text-muted">{h.people.length}</span> : null}
            </button>
          )}
          {h.is_primary && !h.transfer && (
            <button type="button" className={`${ACTION} cursor-pointer`} aria-expanded={open === 'transfer'} onClick={() => flip('transfer')}>Transfer ownership</button>
          )}
        </div>
      </div>
      {h.transfer && <TransferBanner h={h} t={h.transfer} api={api} onChange={onChange} />}
      {open === 'people' && <ManagePeople h={h} api={api} onChange={onChange} />}
      {open === 'transfer' && <TransferForm h={h} api={api} onChange={changed} onCancel={() => setOpen(null)} />}
    </li>
  );
}

function UnlinkedHorse({ h, onLink }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(h.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const found = useNameLookup('horse', open ? q : '').filter((o) => o.id);
  async function pick(o) {
    if (!o.id || busy) return;
    setBusy(true); setErr('');
    try { await onLink(h, o.id); } catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{h.name}</p>
          <p className="mt-0.5 text-[13px] text-muted">Not linked to EQIndex{h.last_entered ? ` · last entered ${fmtDay(h.last_entered)}` : ''}</p>
        </div>
        {!open && <button type="button" className={`${ACTION} cursor-pointer`} onClick={() => setOpen(true)}>Find on EQIndex</button>}
      </div>
      {open && (
        <div className="mt-3">
          <Combobox value={q} onChange={setQ} options={found} onSelect={pick} disabled={busy} ariaLabel={`Find ${h.name} on EQIndex`}
            placeholder="Search horses on EQIndex" maxLength={120} inputClassName="!h-11 !text-[16px]" />
          <p className="mt-1.5 text-[12px] text-muted" role="status">
            {busy ? 'Linking…' : q.trim().length >= 2 && !found.length ? 'No horse with that name on EQIndex yet. Try the registered name.' : 'Pick the horse to link it. Your entries keep their names.'}
            {' '}{!busy && <button type="button" className="cursor-pointer underline decoration-line underline-offset-4 hover:text-white" onClick={() => setOpen(false)}>Cancel</button>}
          </p>
          {err && <p role="alert" className="mt-1 text-[14px] text-blood">{err}</p>}
        </div>
      )}
    </li>
  );
}

// data: { linked, unlinked } from GET /me/horses; onLink(row, horseId) saves the link;
// api(path, opts) calls the API; onChange() reloads the list after a Garage change.
export default function MyHorses({ data, onLink, api, onChange }) {
  const { linked = [], unlinked = [] } = data || {};
  return (
    <section className={CARD}>
      <h2 className={H2}>My horses</h2>
      <p className="mb-2 text-[13px] text-muted">Horses you entered, saved, own or help run, linked to their EQIndex profile. Claim a horse to list it on EQX.</p>
      {!linked.length && !unlinked.length && <p className="py-3 text-[14px] text-muted">No horses yet. Horses you enter or save show up here.</p>}
      {linked.length > 0 && <ul className="divide-y divide-rowline">{linked.map((h) => <LinkedHorse key={h.id} h={h} api={api} onChange={onChange} />)}</ul>}
      {unlinked.length > 0 && (
        <>
          <p className="eyebrow mb-1 mt-4">Not linked yet</p>
          <ul className="divide-y divide-rowline">{unlinked.map((h) => <UnlinkedHorse key={h.name} h={h} onLink={onLink} />)}</ul>
        </>
      )}
    </section>
  );
}
