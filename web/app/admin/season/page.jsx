'use client';
// Season at a glance: which shows still need results, which wait in review,
// where results come from, and where EQIndex differs from the ESNZ calendar.
// Two fixes live here: pull an event's results back into review, and merge
// a duplicate event into the real one.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY, H1, H2, LINK, SUB, TABLE, TABLEWRAP, TH, TD, NUM, BTN_PRIMARY } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { fmtRange, fmtDay } from '../../../lib/dates';
import { sourceLabel } from '../../../lib/resultDrafts';
import { SEASON_TABS, inTab, seasonCounts, calendarNotes, resultsSource, mergeDefaults, canFix, fixBody } from '../../../lib/season';
import { RowBtn, StatusPill, FilterSelect } from '../../../components/TableBits';
import { CheckField, FormNotice } from '../../../components/AdminForm';
import Modal, { BTN_OUTLINE, Field } from '../../../components/Modal';
import Dropdown from '../../../components/Dropdown';

const TAB_BTN = 'rounded-md px-3 py-1.5 font-semibold bg-transparent border-0 cursor-pointer whitespace-nowrap transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const MERGE_PARTS = [
  ['name', 'Name'],
  ['dates', 'Dates'],
  ['venue', 'Venue'],
  ['esnz', 'ESNZ calendar link', 'ESNZ id, tier, series flags and the public page address'],
];

export default function SeasonPage() {
  const call = useAdminApi();
  const [season, setSeason] = useState('');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('all');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [merging, setMerging] = useState(null);
  const [pulling, setPulling] = useState(null);
  const [fixing, setFixing] = useState(null);

  function load(s = season) {
    setErr('');
    return call(`/admin/season${s ? `?season=${encodeURIComponent(s)}` : ''}`)
      .then((d) => { setData(d); setSeason(d.season || ''); })
      .catch((e) => setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message));
  }
  useEffect(() => { load(''); }, []);

  const counts = useMemo(() => seasonCounts(data), [data]);
  const rows = (data?.events || []).filter((e) => inTab(e, tab));
  const done = (text) => { setMsg(text); setMerging(null); setPulling(null); setFixing(null); load(); };

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className={H1}>Season</h1>
          <p className="text-muted text-sm max-w-3xl">Every show of the season: what still needs results, what waits in review, where results come from, and where EQIndex differs from the ESNZ calendar.</p>
        </div>
        {data?.seasons?.length > 0 && (
          <FilterSelect value={season} ariaLabel="Season" onChange={(v) => { setSeason(v); load(v); }}
            options={data.seasons.map((s) => [s, s])} />
        )}
      </header>
      <FormNotice tone="error">{err}</FormNotice>
      <FormNotice tone="success">{msg}</FormNotice>
      {!data && !err && <section className={CARD}><p className={EMPTY}>Loading…</p></section>}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 rounded-xl border border-line bg-card mb-6 overflow-hidden" role="tablist" aria-label="Show">
            {SEASON_TABS.map((t, i) => (
              <button key={t.value} role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
                className={`min-w-0 px-5 py-4 md:px-6 text-left border-0 border-line cursor-pointer transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold ${tab === t.value ? 'bg-card2' : 'bg-transparent hover:bg-white/[0.03]'} ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t md:border-t-0' : ''} ${i === 2 ? 'md:border-l' : ''}`}>
                <span className={`block text-[13px] font-medium ${tab === t.value ? 'text-white' : 'text-muted'}`}>{t.label}</span>
                <span className="block text-[clamp(20px,6vw,24px)] font-semibold tracking-tight text-white mt-1 tabular-nums">{counts[t.value]}</span>
              </button>
            ))}
          </div>

          {!data.has_calendar && tab === 'calendar' && (
            <p className="mb-4 text-[13px] text-muted">There is no ESNZ calendar loaded for {data.season}, so only likely duplicates are checked.</p>
          )}

          <section className={CARD}>
            {rows.length === 0 ? <p className={EMPTY}>Nothing here for {data.season || 'this season'}.</p> : (
              <div className={TABLEWRAP}>
                <table className={TABLE}>
                  <thead>
                    <tr>
                      <th className={TH}>Dates</th><th className={TH}>Event</th><th className={TH}>Status</th>
                      <th className={`${TH} text-right`}>Results</th><th className={TH}>Results from</th><th className={TH}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => <EventRow key={e.id} e={e} onMerge={() => setMerging(e)} onPull={() => setPulling(e)} onFix={() => setFixing(e)} />)}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {(tab === 'all' || tab === 'calendar') && data.missing.length > 0 && (
            <section className={CARD}>
              <h2 className={H2}>On the ESNZ calendar, not in EQIndex</h2>
              <p className="text-muted text-[13px] mb-3">No event matches these shows by ESNZ id, dates and name. Create them under Events if they should be listed.</p>
              <ul className="divide-y divide-rowline">
                {data.missing.map((s) => (
                  <li key={s.esnz_id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-[13px]">
                    <span className="w-40 shrink-0 text-muted tabular-nums">{fmtRange(s.date_start, s.date_end)}</span>
                    <span className="min-w-0 flex-1 text-white [overflow-wrap:anywhere]">{s.name}</span>
                    <span className="text-faint">{s.venue}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(tab === 'all' || tab === 'review') && data.new_event_drafts.length > 0 && (
            <section className={CARD}>
              <h2 className={H2}>Drafts for shows not in EQIndex yet</h2>
              <p className="text-muted text-[13px] mb-3">Publishing these creates the event.</p>
              <ul className="divide-y divide-rowline">
                {data.new_event_drafts.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-[13px]">
                    <span className="w-40 shrink-0 text-muted tabular-nums">{d.event_date ? fmtDay(d.event_date) : 'Date in rows'}</span>
                    <span className="min-w-0 flex-1 text-white [overflow-wrap:anywhere]">{d.event_name || 'Events named in the rows'}</span>
                    <span className="text-faint">{sourceLabel(d.source)}</span>
                    <Link href={`/admin/results/review/${d.id}`} className={LINK}>Review</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {merging && <MergeDialog from={merging} events={data?.events || []} call={call} onClose={() => setMerging(null)} onDone={done} />}
      {fixing && <FixDialog event={fixing} call={call} onClose={() => setFixing(null)} onDone={done} />}
      {pulling && <PullBackDialog event={pulling} call={call} onClose={() => setPulling(null)} onDone={done} />}
    </>
  );
}

function EventRow({ e, onMerge, onPull, onFix }) {
  const notes = calendarNotes(e);
  const src = resultsSource(e);
  const draft = e.open_drafts[0];
  return (
    <tr className="align-top">
      <td className={`${TD} whitespace-nowrap text-muted tabular-nums`}>{fmtRange(e.date_start, e.date_end)}</td>
      <td className={`${TD} min-w-[240px]`}>
        <Link href={`/admin/events/${e.id}/results`} className="font-semibold text-white no-underline hover:underline underline-offset-2 [overflow-wrap:anywhere]">{e.name}</Link>
        {notes.map((n) => <p key={n} className="mt-0.5 text-[12px] text-ember [overflow-wrap:anywhere]">{n}</p>)}
        {e.calendar_ok && <p className="mt-0.5 text-[12px] text-faint">Calendar checked, kept as is</p>}
      </td>
      <td className={TD}><StatusPill value={e.status} className="whitespace-nowrap" /></td>
      <td className={`${TD} ${NUM}`}>{e.results ? e.results.toLocaleString() : <span className="text-faint">0</span>}</td>
      <td className={`${TD} whitespace-nowrap`}>
        {src.label ? <>{src.label}{src.note && <span className="block text-[12px] text-faint">{src.note}</span>}</> : <span className="text-faint">—</span>}
      </td>
      <td className={`${TD} whitespace-nowrap text-right`}>
        <span className="inline-flex gap-2">
          {draft && <Link href={`/admin/results/review/${draft.id}`} className="inline-flex items-center rounded-md border border-sky/40 px-2.5 py-1 text-[13px] font-semibold text-sky no-underline hover:bg-sky/10 transition-colors">Review{e.open_drafts.length > 1 ? ` (${e.open_drafts.length})` : ''}</Link>}
          {canFix(e) && <RowBtn tone="muted" onClick={onFix}>Fix…</RowBtn>}
          {e.results > 0 && <RowBtn tone="muted" onClick={onPull} title="Take these results off the site and back into review">Pull back</RowBtn>}
          <RowBtn tone="muted" onClick={onMerge}>Merge…</RowBtn>
        </span>
      </td>
    </tr>
  );
}

// Runs the server preview (dry run) whenever the inputs change.
function usePreview(call, path, body, ready) {
  const [state, setState] = useState({ loading: false, data: null, error: '' });
  const key = JSON.stringify(body);
  useEffect(() => {
    if (!ready) { setState({ loading: false, data: null, error: '' }); return undefined; }
    let live = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    call(path, { method: 'POST', body: JSON.stringify({ ...body, dry_run: true }) })
      .then((d) => { if (live) setState({ loading: false, data: d, error: '' }); })
      .catch((e) => { if (live) setState({ loading: false, data: null, error: e.message }); });
    return () => { live = false; };
  }, [path, key, ready]);
  return state;
}

function DialogActions({ busy, disabled, label, onCancel, onConfirm }) {
  return [
    <button key="c" type="button" onClick={onCancel} disabled={busy} className={BTN_OUTLINE}>Cancel</button>,
    <button key="ok" type="button" onClick={onConfirm} disabled={busy || disabled} className={BTN_PRIMARY}>{busy ? 'Working…' : label}</button>,
  ];
}

function PullBackDialog({ event, call, onClose, onDone }) {
  const path = `/admin/events/${event.id}/unpublish`;
  const preview = usePreview(call, path, {}, true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const p = preview.data;
  async function confirm() {
    setBusy(true); setError('');
    try {
      const d = await call(path, { method: 'POST', body: JSON.stringify({ dry_run: false }) });
      onDone(`${event.name}: ${plural(d.results_removed, 'result', 'results')} taken off the site and back in Results review.`);
    } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <Modal title="Pull results back into review?" sub={event.name} onClose={onClose}
      footer={DialogActions({ busy, disabled: !p, label: 'Pull back', onCancel: onClose, onConfirm: confirm })}>
      {preview.loading && <p className="text-[13px] text-muted">Checking…</p>}
      <FormNotice tone="error">{preview.error || error}</FormNotice>
      {p && (
        <div className="space-y-2 text-[13px] text-body">
          <p>{plural(p.results_removed, 'result comes', 'results come')} off the public site. Rankings and series points update straight away.</p>
          <p>{p.drafts.map((d) => plural(d.classes, 'class', 'classes')).join(' + ')} go back to Results review, still approved, so you can fix them and publish again.</p>
          {p.results_kept > 0 && <p className="text-ember">{plural(p.results_kept, 'older result has', 'older results have')} no import record and stay live. Change those under Edit results.</p>}
        </div>
      )}
    </Modal>
  );
}

function MergeDialog({ from, events, call, onClose, onDone }) {
  const options = events.filter((e) => e.id !== from.id)
    .map((e) => ({ value: e.id, label: `${e.name} · ${fmtRange(e.date_start, e.date_end)}` }));
  const [into, setInto] = useState(from.duplicate_of?.id || '');
  const [take, setTake] = useState(() => mergeDefaults(from));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const body = { from_id: from.id, into_id: into, take };
  const preview = usePreview(call, '/admin/events/merge', body, !!into);
  const p = preview.data;
  const toggle = (part) => setTake((t) => (t.includes(part) ? t.filter((x) => x !== part) : [...t, part]));
  const moved = p ? Object.entries(p.moved).map(([t, n]) => `${n} ${t.replace(/_/g, ' ')}`) : [];
  async function confirm() {
    setBusy(true); setError('');
    try {
      const d = await call('/admin/events/merge', { method: 'POST', body: JSON.stringify({ ...body, dry_run: false }) });
      onDone(`Merged "${from.name}" into "${d.after.name}".`);
    } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <Modal wide title="Merge a duplicate event" sub={`"${from.name}" goes away. Its classes, results, drafts, photos and orders move to the event you pick.`} onClose={onClose}
      footer={DialogActions({ busy, disabled: !p, label: 'Merge events', onCancel: onClose, onConfirm: confirm })}>
      <div className="flex flex-col gap-5">
        <Field label="Keep this event">
          <Dropdown value={into} options={options} onSelect={(o) => setInto(o.value)} placeholder="Pick the event that stays" searchable block ariaLabel="Event that stays" />
        </Field>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-[13px] font-medium text-body">Take from &ldquo;{from.name}&rdquo;</legend>
          {MERGE_PARTS.map(([k, label, hint]) => <CheckField key={k} label={label} hint={hint} checked={take.includes(k)} onChange={() => toggle(k)} />)}
          <p className="text-[12px] text-faint">Anything left unticked stays as the kept event has it. Empty details on the kept event are filled in.</p>
        </fieldset>
        {preview.loading && <p className="text-[13px] text-muted">Checking…</p>}
        <FormNotice tone="error">{preview.error || error}</FormNotice>
        {p && (
          <div className="rounded-lg border border-line bg-card2 px-4 py-3 text-[13px] text-body space-y-1">
            <p><span className="text-muted">After the merge:</span> <span className="text-white font-semibold">{p.after.name}</span> · {fmtRange(p.after.date_start, p.after.date_end)} · {p.after.venue}</p>
            <p><span className="text-muted">Moves:</span> {moved.length ? moved.join(', ') : 'nothing, the other event is empty'}</p>
            {p.same_name_classes.length > 0 && (
              <p className="text-ember">Both events have {plural(p.same_name_classes.length, 'class', 'classes')} with the same name ({p.same_name_classes.slice(0, 3).join(', ')}{p.same_name_classes.length > 3 ? '…' : ''}). They show twice until you tidy them under Edit results.</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

// Fix… one event against the calendar: take the calendar's name or dates,
// keep it as it is, or mark a show whose results never get published.
function FixDialog({ event: e, call, onClose, onDone }) {
  const c = e.calendar;
  const [choice, setChoice] = useState({
    use_name: false, use_dates: false, calendar_ok: !!e.calendar_ok, no_results_expected: !!e.no_results_expected,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const body = fixBody(e, choice);
  const flip = (k) => setChoice((x) => ({ ...x, [k]: !x[k] }));
  async function save() {
    setBusy(true); setError('');
    try {
      const d = await call(`/admin/events/${e.id}/season-fix`, { method: 'POST', body: JSON.stringify(body) });
      onDone(`Saved "${d.name}".`);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Fix this event" sub={`${e.name} · ${fmtRange(e.date_start, e.date_end)}`} onClose={onClose}
      footer={DialogActions({ busy, disabled: !body, label: 'Save', onCancel: onClose, onConfirm: save })}>
      <div className="flex flex-col gap-4">
        {c && e.issues.includes('name') && (
          <CheckField label="Use the calendar name" hint={c.name} checked={choice.use_name} onChange={() => flip('use_name')} />
        )}
        {c && e.issues.includes('dates') && (
          <CheckField label="Use the calendar dates" hint={fmtRange(c.date_start, c.date_end)} checked={choice.use_dates} onChange={() => flip('use_dates')} />
        )}
        {(e.issues.length > 0 || e.duplicate_of || e.calendar_ok) && (
          <CheckField label="Keep as is" hint="You checked the calendar differences. The Season page stops flagging this event."
            checked={choice.calendar_ok} onChange={() => flip('calendar_ok')} />
        )}
        <CheckField label="No results expected" hint="For shows whose results are never published. They stop counting as Awaiting results."
          checked={choice.no_results_expected} onChange={() => flip('no_results_expected')} />
        {e.duplicate_of && !e.calendar_ok && <p className="text-[12px] text-faint">A duplicate is fixed with Merge…, not here.</p>}
        <FormNotice tone="error">{error}</FormNotice>
      </div>
    </Modal>
  );
}
