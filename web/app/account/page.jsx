'use client';
// A rider's own page: every entry made while signed in, their horses (linked
// to EQIndex, with claim / EQX steps) and the riders and horses saved for the next entry. Signed-out visitors are sent to log in by the proxy.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../lib/api';
import { BTN, BTN_PRIMARY, CARD, H1, H2 } from '../../lib/tokens';
import { FIELD } from '../../components/AdminForm';
import Combobox from '../../components/Combobox';
import { useNameLookup } from '../../components/useNameLookup';
import MyHorses from '../../components/MyHorses';
import MyBrands from '../../components/MyBrands';
import { useConfirm } from '../../components/useConfirm';
import { fmtDay } from '../../lib/dates';
import { money } from '../../lib/live.mjs';
import { hrefFor } from '../../lib/products';

const STATUS = { paid: ['Paid', 'text-moss'], pending: ['Not paid yet', 'text-ember'], cancelled: ['Cancelled', 'text-muted'] };

async function api(path, opts = {}) {
  const r = await fetch(`${API}${path}`, {
    credentials: 'include', cache: 'no-store', ...opts,
    headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'That did not work, try again');
  return j.data;
}

// Entries grouped by show, in the order the API sent them (newest show first).
const byShow = (rows) => {
  const shows = new Map();
  for (const o of rows) {
    if (!shows.has(o.event_id)) shows.set(o.event_id, { id: o.event_id, name: o.event_name, date: o.date_start, orders: [] });
    shows.get(o.event_id).orders.push(o);
  }
  return [...shows.values()];
};

// Shows from today on are upcoming (nearest first), the rest are past (latest first).
function splitShows(rows, today = new Date().toISOString().slice(0, 10)) {
  const shows = byShow(rows);
  return {
    upcoming: shows.filter((s) => s.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    past: shows.filter((s) => s.date < today),
  };
}

function Entries({ rows }) {
  const { upcoming, past } = useMemo(() => splitShows(rows), [rows]);
  if (!rows.length) {
    return (
      <section className={`${CARD} text-center`}>
        <h2 className={H2}>No entries yet</h2>
        <p className="mx-auto mb-4 max-w-md text-[14px] text-muted">Entries you make while signed in show up here, with their payment status and start times.</p>
        <Link href={hrefFor('/enter')} className={`${BTN_PRIMARY} inline-flex h-11 items-center px-6 no-underline`}>Enter a show</Link>
      </section>
    );
  }
  const unpaid = rows.filter((o) => o.status === 'pending' && upcoming.some((s) => s.id === o.event_id));
  const group = (title, shows) => shows.length > 0 && (
    <div key={title}>
      <p className="eyebrow mb-3">{title}</p>
      {shows.map((s) => <ShowEntries key={s.id} s={s} open={title === 'Upcoming'} />)}
    </div>
  );
  return <>
    {unpaid.length > 0 && (
      <section className={`${CARD} border-ember`}>
        <h2 className={H2}>Needs payment</h2>
        <p className="mb-2 text-[13px] text-muted">These places are held for a limited time. Unpaid entries are released.</p>
        <ul className="divide-y divide-rowline">
          {unpaid.map((o) => (
            <li key={o.ref} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
              <p className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{o.rider_name}</span> <span className="text-muted">on</span> {o.horse_name}<span className="block text-[13px] text-muted">{o.event_name} · {money(o.total_cents)}</span></p>
              <Link href={hrefFor(`/enter/order/${o.ref}?t=${encodeURIComponent(o.token)}`)} className={`${BTN_PRIMARY} inline-flex h-10 items-center px-4 no-underline`}>{o.payment_method === 'bank' ? 'See bank details' : 'Pay now'}</Link>
            </li>
          ))}
        </ul>
      </section>
    )}
    {group('Upcoming', upcoming)}{group('Past', past)}
  </>;
}

function ShowEntries({ s, open }) {
  const owing = s.orders.filter((o) => o.status === 'pending').reduce((n, o) => n + o.total_cents, 0);
  return (
    <section className={CARD}>
      <h2 className={`${H2} [overflow-wrap:anywhere]`}>{s.name}</h2>
      <p className="mb-2 text-[13px] text-muted">{fmtDay(s.date)}{owing > 0 ? ` · ${money(owing)} to pay` : ''}</p>
      <ul className="divide-y divide-rowline">
        {s.orders.filter((o) => !(open && o.status === 'pending')).map((o) => {
          const [label, tone] = STATUS[o.status] || [o.status, 'text-muted'];
          const live = o.classes.filter((c) => !c.scratched);
          return (
            <li key={o.ref} className="py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{o.rider_name} <span className="font-normal text-muted">on</span> {o.horse_name}</p>
                <p className="text-[13px]"><span className={tone}>{o.payment_method === 'bank' && o.status === 'pending' ? 'Waiting for bank transfer' : label}</span> <span className="tabular-nums text-muted">· {money(o.total_cents)}</span></p>
              </div>
              <p className="mt-1 text-[13px] text-muted [overflow-wrap:anywhere]">
                {live.length ? live.map((c) => c.name).join(' · ') : 'All classes withdrawn'}
              </p>
              <p className="mt-1 text-[13px]">
                <Link className="underline decoration-line underline-offset-4" href={hrefFor(`/enter/order/${o.ref}?t=${encodeURIComponent(o.token)}`)}>
                  {o.status === 'pending' ? 'Pay or view entry' : 'View entry, start lists and changes'}
                </Link>
              </p>
            </li>
          );
        })}
      </ul>
      {open && <p className="mt-3 text-[13px]"><Link className="underline decoration-line underline-offset-4" href={hrefFor(`/enter/${s.id}/new`)}>Enter another horse</Link></p>}
    </section>
  );
}

// One list of saved names (riders or horses) with add and remove.
function Names({ kind, items, onAdd, onRemove, onRename }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const noun = kind === 'rider' ? 'rider' : 'horse';
  const [editing, setEditing] = useState(null); // { id, name }
  async function rename(e) {
    e.preventDefault();
    setErr('');
    try { await onRename(editing.id, editing.name); setEditing(null); } catch (x) { setErr(x.message); }
  }
  const found = useNameLookup(kind, name);
  async function save(value) {
    if (busy || String(value).trim().length < 2) return;
    setBusy(true); setErr('');
    try { await onAdd(value); setName(''); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const add = (e) => { e.preventDefault(); save(name); };
  return (
    <section className={CARD}>
      <h2 className={H2}>{kind === 'rider' ? 'Riders you enter' : 'Your horses'}</h2>
      <p className="mb-3 text-[13px] text-muted">
        {kind === 'rider' ? 'Add yourself, your children or anyone you enter for. Pick them in one tap on the entry form.' : 'Add every horse you ride or enter. Pick them in one tap on the entry form.'}
        {' '}Names you use in an entry are saved here for you.
      </p>
      {items.length > 0 && (
        <ul className="mb-4 divide-y divide-rowline">
          {items.map((x) => (
            <li key={x.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
              {editing?.id === x.id ? (
                <form onSubmit={rename} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <input className={`${FIELD} h-9 min-w-[10rem] flex-1`} value={editing.name} maxLength={120} autoFocus aria-label={`New name for ${x.name}`}
                    onChange={(e) => setEditing({ id: x.id, name: e.target.value })} />
                  <button className={BTN} disabled={editing.name.trim().length < 2}>Save</button>
                  <button type="button" className="text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{x.name}</span>
              <button type="button" className="shrink-0 text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer" onClick={() => setEditing({ id: x.id, name: x.name })}>Rename</button>
              <button type="button" className="shrink-0 text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer" onClick={() => onRemove(x)}>Remove</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-start gap-2">
        <div className="min-w-[12rem] flex-1">
          <Combobox value={name} onChange={setName} options={found} allowCreate createLabel={`New ${noun}:`}
            onSelect={(o) => save(o.label)} ariaLabel={`Find or add a ${noun}`} maxLength={120} inputClassName="!h-11 !text-[16px]"
            placeholder={kind === 'rider' ? 'Search riders on EQIndex, or type a full name' : 'Search horses on EQIndex, or type the registered name'} />
          <p className="mt-1.5 text-[12px] text-muted">Pick a {noun} from EQIndex so results stay on one profile. Not listed? Type the full name and add it.</p>
        </div>
        <button className={`${BTN_PRIMARY} h-11 px-5`} disabled={busy || name.trim().length < 2}>{busy ? 'Adding…' : `Add ${noun}`}</button>
      </form>
      {err && <p role="alert" className="mt-2 text-[14px] text-blood">{err}</p>}
    </section>
  );
}

export default function Account() {
  const [entries, setEntries] = useState(null);
  const [saved, setSaved] = useState(null);
  const [horses, setHorses] = useState(null);
  const [err, setErr] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    Promise.all([api('/me/entries'), api('/me/entrants'), api('/me/horses')])
      .then(([e, s, h]) => { setEntries(e); setSaved(s); setHorses(h); })
      .catch((x) => setErr(x.message));
  }, []);

  const add = (kind) => async (name) => {
    const row = await api('/me/entrants', { method: 'POST', body: { kind, name } });
    setSaved((s) => ({ ...s, [`${kind}s`]: [...s[`${kind}s`], row].sort((a, b) => a.name.localeCompare(b.name)) }));
  };
  const rename = (kind) => async (id, name) => {
    const row = await api(`/me/entrants/${id}`, { method: 'PATCH', body: { name } });
    setSaved((s) => ({ ...s, [`${kind}s`]: s[`${kind}s`].map((r) => (r.id === id ? row : r)).sort((a, b) => a.name.localeCompare(b.name)) }));
  };
  // "Find on EQIndex": the typed name's saved horse gets the picked record (saved first if it was only entered).
  const linkHorse = async (row, horseId) => {
    if (row.saved_id) await api(`/me/entrants/${row.saved_id}`, { method: 'PATCH', body: { horse_id: horseId } });
    else await api('/me/entrants', { method: 'POST', body: { kind: 'horse', horse_id: horseId } });
    const [h, s] = await Promise.all([api('/me/horses'), api('/me/entrants')]);
    setHorses(h); setSaved(s);
  };
  const remove = (kind) => async (x) => {
    if (!(await confirm({ title: `Remove ${x.name}?`, body: `${x.name} leaves your saved ${kind}s. Entries already made are not changed.`, confirmLabel: 'Remove' }))) return;
    const keep = saved[`${kind}s`];
    setSaved((s) => ({ ...s, [`${kind}s`]: keep.filter((r) => r.id !== x.id) }));
    try { await api(`/me/entrants/${x.id}`, { method: 'DELETE' }); } catch (e) { setSaved((s) => ({ ...s, [`${kind}s`]: keep })); setErr(e.message); }
  };

  return (
    <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
      <h1 className={H1}>My entries</h1>
      <p className="mb-5 text-[14px] text-muted">Your entries, with payment status and start times. One account can enter any number of riders and horses.</p>
      {err && <p role="alert" className="mb-4 text-[14px] text-blood">{err}</p>}
      {!entries || !saved || !horses ? (!err && <p className="text-[13px] text-muted">Loading…</p>) : (
        <>
          <Entries rows={entries} />
          {entries.length > 0 && <p className="mb-8 text-[13px]"><Link className="underline decoration-line underline-offset-4" href={hrefFor('/enter')}>Enter another show</Link></p>}
          <MyBrands api={api} />
          <MyHorses data={horses} onLink={linkHorse} api={api} onChange={async () => setHorses(await api('/me/horses'))} />
          <details className="group" open={saved.riders.length + saved.horses.length === 0}>
            <summary className="mb-3 cursor-pointer text-[14px] font-semibold text-white">
              Saved riders and horses <span className="ml-1 tabular-nums text-faint">{saved.riders.length} riders · {saved.horses.length} horses</span>
            </summary>
            <Names kind="rider" items={saved.riders} onAdd={add('rider')} onRemove={remove('rider')} onRename={rename('rider')} />
            <Names kind="horse" items={saved.horses} onAdd={add('horse')} onRemove={remove('horse')} onRename={rename('horse')} />
          </details>
        </>
      )}
      {confirmDialog}
    </main>
  );
}
