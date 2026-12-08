'use client';
// Build (ESNZ spec 6.1 steps 2 to 5): Basics (each field saves on its own
// when you leave it, never publishes), Programme (days, rings, classes:
// add, edit, duplicate, delete), Entries and money (window, fees, extras),
// Team and scoring (who scores and who signs off).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AREA, FIELD, FILE, FormField } from '../AdminForm';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import Modal, { BTN_OUTLINE, ConfirmDialog } from '../Modal';
import Switch from '../Switch';
import EntrySetup from '../live/EntrySetup';
import { fmtDay } from '../../lib/dates';
import { FORMAT_OPTIONS, money, toCents } from '../../lib/live.mjs';
import { ROLE_LABEL, csvName, programme, showDays, parsePrizes, prizesText } from '../../lib/organizer.mjs';
import { classTemplate, readClassCsv } from '../../lib/class-import.mjs';
import { Note, SECTION_TITLE, downloadCsv } from './bits';
import ShowSponsors from './ShowSponsors';
import SponsorEnquiries from './SponsorEnquiries';
import ShowDocuments from './ShowDocuments';
import { useConfirm } from '../useConfirm';

const SECTIONS = [['basics', 'Basics'], ['programme', 'Programme'], ['money', 'Entries and money'], ['team', 'Team and scoring']];
const DEFAULT_INTERVAL = 120;


export default function BuildTab({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  // Sponsor library + this show's line-up: the Sponsors block and the class dialog share it.
  const [sponsors, setSponsors] = useState(null);
  const loadSponsors = async () => setSponsors(await call(`${live.api}/shows/${view.show.id}/sponsors`).catch(() => ({ library: [], show: [] })));
  useEffect(() => { loadSponsors(); }, [view.show.id]);
  // Files riders open from the entry page.
  const [docs, setDocs] = useState(null);
  const loadDocs = async () => setDocs(await call(`${live.api}/shows/${view.show.id}/documents`).catch(() => []));
  useEffect(() => { loadDocs(); }, [view.show.id]);
  const done = Object.fromEntries(view.steps.map((s) => [s.key, s.done]));
  const stepOf = { basics: 'basics', programme: 'programme', money: 'entries', team: 'team' };
  return (
    <>
      <nav aria-label="Build steps" className="mb-8 flex flex-wrap gap-2">
        {SECTIONS.map(([k, label], i) => (
          <a key={k} href={`#${k}`} className="inline-flex items-center gap-2 border border-line px-3 py-1.5 text-[13px] text-body no-underline hover:border-faint/60">
            <span className={done[stepOf[k]] ? 'text-moss' : 'text-faint'} aria-hidden="true">{done[stepOf[k]] ? '✓' : i + 2}</span>{label}
          </a>
        ))}
      </nav>
      <Basics view={view} reload={reload} />
      <ShowSponsors showId={view.show.id} data={sponsors} reload={loadSponsors} canManage={!!view.can?.manage} />
      <SponsorEnquiries showId={view.show.id} canManage={!!view.can?.manage} />
      <ShowDocuments showId={view.show.id} docs={docs} reload={loadDocs} canManage={!!view.can?.manage} />
      <Programme view={view} reload={reload} sponsors={sponsors?.library || []} />
      <section id="money" className="scroll-mt-24">
        <SectionHead step={4} title="Entries and money" text="When online entry opens and closes, what riders see, and the extras they can add. Class fees are set per class in the programme." />
        <div className={CARD}><EntrySetup eventId={view.show.id} onSaved={reload} /></div>
      </section>
      <Team view={view} reload={reload} />
    </>
  );
}

function SectionHead({ step, title, text }) {
  return (
    <div className="mb-4">
      <p className="eyebrow">Step {step}</p>
      <h2 className={`${SECTION_TITLE} mt-2`}>{title}</h2>
      {text && <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

// ---------------- Basics (autosave per field) ----------------

const BASIC_FIELDS = ['name', 'venue', 'region', 'date_start', 'date_end', 'description', 'contact_name', 'contact_phone'];

function Basics({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const pick = (s) => Object.fromEntries(BASIC_FIELDS.map((k) => [k, s[k] || '']));
  const [form, setForm] = useState(() => pick(view.show));
  const [saved, setSaved] = useState(() => pick(view.show));
  const [state, setState] = useState({});
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(k) {
    if (form[k] === saved[k]) return;
    setState((s) => ({ ...s, [k]: 'saving' }));
    try {
      await call(`${live.api}/shows/${view.show.id}`, { method: 'PATCH', body: JSON.stringify({ [k]: form[k] }) });
      setSaved((v) => ({ ...v, [k]: form[k] }));
      setState((s) => ({ ...s, [k]: 'saved' }));
      reload();
    } catch (e) { setState((s) => ({ ...s, [k]: e.message })); }
  }
  const hint = (k, fallback) => {
    const st = state[k];
    if (st === 'saving') return 'Saving…';
    if (st === 'saved') return 'Saved';
    return fallback;
  };
  const error = (k) => (state[k] && !['saving', 'saved'].includes(state[k]) ? state[k] : undefined);
  const field = (k, label, props = {}, extra = {}) => (
    <FormField label={label} required={extra.required} optional={extra.optional} wide={extra.wide} hint={hint(k, extra.hint)} error={error(k)}>
      {extra.area
        ? <textarea className={AREA} rows={3} value={form[k]} onChange={set(k)} onBlur={() => save(k)} {...props} />
        : <input className={FIELD} value={form[k]} onChange={set(k)} onBlur={() => save(k)} {...props} />}
    </FormField>
  );
  return (
    <section id="basics" className="scroll-mt-24">
      <SectionHead step={2} title="Basics" text="Each field saves when you leave it. Nothing goes public until you publish." />
      <div className={`${CARD} grid gap-4 md:grid-cols-2`}>
        {field('name', 'Show name', { maxLength: 160 }, { required: true, wide: true })}
        {field('venue', 'Venue', { maxLength: 160 }, { required: true })}
        {field('region', 'Region', { maxLength: 60 }, { optional: true })}
        {field('date_start', 'First day', { type: 'date' }, { required: true })}
        {field('date_end', 'Last day', { type: 'date', min: form.date_start }, { required: true, hint: 'Class dates do not move when you change the show dates.' })}
        {field('description', 'Public summary', { maxLength: 2000 }, { optional: true, wide: true, area: true, hint: 'A few lines for riders: what the show is, grounds, parking.' })}
        {field('contact_name', 'Contact name', { maxLength: 120 }, { optional: true })}
        {field('contact_phone', 'Contact phone', { maxLength: 40, inputMode: 'tel' }, { optional: true, hint: 'The contact email is under Entries and money.' })}
      </div>
    </section>
  );
}

// ---------------- Programme ----------------

const EMPTY_CLASS = { name: '', class_no: '', class_date: '', ring: '', starts_at: '', height_cm: '', format: 'none', interval_seconds: String(DEFAULT_INTERVAL), entry_fee: '', max_entries: '', entries_open: false, series_key: '', hc_allowed: false, hc_fee: '', sponsor_id: '', sponsor_price: '', prizes: '', article: '', note: '' };
const formOf = (c) => ({
  name: c.name, class_no: c.class_no ?? '', class_date: c.class_date, ring: c.ring || '', starts_at: c.starts_at || '',
  height_cm: c.height_cm ?? '', format: c.format, interval_seconds: String(c.interval_seconds || DEFAULT_INTERVAL),
  entry_fee: c.entry_fee_cents == null ? '' : String(c.entry_fee_cents / 100), max_entries: c.max_entries ?? '', entries_open: !!c.entries_open, series_key: c.series_key || '',
  hc_allowed: !!c.hc_allowed, hc_fee: c.hc_fee_cents == null ? '' : String(c.hc_fee_cents / 100), sponsor_id: c.sponsor_id || '', sponsor_price: c.sponsor_price_cents == null ? '' : String(c.sponsor_price_cents / 100),
  prizes: prizesText(c.prize_cents), article: c.article || '', note: c.note || '',
});

function Programme({ view, reload, sponsors }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [editing, setEditing] = useState(null); // { id?, form }
  const [removing, setRemoving] = useState(null);
  const [importing, setImporting] = useState(false);
  const [series, setSeries] = useState([]);
  useEffect(() => { call(`${live.api}/series`).then(setSeries).catch(() => setSeries([])); }, []);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const days = showDays(view.show.date_start, view.show.date_end);
  // Deleted rows leave the screen at once; the refresh confirms it.
  const [gone, setGone] = useState(() => new Set());
  const groups = programme(view.classes.filter((c) => !gone.has(c.id)));
  const [picked, setPicked] = useState(() => new Set());
  const [bulk, setBulk] = useState(null); // 'delete' | label of the running action
  const [confirmBulk, setConfirmBulk] = useState(false);
  const pickable = (c) => c.scored === 0 && c.status === 'scheduled';
  const chosen = view.classes.filter((c) => picked.has(c.id) && pickable(c));
  const togglePick = (ids) => setPicked((s) => {
    const n = new Set(s);
    const all = ids.every((id) => n.has(id));
    ids.forEach((id) => (all ? n.delete(id) : n.add(id)));
    return n;
  });
  const allPicked = (list) => { const ids = list.filter(pickable).map((c) => c.id); return ids.length > 0 && ids.every((id) => picked.has(id)); };

  // One request per class (the server checks each one again); failures are listed, the rest still go through.
  async function runBulk(label, list, fn, { hide = false } = {}) {
    setBulk(label); setErr('');
    if (hide) setGone((g) => new Set([...g, ...list.map((c) => c.id)]));
    const results = await Promise.allSettled(list.map(fn));
    const failed = list.filter((_, i) => results[i].status === 'rejected');
    setPicked(new Set(failed.map((c) => c.id)));
    if (failed.length) setErr(`${failed.length} of ${list.length} classes could not be changed: ${failed.map((c) => c.name).join(', ')}. ${results.find((r) => r.status === 'rejected').reason?.message || ''}`);
    try { await reload(); } catch (e) { setErr(e.message); }
    setGone(new Set());
    setBulk(null); setConfirmBulk(false);
  }
  const bulkDelete = () => runBulk('delete', chosen, (c) => call(`${live.api}/classes/${c.id}`, { method: 'DELETE' }), { hide: true });
  const bulkOnline = (on) => {
    const list = on ? chosen.filter((c) => c.entry_fee_cents != null) : chosen;
    if (on && list.length < chosen.length) setErr(`${chosen.length - list.length} classes have no entry fee yet and were left off`);
    return runBulk(on ? 'on' : 'off', list, (c) => call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ entries_open: on }) }));
  };
  const bulkMove = (day) => day && runBulk('move', chosen, (c) => call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ class_date: day }) }));

  // Switches flip at once; the save and the show refresh run behind them.
  const [onlineNow, setOnlineNow] = useState({});
  const isOnline = (c) => onlineNow[c.id] ?? c.entries_open;
  async function flipOnline(c) {
    setErr('');
    const next = !isOnline(c);
    if (next && c.entry_fee_cents == null) { setErr(`Set an entry fee for ${c.name} first (Edit)`); return; }
    setOnlineNow((m) => ({ ...m, [c.id]: next }));
    try {
      await call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ entries_open: next }) });
      await reload();
    } catch (e) { setErr(e.message); }
    setOnlineNow(({ [c.id]: _, ...rest }) => rest);
  }
  async function remove() {
    setBusy(removing.id); setErr('');
    try { await call(`${live.api}/classes/${removing.id}`, { method: 'DELETE' }); setRemoving(null); await reload(); }
    catch (e) { setErr(e.message); setRemoving(null); }
    setBusy('');
  }
  const duplicate = (c) => setEditing({ form: { ...formOf(c), name: `${c.name} (copy)`, class_no: '' } });

  return (
    <section id="programme" className="mt-4 scroll-mt-24">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHead step={3} title="Programme" text="Days, rings and classes. Riders see them in this order. Times feed the estimated start times on the day." />
        <div className="mb-4 flex gap-2">
          <a className={`${BTN} inline-flex h-10 items-center px-4 text-[14px] no-underline`} href={`/enter/${view.show.id}/schedule`} target="_blank" rel="noreferrer">Schedule</a>
          <button className={`${BTN} h-10 px-4 text-[14px]`} onClick={() => setImporting(true)}>Import CSV</button>
          <button className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} onClick={() => setEditing({ form: { ...EMPTY_CLASS, class_date: days[0] } })}>Add class</button>
        </div>
      </div>
      <Note err={err} />
      {picked.size > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 border border-line bg-card px-4 py-3 text-[14px]" role="toolbar" aria-label="Bulk actions">
          <span className="mr-2 font-semibold text-white">{chosen.length} selected</span>
          <button className={`${BTN} h-9 px-3 text-[13px]`} disabled={!!bulk || !chosen.length} onClick={() => bulkOnline(true)}>{bulk === 'on' ? 'Opening…' : 'Online entry on'}</button>
          <button className={`${BTN} h-9 px-3 text-[13px]`} disabled={!!bulk || !chosen.length} onClick={() => bulkOnline(false)}>{bulk === 'off' ? 'Closing…' : 'Online entry off'}</button>
          <select className={`${FIELD} h-9 w-auto text-[13px]`} aria-label="Move selected to day" value="" disabled={!!bulk || !chosen.length} onChange={(e) => bulkMove(e.target.value)}>
            <option value="">{bulk === 'move' ? 'Moving…' : 'Move to day…'}</option>
            {days.map((d) => <option key={d} value={d}>{fmtDay(d)}</option>)}
          </select>
          <button className="h-9 px-3 text-[13px] text-blood hover:underline cursor-pointer disabled:opacity-50" disabled={!!bulk || !chosen.length} onClick={() => setConfirmBulk(true)}>Delete selected</button>
          <button className="ml-auto h-9 px-3 text-[13px] text-muted hover:text-white cursor-pointer" disabled={!!bulk} onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
      {!groups.length && <div className={CARD}><p className="py-6 text-center text-muted">No classes yet. Add the first one.</p></div>}
      {groups.map((d) => (
        <div key={d.day} className={CARD}>
          <p className="eyebrow flex items-center gap-3">
            <input type="checkbox" className="h-4 w-4 cursor-pointer accent-white" aria-label={`Select every class on ${fmtDay(d.day)}`}
              checked={allPicked(d.rings.flatMap((r) => r.classes))} onChange={() => togglePick(d.rings.flatMap((r) => r.classes).filter(pickable).map((c) => c.id))} />
            <span>{fmtDay(d.day)}{(d.day < view.show.date_start || d.day > view.show.date_end) && <span className="ml-2 text-blood">outside the show days</span>}</span></p>
          {d.rings.map((r) => (
            <div key={r.ring} className="mt-4">
              <p className="mb-1 text-[13px] font-semibold text-white">{r.ring}</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] table-fixed border-collapse text-[14px]">
                  {/* Same column widths in every ring and day, so the tables line up. */}
                  <colgroup>
                    <col className="w-[36px]" /><col className="w-[56px]" /><col className="w-[72px]" /><col /><col className="w-[112px]" /><col className="w-[72px]" /><col className="w-[112px]" /><col className="w-[270px]" />
                  </colgroup>
                  <thead>
                    <tr className="text-left text-[12px] text-muted">
                      <th className="py-2 pr-2"><input type="checkbox" className="h-4 w-4 cursor-pointer accent-white" aria-label={`Select every class in ${r.ring}`} checked={allPicked(r.classes)} onChange={() => togglePick(r.classes.filter(pickable).map((c) => c.id))} /></th>
                      <th className="py-2 pr-3 font-medium">No.</th><th className="py-2 pr-3 font-medium">Time</th><th className="py-2 pr-3 font-medium">Class</th>
                      <th className="py-2 pr-3 text-right font-medium">Fee</th><th className="py-2 pr-3 text-right font-medium">Riders</th>
                      <th className="py-2 pr-3 text-center font-medium">Online entry</th><th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.classes.map((c) => (
                      <tr key={c.id} className="border-t border-rowline align-middle">
                        <td className="py-2.5 pr-2"><input type="checkbox" className="h-4 w-4 cursor-pointer accent-white disabled:cursor-not-allowed disabled:opacity-30" aria-label={`Select ${c.name}`} title={pickable(c) ? undefined : 'Scored or running classes cannot be changed in bulk'} disabled={!pickable(c)} checked={picked.has(c.id)} onChange={() => togglePick([c.id])} /></td>
                        <td className="py-2.5 pr-3 tabular-nums text-muted">{c.class_no ?? '—'}</td>
                        <td className={`py-2.5 pr-3 tabular-nums ${c.starts_at ? 'text-body' : 'text-blood'}`}>{c.starts_at || 'Set time'}</td>
                        <td className="py-2.5 pr-3">
                          <span className="text-white [overflow-wrap:anywhere]">{c.name}</span>
                          <span className="block text-[12px] text-muted">{[c.height_cm && `${c.height_cm}cm`, FORMAT_OPTIONS.find((f) => f.value === c.format)?.label, seriesLabel(c.series_key, series), c.max_entries && `max ${c.max_entries}`, c.hc_allowed && 'HC', c.sponsor_name && `presented by ${c.sponsor_name}`, !c.sponsor_name && c.sponsor_price_cents != null && `looking for a sponsor, ${money(c.sponsor_price_cents)}`].filter(Boolean).join(' · ')}</span>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{c.entry_fee_cents == null ? <span className="text-faint">—</span> : money(c.entry_fee_cents)}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{c.starters}</td>
                        <td className="py-2.5 pr-3 text-center"><Switch size="sm" on={isOnline(c)} onFlip={() => flipOnline(c)} disabled={c.status !== 'scheduled'} label={`Online entry for ${c.name}`} /></td>
                        <td className="py-2.5 whitespace-nowrap">
                          <button className="px-1.5 text-[13px] text-body hover:text-white cursor-pointer" onClick={() => setEditing({ id: c.id, form: formOf(c), status: c.status })}>Edit</button>
                          <button className="px-1.5 text-[13px] text-muted hover:text-white cursor-pointer" onClick={() => duplicate(c)}>Duplicate</button>
                          <Link className="px-1.5 text-[13px] text-muted no-underline hover:text-white" href={`/organizer/live/${c.id}?tab=start`}>Start list</Link>
                          {c.scored === 0 && <button className="px-1.5 text-[13px] text-muted hover:text-blood cursor-pointer" onClick={() => setRemoving(c)}>Delete</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      ))}
      {importing && <ImportClasses show={view.show} series={series} sponsors={sponsors} onClose={() => setImporting(false)} onDone={reload} />}
      {editing && <ClassDialog show={view.show} days={days} series={series} sponsors={sponsors} editing={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
      {confirmBulk && (() => {
        const riders = chosen.reduce((n, c) => n + c.starters, 0);
        const withRiders = chosen.filter((c) => c.starters > 0).length;
        return (
          <ConfirmDialog title={`Delete ${chosen.length} ${chosen.length === 1 ? 'class' : 'classes'}?`}
            body={withRiders ? `${withRiders} of them already have riders (${riders} in total). Their entries stay, but they lose these classes. This cannot be undone.` : 'Nobody has entered these classes yet. This cannot be undone.'}
            confirmLabel={`Delete ${chosen.length}`} busy={bulk === 'delete'} onCancel={() => setConfirmBulk(false)} onConfirm={bulkDelete} />
        );
      })()}
      {removing && (
        <ConfirmDialog title={`Delete ${removing.name}?`} body={removing.starters ? `${removing.starters} riders are on its start list. Their entries stay, but they lose this class.` : 'Nobody has entered it yet.'}
          confirmLabel="Delete class" busy={busy === removing.id} onCancel={() => setRemoving(null)} onConfirm={remove} />
      )}
    </section>
  );
}

function ClassDialog({ show, days, series, sponsors, editing, onClose, onSaved }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [form, setForm] = useState(editing.form);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const running = editing.status && editing.status !== 'scheduled';

  async function save(e) {
    e?.preventDefault();
    setBusy(true); setErr('');
    try {
      const fee = toCents(form.entry_fee);
      if (Number.isNaN(fee)) throw new Error('Entry fee must be an amount in dollars, like 45');
      const hcFee = form.hc_allowed ? toCents(form.hc_fee) : null;
      if (Number.isNaN(hcFee)) throw new Error('HC fee must be an amount in dollars, like 45, or empty');
      const prizes = parsePrizes(form.prizes);
      if (Number.isNaN(prizes)) throw new Error('Prize money must be amounts in dollars per place, like 500, 300, 200');
      const sponsorPrice = toCents(form.sponsor_price);
      if (Number.isNaN(sponsorPrice)) throw new Error('Sponsorship price must be an amount in dollars, like 250, or empty');
      const { entry_fee, hc_fee, prizes: _p, sponsor_price: _s, ...rest } = form;
      const body = {
        ...rest, sponsor_price_cents: sponsorPrice, prize_cents: prizes, entry_fee_cents: fee, entries_open: fee !== null && form.entries_open, hc_fee_cents: hcFee, sponsor_id: form.sponsor_id || null,
        height_cm: form.height_cm || null, ring: form.ring || null, starts_at: form.starts_at || null, class_no: form.class_no || null, max_entries: form.max_entries || null,
      };
      // A running class keeps its scoring set-up (spec 6.1: no accidental disruption).
      if (running) delete body.format;
      if (editing.id) await call(`${live.api}/classes/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await call(`${live.api}/classes`, { method: 'POST', body: JSON.stringify({ ...body, event_id: show.id }) });
      await onSaved();
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <Modal wide title={editing.id ? `Edit ${editing.form.name}` : 'Add class'} sub={running ? 'This class is running: its format is locked.' : undefined} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy}>{busy ? 'Saving…' : editing.id ? 'Save class' : 'Add class'}</button>
      </>}>
      <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
        <FormField label="Class name" required wide>
          <input className={FIELD} value={form.name} onChange={set('name')} maxLength={200} placeholder="1.10m Speed" required />
        </FormField>
        <FormField label="Article" optional hint="Rules article, like 238 2.1. Empty = read from the class name.">
          <input className={FIELD} value={form.article} onChange={set('article')} maxLength={40} placeholder="238 2.1" />
        </FormField>
        <FormField label="Note" optional hint="One line under the class on the schedule.">
          <input className={FIELD} value={form.note} onChange={set('note')} maxLength={200} placeholder="Non ESNZ Series · plus Style Prize" />
        </FormField>
        <FormField label="Day" required>
          <Dropdown block variant="input" value={form.class_date} ariaLabel="Day"
            options={[...new Set([...days, form.class_date].filter(Boolean))].sort().map((d) => ({ value: d, label: fmtDay(d) }))}
            onSelect={(o) => setForm((f) => ({ ...f, class_date: o.value }))} />
        </FormField>
        <FormField label="Ring" optional hint="Empty = Main arena.">
          <input className={FIELD} value={form.ring} onChange={set('ring')} maxLength={60} placeholder="Main arena" />
        </FormField>
        <FormField label="Class number" optional>
          <input type="number" inputMode="numeric" min={1} max={999} className={FIELD} value={form.class_no} onChange={set('class_no')} />
        </FormField>
        <FormField label="First rider starts" required hint="NZ time.">
          <input type="time" className={FIELD} value={form.starts_at} onChange={set('starts_at')} />
        </FormField>
        <FormField label="Height (cm)" optional>
          <input type="number" inputMode="numeric" min={50} max={200} className={FIELD} value={form.height_cm} onChange={set('height_cm')} />
        </FormField>
        <FormField label="Format" required>
          <Dropdown block variant="input" value={form.format} options={FORMAT_OPTIONS} ariaLabel="Format" disabled={running}
            onSelect={(o) => setForm((f) => ({ ...f, format: o.value }))} />
        </FormField>
        <FormField label="Series" hint="Points go to this series when results are official." wide>
          <Dropdown block searchable variant="input" value={form.series_key} ariaLabel="Series"
            options={[{ value: '', label: 'Detect from the class name' }, { value: 'none', label: 'Not a series class' }, ...series.map((x) => ({ value: x.key, label: x.name }))]}
            onSelect={(o) => setForm((f) => ({ ...f, series_key: o.value }))} />
        </FormField>
        <FormField label="Class sponsor" optional hint="Shown as “presented by” under the class name. Add logos under Sponsors." wide>
          <Dropdown block searchable variant="input" value={form.sponsor_id} ariaLabel="Class sponsor"
            options={[{ value: '', label: 'No sponsor' }, ...sponsors.map((x) => ({ value: x.id, label: x.name }))]}
            onSelect={(o) => setForm((f) => ({ ...f, sponsor_id: o.value }))} />
        </FormField>
        {!form.sponsor_id && (
          <FormField label="Looking for a sponsor (NZ$)" optional hint="Asking price. The class shows on the show's sponsor page and businesses can make an offer." wide>
            <input inputMode="decimal" className={FIELD} value={form.sponsor_price} onChange={set('sponsor_price')} placeholder="250" />
          </FormField>
        )}
        <FormField label="Seconds per rider" required hint="120 = a rider every 2 minutes.">
          <input type="number" inputMode="numeric" min={15} max={1800} className={FIELD} value={form.interval_seconds} onChange={set('interval_seconds')} />
        </FormField>
        <FormField label="Entry fee (NZ$)" optional hint="Per horse. Empty = no online entry.">
          <input inputMode="decimal" className={FIELD} value={form.entry_fee} onChange={set('entry_fee')} placeholder="45" />
        </FormField>
        <FormField label="Prize money (NZ$)" optional hint="Per place, 1st first. Finance works out who gets what.">
          <input inputMode="decimal" className={FIELD} value={form.prizes} onChange={set('prizes')} placeholder="500, 300, 200, 100" />
        </FormField>
        <FormField label="Place limit" optional hint="Online entry stops when it is reached.">
          <input type="number" inputMode="numeric" min={1} max={500} className={FIELD} value={form.max_entries} onChange={set('max_entries')} />
        </FormField>
        <FormField label="Online entries" wide>
          <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
            <Switch on={form.entries_open} onFlip={() => setForm((f) => ({ ...f, entries_open: !f.entries_open }))} label="Open for online entry" disabled={!String(form.entry_fee).trim()} />
            {form.entries_open && String(form.entry_fee).trim() ? 'Open: riders can enter and pay' : 'Closed'}
          </span>
        </FormField>
        <FormField label="HC (non-competing)" hint="Riders may ride HC: scored, but no placing and not in the official results.">
          <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
            <Switch on={form.hc_allowed} onFlip={() => setForm((f) => ({ ...f, hc_allowed: !f.hc_allowed }))} label="Allow HC entries" />
            {form.hc_allowed ? 'HC allowed' : 'No HC'}
          </span>
        </FormField>
        {form.hc_allowed && (
          <FormField label="HC fee (NZ$)" optional hint="Empty = the normal entry fee.">
            <input inputMode="decimal" className={FIELD} value={form.hc_fee} onChange={set('hc_fee')} placeholder={form.entry_fee || '45'} />
          </FormField>
        )}
        <Note err={err} />
      </form>
    </Modal>
  );
}

// Programme from a spreadsheet: download the template, fill it in, check
// every row here, then add the good rows one by one (the API checks again).
function ImportClasses({ show, series, sponsors, onClose, onDone }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [file, setFile] = useState('');
  const [parsed, setParsed] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { added, failed: [{ line, name, error }] }
  const good = parsed?.rows.filter((r) => !r.errors.length) || [];
  const bad = parsed?.rows.filter((r) => r.errors.length) || [];

  async function pick(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f.name); setDone(null);
    if (!/\.(csv|txt)$/i.test(f.name)) { setParsed({ rows: [], error: 'Save the sheet as CSV first (File > Save as > CSV) and pick that file.' }); return; }
    setParsed(readClassCsv(await f.text(), show, series, sponsors));
  }
  async function run() {
    setBusy(true);
    let added = 0;
    const failed = [];
    for (const r of good) {
      try { await call(`${live.api}/classes`, { method: 'POST', body: JSON.stringify({ ...r.body, event_id: show.id }) }); added += 1; }
      catch (x) { failed.push({ line: r.line, name: r.name, error: x.message }); }
    }
    setDone({ added, failed });
    setBusy(false);
    await onDone();
  }

  return (
    <Modal wide title="Import classes" sub="One class per row. Start from the template so the columns match." onClose={onClose}
      footer={done ? <button type="button" className={BTN_PRIMARY} onClick={onClose}>Done</button> : <>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={run} disabled={busy || !good.length}>
          {busy ? 'Importing…' : good.length ? `Import ${good.length} ${good.length === 1 ? 'class' : 'classes'}` : 'Import'}
        </button>
      </>}>
      <ol className="grid gap-3 text-[13px] md:grid-cols-2">
        <li className="border border-line p-4">
          <p className="font-semibold text-white">1. Get the template</p>
          <p className="mt-1 text-muted">Opens in Excel, Numbers or Google Sheets. Day can be a date or Day 1, Day 2.</p>
          <button type="button" className={`${BTN} mt-3 h-9 px-3 text-[13px]`} onClick={() => downloadCsv(csvName(show.name, 'classes-template'), classTemplate(show, series, sponsors))}>Download template</button>
        </li>
        <li className="border border-line p-4">
          <p className="font-semibold text-white">2. Pick your file</p>
          <p className="mt-1 text-muted">Saved as CSV. Nothing is added until you press Import.</p>
          <input type="file" accept=".csv,text/csv" onChange={pick} className={`${FILE} mt-3`} aria-label="Classes CSV file" />
        </li>
      </ol>

      {parsed?.error && <p role="alert" className="mt-4 text-[13px] text-blood">{parsed.error}</p>}
      {done && (
        <p role="status" className={`mt-4 text-[13px] ${done.failed.length ? 'text-ember' : 'text-moss'}`}>
          {done.added} {done.added === 1 ? 'class' : 'classes'} added{done.failed.length ? `, ${done.failed.length} refused (see below)` : '.'}
        </p>
      )}
      {parsed?.rows.length > 0 && (
        <>
          <p className="mt-5 text-[13px] text-muted">
            {file}: {good.length} ready{bad.length ? `, ${bad.length} with problems (skipped, fix them and import the file again)` : ''}.
          </p>
          <div className="mt-2 max-h-[340px] overflow-auto border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 bg-card2 text-muted">
                <tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Class</th><th className="px-3 py-2 font-medium">Day</th><th className="px-3 py-2 font-medium">Start</th><th className="px-3 py-2 font-medium">Fee</th><th className="px-3 py-2 font-medium">Check</th></tr>
              </thead>
              <tbody>
                {parsed.rows.map((r) => {
                  const refused = done?.failed.find((x) => x.line === r.line);
                  const problems = refused ? [refused.error] : r.errors;
                  return (
                    <tr key={r.line} className="border-t border-line align-top">
                      <td className="px-3 py-2 tabular-nums text-faint">{r.line}</td>
                      <td className="px-3 py-2 text-white [overflow-wrap:anywhere]">{r.body.class_no ? `${r.body.class_no}. ` : ''}{r.name || '–'}{r.body.ring ? <span className="block text-[12px] text-muted">{r.body.ring}</span> : null}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-body">{r.body.class_date ? fmtDay(r.body.class_date) : '–'}</td>
                      <td className="px-3 py-2 tabular-nums text-body">{r.body.starts_at || '–'}</td>
                      <td className="px-3 py-2 tabular-nums text-body">{r.body.entry_fee_cents == null ? '–' : money(r.body.entry_fee_cents)}</td>
                      <td className="px-3 py-2">
                        {problems.length
                          ? <ul className="space-y-0.5 text-[12px] text-blood">{problems.map((t) => <li key={t}>{t}</li>)}</ul>
                          : <span className="text-[12px] text-moss">{done ? 'Added' : 'OK'}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

// "Grand Prix Series" for a key, "Not series" for none, nothing while unset.
function seriesLabel(key, series) {
  if (!key) return '';
  if (key === 'none') return 'Not series';
  return series.find((x) => x.key === key)?.name || key;
}

// ---------------- Team and scoring ----------------

function Team({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('scorer');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const [confirm, confirmDialog] = useConfirm();
  const base = `${live.api}/shows/${view.show.id}`;

  async function run(key, fn, ok) {
    setBusy(key); setMsg({});
    try { await fn(); setMsg({ ok }); await reload(); }
    catch (e) { setMsg({ err: e.message }); }
    setBusy('');
  }
  const add = (e) => {
    e.preventDefault();
    run('add', async () => { await call(`${base}/team`, { method: 'POST', body: JSON.stringify({ email, role }) }); setEmail(''); }, `Added as ${ROLE_LABEL[role].toLowerCase()}.`);
  };
  // Flips at once, saves behind; back to the saved value if the save fails.
  const [combinedNow, setCombinedNow] = useState(null);
  const combined = combinedNow ?? view.show.combined_roles;
  async function flipCombined() {
    const next = !combined;
    setCombinedNow(next); setMsg({});
    try {
      await call(base, { method: 'PATCH', body: JSON.stringify({ combined_roles: next }) });
      await reload();
    } catch (e) { setMsg({ err: e.message }); }
    setCombinedNow(null);
  }
  return (
    <section id="team" className="mt-4 scroll-mt-24">
      <SectionHead step={5} title="Team and scoring" text="Each person signs in with their own EQEvents account, no shared logins. Scorers record faults and times. Verifiers check the class and sign it off as official." />
      <div className={CARD}>
        {confirmDialog}
        <div className="flex items-start gap-4">
          <Switch on={combined} label="Small show: organiser may score and sign off" onFlip={flipCombined} />
          <div>
            <p className="text-[14px] text-white">Small show: I score and sign off myself</p>
            <p className="mt-1 text-[13px] text-muted">
              {combined ? 'On. You can score and sign off. Every action still records who did it and in which role.'
                : 'Off. Only the scorers and verifiers below can score and sign off.'}
            </p>
          </div>
        </div>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {view.team.length === 0 && <li className="py-4 text-[14px] text-muted">Nobody on the team yet.</li>}
          {view.team.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0"><span className="text-white">{m.name}</span><span className="ml-2 text-[13px] text-muted [overflow-wrap:anywhere]">{m.email}</span></span>
              <span className="flex items-center gap-3">
                <span className="eyebrow">{ROLE_LABEL[m.role]}</span>
                <button className="text-[13px] text-muted hover:text-blood cursor-pointer" disabled={busy === m.id}
                  onClick={async () => { if (await confirm({ title: `Remove ${m.name}?`, body: `They can no longer ${m.role === 'entries' ? 'manage entries' : m.role === 'verifier' ? 'verify and sign off classes' : 'score classes'} for this show.`, confirmLabel: 'Remove from team' })) run(m.id, () => call(`${base}/team/${m.id}`, { method: 'DELETE' }), `${m.name} removed.`); }}>{busy === m.id ? 'Removing…' : 'Remove'}</button>
              </span>
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="mt-5 flex flex-wrap items-end gap-3">
          <FormField label="Their EQEvents email" className="min-w-[240px] flex-1">
            <input type="email" className={FIELD} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="scorer@example.com" required />
          </FormField>
          <FormField label="Role">
            <Dropdown variant="input" value={role} ariaLabel="Role" options={Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }))} onSelect={(o) => setRole(o.value)} />
          </FormField>
          <button className={BTN} disabled={busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Add to team'}</button>
        </form>
        <div className="mt-3"><Note ok={msg.ok} err={msg.err} /></div>
      </div>
    </section>
  );
}
