'use client';
// Live scoring pilot: the classes being run live, and a form to add one.
// A class can start from an Equipe class (name, date, height and start list
// come from Equipe) or be typed in. Scoring happens on the class console (LiveClassConsole).
// Used by the admin console and the organiser console (lib/live-console).
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD, EMPTY, H1, H2, SUB, TABLE, TABLEWRAP, TD, TH, LINK } from '../../lib/admin-tokens';
import { FIELD, FormField } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import { fmtDay, nzDay } from '../../lib/dates';
import { FORMAT_OPTIONS, money, toCents } from '../../lib/live.mjs';
import Switch from '../Switch';
import { StatusBadge } from '../LiveBits';
import { BOSSMEDIA_URL } from '../../lib/bossmedia';
import EntrySetup from './EntrySetup';

const DEFAULT_INTERVAL = 120;
const todayNz = () => nzDay(new Date());
const EMPTY_FORM = { event_id: '', name: '', class_date: '', ring: '', height_cm: '', format: 'none', starts_at: '', interval_seconds: String(DEFAULT_INTERVAL), entry_fee: '', entries_open: false, class_no: '', max_entries: '' };

export default function LiveClasses() {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    call(`${live.api}/classes`).then(setRows).catch((e) => { setErr(e.message); setRows([]); });
  }, []);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={H1}>Live scoring</h1>
          <p className={SUB}>
            Pilot. Take online entries, run each class ring-side with estimated start times, score riders on a tablet, and the public
            {' '}<Link className={LINK} href="/live" target="_blank">live page</Link> updates as you go. Sign the class off to make it official.
          </p>
        </div>
        {!adding && <button className={BTN_PRIMARY} onClick={() => setAdding(true)}>New live class</button>}
      </div>
      {adding && <NewClass onCancel={() => setAdding(false)} />}
      {err && <p role="alert" className="mb-4 text-[13px] text-blood">{err}</p>}
      <section className={CARD}>
        <h2 className={H2}>Classes</h2>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead>
              <tr><th className={TH}>Date</th><th className={TH}>Class</th><th className={TH}>Event</th><th className={TH}>Start</th><th className={`${TH} text-right`}>Riders</th><th className={TH}>Status</th></tr>
            </thead>
            <tbody>
              {rows === null && <tr><td colSpan={6} className={EMPTY}>Loading…</td></tr>}
              {rows?.length === 0 && <tr><td colSpan={6} className={EMPTY}>No live classes yet. Add one to try the pilot.</td></tr>}
              {rows?.map((r) => (
                <tr key={r.id}>
                  <td className={`${TD} whitespace-nowrap`}>{fmtDay(r.class_date)}</td>
                  <td className={TD}>
                    {r.class_no != null && <span className="mr-1.5 tabular-nums text-muted">{r.class_no}</span>}
                    <Link href={`${live.href}/${r.id}`} className="font-semibold text-body underline decoration-line underline-offset-4 hover:decoration-muted [overflow-wrap:anywhere]">{r.name}</Link>
                    {r.ring && <span className="block text-[12px] text-faint">{r.ring}</span>}
                  </td>
                  <td className={`${TD} text-muted [overflow-wrap:anywhere]`}>{r.event_name}</td>
                  <td className={`${TD} tabular-nums`}>{r.starts_at || '—'}</td>
                  <td className={`${TD} text-right tabular-nums`}>{r.starters}</td>
                  <td className={TD}><StatusBadge status={r.status} published={live.organizer || !!r.published_at} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Entries rows={rows} />
    </>
  );
}

// Equipe meeting number -> its show-jumping classes to pick from.
function EquipePicker({ onPick }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [meeting, setMeeting] = useState('');
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function load(e) {
    e.preventDefault();
    const id = (meeting.match(/\d+/) || [''])[0];
    if (!id) { setErr('Paste the Equipe show link or its number'); return; }
    setBusy(true); setErr('');
    try { setList(await call(`${live.api}/equipe/meetings/${id}`)); }
    catch (x) { setErr(x.message); setList(null); }
    setBusy(false);
  }
  return (
    <div className="mb-5 rounded-lg border border-line px-4 py-3">
      <form onSubmit={load} className="flex flex-wrap items-end gap-2">
        <FormField label="From Equipe" optional hint="Show link (online.equipe.com/shows/83358) or number. Fills the class and its start list.">
          <input className={`${FIELD} w-72`} value={meeting} onChange={(e) => setMeeting(e.target.value)} placeholder="83358" />
        </FormField>
        <button className={`${BTN} mb-[22px]`} disabled={busy}>{busy ? 'Loading…' : 'Show classes'}</button>
      </form>
      {err && <p role="alert" className="mt-2 text-[13px] text-blood">{err}</p>}
      {list && (
        <div className="mt-3">
          <p className="mb-2 text-[13px] text-muted">{list.meeting}: {list.sections.length} show-jumping classes</p>
          <Dropdown block searchable variant="input" placeholder="Pick a class" ariaLabel="Equipe class"
            options={list.sections.map((s) => ({ value: s.section_id, label: `${s.class_no ? `${s.class_no}. ` : ''}${s.name}${s.class_date ? ` · ${fmtDay(s.class_date)}` : ''}`, section: s }))}
            onSelect={(o) => onPick(o.section)} />
        </div>
      )}
    </div>
  );
}

function NewClass({ onCancel }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const router = useRouter();
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({ ...EMPTY_FORM, class_date: todayNz() });
  const [section, setSection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useEffect(() => {
    call(live.eventsPath).then((d) => setEvents(d || [])).catch(() => setEvents([]));
  }, []);
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: `${e.name} · ${fmtDay(e.date_start)}` })), [events]);

  function pick(s) {
    setSection(s);
    setForm((f) => ({ ...f, name: s.name, class_date: s.class_date || f.class_date, height_cm: s.height_cm ? String(s.height_cm) : f.height_cm }));
  }

  async function save(e) {
    e.preventDefault();
    if (!form.event_id) { setErr('Pick the event'); return; }
    setBusy(true); setErr('');
    try {
      const fee = toCents(form.entry_fee);
      if (Number.isNaN(fee)) throw new Error('Entry fee must be an amount in dollars, like 45');
      const { entry_fee, ...rest } = form;
      const body = { ...rest, entry_fee_cents: fee, entries_open: fee !== null && form.entries_open, height_cm: form.height_cm || null, ring: form.ring || null, starts_at: form.starts_at || null, class_no: form.class_no || null, max_entries: form.max_entries || null };
      const { id } = await call(`${live.api}/classes`, { method: 'POST', body: JSON.stringify(body) });
      if (section) {
        const starts = await call(`${live.api}/equipe/sections/${section.section_id}`).catch(() => null);
        if (starts?.length) {
          await call(`${live.api}/classes/${id}/entries`, { method: 'PUT', body: JSON.stringify({ entries: starts, external_section_id: section.section_id }) });
        }
      }
      router.push(`${live.href}/${id}${section ? '' : '?tab=start'}`);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <section className={CARD}>
      <h2 className={`${H2} mb-4`}>New live class</h2>
      <EquipePicker onPick={pick} />
      <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
        <FormField label="Event" required wide hint={live.organizer
          ? <>Not listed? Add the show under <a className={LINK} href={`${BOSSMEDIA_URL}/organizer`} target="_blank" rel="noreferrer">My events</a>. It shows here once EQIndex approves it.</>
          : <>A new show? Add it under <Link className={LINK} href="/admin/events">Events</Link> first.</>}>
          <Dropdown block searchable variant="input" value={form.event_id} placeholder="Pick the event" ariaLabel="Event"
            options={eventOptions} onSelect={(o) => setForm((f) => ({ ...f, event_id: o.value }))} />
        </FormField>
        <FormField label="Class name" required wide>
          <input className={FIELD} value={form.name} onChange={set('name')} maxLength={200} placeholder="1.30m Jump-off" required />
        </FormField>
        <FormField label="Date" required>
          <input type="date" className={FIELD} value={form.class_date} onChange={set('class_date')} required />
        </FormField>
        <FormField label="Ring" optional>
          <input className={FIELD} value={form.ring} onChange={set('ring')} maxLength={60} placeholder="Main arena" />
        </FormField>
        <FormField label="Format" required>
          <Dropdown block variant="input" value={form.format} options={FORMAT_OPTIONS} ariaLabel="Format"
            onSelect={(o) => setForm((f) => ({ ...f, format: o.value }))} />
        </FormField>
        <FormField label="Height (cm)" optional>
          <input type="number" inputMode="numeric" min={50} max={200} className={FIELD} value={form.height_cm} onChange={set('height_cm')} placeholder="130" />
        </FormField>
        <FormField label="First rider starts" optional hint="NZ time. Riders' estimated times count from here.">
          <input type="time" className={FIELD} value={form.starts_at} onChange={set('starts_at')} />
        </FormField>
        <FormField label="Seconds per rider" required hint="120 = a rider every 2 minutes.">
          <input type="number" inputMode="numeric" min={15} max={1800} className={FIELD} value={form.interval_seconds} onChange={set('interval_seconds')} required />
        </FormField>
        <FormField label="Class number" optional hint="As printed in the schedule.">
          <input type="number" inputMode="numeric" min={1} max={999} className={FIELD} value={form.class_no} onChange={set('class_no')} placeholder="5" />
        </FormField>
        <FormField label="Place limit" optional hint="Online entry closes when it is reached. Empty = no limit.">
          <input type="number" inputMode="numeric" min={1} max={500} className={FIELD} value={form.max_entries} onChange={set('max_entries')} placeholder="40" />
        </FormField>
        <FormField label="Entry fee (NZ$)" optional hint="Per horse. Empty = no online entry for this class.">
          <input inputMode="decimal" className={FIELD} value={form.entry_fee} onChange={set('entry_fee')} placeholder="45" />
        </FormField>
        <FormField label="Online entries">
          <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
            <Switch on={form.entries_open} onFlip={() => setForm((f) => ({ ...f, entries_open: !f.entries_open }))} label="Open for online entry" disabled={!form.entry_fee.trim()} />
            {form.entries_open && form.entry_fee.trim() ? 'Open: riders can enter and pay' : 'Closed'}
          </span>
        </FormField>
        {err && <p role="alert" className="text-[13px] text-blood md:col-span-2">{err}</p>}
        <div className="flex gap-2 md:col-span-2">
          <button className={BTN_PRIMARY} disabled={busy}>{busy ? 'Creating…' : section ? 'Create with Equipe start list' : 'Create class'}</button>
          <button type="button" className={BTN} onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

// Online entries of one show (riders who entered on /enter).
function Entries({ rows }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const shows = useMemo(() => {
    const m = new Map();
    for (const r of rows || []) if (!m.has(r.event_id)) m.set(r.event_id, r.event_name);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [rows]);
  const [show, setShow] = useState('');
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const current = show || shows[0]?.value || '';
  useEffect(() => {
    if (!current) return;
    setList(null);
    call(`${live.api}/events/${current}/entries`).then(setList).catch((e) => { setErr(e.message); setList([]); });
  }, [current]);
  if (!shows.length) return null;
  const paid = (list || []).filter((o) => o.status === 'paid');
  return (
    <section className={CARD}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={H2}>Online entries</h2>
          <p className="text-[13px] text-muted">
            Riders enter and pay on <Link className={LINK} href={`/enter/${current}`} target="_blank">the entry page</Link>. Paid entries join the end of each start list, draw the order on the class page.
          </p>
        </div>
        {shows.length > 1 && <Dropdown variant="input" value={current} options={shows} ariaLabel="Show" onSelect={(o) => setShow(o.value)} />}
      </div>
      <EntrySetup eventId={current} />
      {err && <p role="alert" className="mb-2 text-[13px] text-blood">{err}</p>}
      <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead>
            <tr><th className={TH}>Entry</th><th className={TH}>Rider · Horse</th><th className={TH}>Classes</th><th className={`${TH} text-right`}>Total</th><th className={TH}>Status</th></tr>
          </thead>
          <tbody>
            {list === null && <tr><td colSpan={5} className={EMPTY}>Loading…</td></tr>}
            {list?.length === 0 && <tr><td colSpan={5} className={EMPTY}>No online entries yet.</td></tr>}
            {list?.map((o) => (
              <tr key={o.ref}>
                <td className={`${TD} whitespace-nowrap tabular-nums text-muted`}>{o.ref}</td>
                <td className={TD}>
                  <span className="block font-semibold [overflow-wrap:anywhere]">{o.rider_name}</span>
                  <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{o.horse_name} · {o.email}{o.phone ? ` · ${o.phone}` : ''}</span>
                </td>
                <td className={`${TD} text-[13px] text-muted`}>{o.classes.map((c) => c.name).join(', ')}</td>
                <td className={`${TD} text-right tabular-nums`}>{money(o.total_cents)}</td>
                <td className={TD}>{o.status === 'paid' ? <span className="text-moss">Paid</span> : o.status === 'pending' ? <span className="text-ember">Not paid</span> : <span className="text-faint">Cancelled</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list?.length > 0 && <p className="mt-3 text-[13px] text-muted">{paid.length} paid, {money(paid.reduce((s, o) => s + o.total_cents, 0))} taken.</p>}
    </section>
  );
}
