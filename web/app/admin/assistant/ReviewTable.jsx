'use client';
// Review table for the Import Assistant: every mapped record, grouped by
// class, with inline fixes. Edits go through onEdit/onDelete, which replace
// the analysis records — the page then drops the stale dry-run preview.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { TABLE, TH, TD, NUM, badge, BADGE } from '../../../lib/admin-tokens';
import EditCell from '../../../components/EditCell';
import Dropdown from '../../../components/Dropdown';
import { FIELD } from '../../../components/AdminForm';
import AdminIcon from '../../../components/AdminIcon';
import { useConfirm } from '../../../components/useConfirm';
import { fmtDay, nzDay } from '../../../lib/dates';
import { reviewGroups, failureSummary, ISSUE_LABELS, INFO_LABELS, DUPLICATE_ERROR } from '../../../lib/importReview';

const ISSUE_BADGE = {
  ungrounded: BADGE.red, failed: BADGE.red, no_series: BADGE.red, placing: BADGE.gray,
  similar_horse: BADGE.gold, similar_rider: BADGE.gold,
};
const FAILURE_CHIP = 'rounded-full border px-2.5 py-1 text-[12px] cursor-pointer bg-transparent transition-[background-color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold [overflow-wrap:anywhere] text-left';
const DUPLICATE_HINT = 'Every failure is a duplicate: that horse and rider already have a round in the same class — either earlier in this file (often a second round or day listed under the same class name) or from an earlier import of this event. Duplicates are never saved twice.';
// "similar_horse" → which record field a "Use X" click replaces.
const SIMILAR_FIELD = { similar_horse: ['horse', 'horse_name'], similar_rider: ['rider', 'rider_name'] };
const USE_BTN = 'text-left [overflow-wrap:anywhere] rounded-md border border-line bg-card2 px-2 py-0.5 text-[12px] font-medium text-body bg-transparent cursor-pointer hover:bg-goldbg active:scale-[0.97] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
const PLACE_INPUT_WIDTH = 'w-14';
// Class name in a group header: wide enough to read, shrinks on phones.
const CLASS_NAME_BOX = 'flex-1 min-w-[160px] max-w-[420px]';
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// Same statuses the import and Admin → Add result accept.
export const STATUSES = ['finished', 'eliminated', 'retired', 'withdrawn', 'disqualified'];
// Imports keep the source's short codes (Equipe and EvoEvents give R, E,
// W, DQ, RET, EL...). Shown as the word, so a retired row never reads as finished.
const STATUS_CODES = { E: 'eliminated', EL: 'eliminated', ELIM: 'eliminated', R: 'retired', RET: 'retired',
  W: 'withdrawn', WD: 'withdrawn', NS: 'withdrawn', DNS: 'withdrawn', DQ: 'disqualified', DSQ: 'disqualified' };
export const statusWord = (s) => {
  const t = String(s || '').trim();
  if (!t) return 'finished';
  const w = STATUS_CODES[t.toUpperCase()] || t.toLowerCase();
  return STATUSES.includes(w) ? w : 'finished';
};
const NUM_INPUT_WIDTH = 'w-16';
const SELECT = 'rounded border border-line bg-ink px-1.5 py-1 text-[13px] text-body focus:border-gold/60 focus:outline-none disabled:opacity-60';

// Series of one class, picked once in its header (the import stores it on
// the class, not on each result). Rows that disagree show as "mixed".
function ClassSeries({ group, seriesKeys, disabled, onChange }) {
  const keys = [...new Set(group.rows.map((row) => row.record.series_key || ''))];
  const value = keys.length === 1 ? keys[0] : '__mixed';
  const known = new Set(seriesKeys);
  const options = [{ value: '', label: 'No series' },
    ...keys.filter((k) => k && !known.has(k)).map((k) => ({ value: k, label: k })),
    ...seriesKeys.map((k) => ({ value: k, label: k }))];
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-muted"
      title="The ranking series this class counts toward. Leave it on No series if the class is not part of one.">
      Series
      <Dropdown variant="input" ariaLabel={`Series for ${group.name || 'class'}`} value={value === '__mixed' ? null : value}
        placeholder={value === '__mixed' ? 'Mixed series' : 'No series'} searchable={options.length > 8} disabled={disabled}
        buttonClassName="!h-8 min-w-[180px] max-w-[240px] !text-[13px]"
        options={options} onSelect={(o) => onChange(group.rows.map((row) => row.index), o.value)} />
    </span>
  );
}

// Raw class name worth showing: only when it says more than the cleaned name
// (not just the article number, class number or punctuation).
const RULES_TEXT = /\b(?:art(?:icle)?s?\.?\s*[\d.\s,/&()i-]+|table\s+[a-c]|ijo\*?|am?\s?[1-9])\b/gi;
const squashName = (s) => String(s || '').toLowerCase().replace(/^\s*\d{1,4}\s+/, '').replace(RULES_TEXT, ' ').replace(/[^a-z0-9]+/g, '');
export const rawWorthShowing = (raw, name) => !!raw && raw !== name && squashName(raw) !== squashName(name);

// Second round of a class, if any row has one: Phase II of a two-phase
// class (round2_*) or a jump-off (jumpoff_*). Labels for its columns.
const SECOND = {
  round2: { label: 'Phase II', first: 'Phase I', totalHint: 'Phase I penalties (faults + time faults) plus Phase II penalties. Equipe ranks two-phase classes on this, then Phase II time.' },
  jumpoff: { label: 'Jump-off', first: 'Round 1', totalHint: 'Round 1 penalties (faults + time faults). The jump-off decides places among the clears.' },
};
const hasNum = (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v));
const n0 = (v) => (Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? Number(v) : 0);
// Penalties the class is ranked on: phase I + phase II for two-phase,
// round 1 only when the second round is a jump-off.
export function totalPenalties(r, kind) {
  const first = n0(r.faults) + n0(r.time_faults);
  return kind === 'round2' ? first + n0(r.round2_faults) : first;
}
const has = (v) => v !== undefined && v !== null && v !== '';
function secondPhase(group) {
  const rows = group.rows.map((row) => row.record);
  if (rows.some((r) => has(r.round2_faults) || has(r.round2_time))) return 'round2';
  if (rows.some((r) => has(r.jumpoff_faults) || has(r.jumpoff_time))) return 'jumpoff';
  return null;
}

// Phase I/II by default: a two-round class (Equipe "Round 1 / Round 2",
// marked round_kind by the import) stores its second round in round2_* too.
const ROUND_TWO = { label: 'Round 2', first: 'Round 1', totalHint: 'Round 1 penalties plus Round 2 penalties. Riders who did not go through to Round 2 have no Round 2 score.' };
function secondLabels(group) {
  const kind = secondPhase(group);
  if (kind !== 'round2') return SECOND[kind];
  const rows = group.rows.map((row) => row.record);
  // Only when the import says so: older drafts carry no format at all.
  const twoRound = rows.some((r) => r.round_kind === 'two_round' || /^Round 2: /.test(r.notes || ''))
    && !rows.some((r) => r.format === 'Two-phase' || /^Phase II: /.test(r.notes || ''));
  return twoRound ? ROUND_TWO : SECOND.round2;
}

// Adds a row to one class: rider and horse are required, the rest is edited in the table.
function AddRow({ columns, group, disabled, onAdd }) {
  const submit = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const rider = String(f.get('rider') || '').trim();
    const horse = String(f.get('horse') || '').trim();
    if (!rider || !horse) return;
    onAdd(group, { rider_name: rider, horse_name: horse, placing: String(f.get('placing') || '').trim() });
    e.currentTarget.reset();
  };
  const input = 'rounded border border-line bg-ink px-2 py-1 text-[13px] text-body placeholder:text-faint focus:border-gold/60 focus:outline-none';
  return (
    <tr>
      <td colSpan={columns} className={`${TD} bg-card2/40`}>
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2" aria-label={`Add a row to ${group.name || 'class'}`}>
          <input name="placing" aria-label="Placing" placeholder="Place" inputMode="numeric" className={`${input} w-16`} disabled={disabled} />
          <input name="rider" aria-label="Rider" placeholder="Rider" required className={`${input} min-w-[140px] flex-1`} disabled={disabled} />
          <input name="horse" aria-label="Horse" placeholder="Horse" required className={`${input} min-w-[140px] flex-1`} disabled={disabled} />
          <button type="submit" disabled={disabled} className={USE_BTN}>＋ Add row</button>
        </form>
      </td>
    </tr>
  );
}

// groupActions (optional): (group) => node, shown at the end of each class
// header (Results review puts its Approve toggle there).
// collapsed (optional Set of class keys): these start closed, and a class
// that joins the set closes (Results review closes a class once approved).
// groupTone (optional): (group) => extra classes for its header row.
// startCollapsed: every class starts closed (unless a filter is on), so a
//   long results file reads as a list of classes. Adds Expand/Collapse all.
// live: the rows are published results (Edit live results), so the delete
//   wording says it leaves the site.
// pageScroll: grow with the page instead of scrolling inside a fixed-height box.
export default function ReviewTable({ records, preview, seriesKeys, disabled, onEdit, onReplace, onRenameClass, onClassSeries, onDelete, seriesAck = false, namesAck = false, groupActions = null, defaultOnlyIssues = null, onAddRow = null, collapsed = null, groupTone = null, pageScroll = false, startCollapsed = false, groupStatus = null, live = false }) {
  const [confirm, confirmDialog] = useConfirm();
  const removeRow = async (index, who) => {
    const body = live
      ? `${who} leaves the event page, rankings and history at once. The full row stays in the Audit log.`
      : `${who} is taken out of this results file. Add it again with Add row if needed.`;
    if (await confirm({ title: live ? 'Delete this live result?' : 'Remove this result?', body, confirmLabel: live ? 'Delete result' : 'Remove result' })) onDelete(index);
  };
  const groups = useMemo(() => reviewGroups(records, preview, { seriesAck, namesAck }), [records, preview, seriesAck, namesAck]);
  const issueRows = groups.reduce((n, g) => n + g.issueCount, 0);
  // Class filters (Results review): name search, decision state, series only.
  const [q, setQ] = useState('');
  const [stateF, setStateF] = useState('all');
  const [seriesOnly, setSeriesOnly] = useState(false);
  const showFilters = startCollapsed && groups.length > 5;
  const groupShown = (g) => {
    if (q.trim() && !`${g.name} ${g.raw || ''}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (stateF !== 'all' && groupStatus && groupStatus(g) !== stateF) return false;
    if (seriesOnly && !g.rows.some((row) => row.record.series_key)) return false;
    return true;
  };
  // Day headings when a file spans more than one day.
  const days = new Set(groups.map((g) => g.date || ''));
  const byDay = startCollapsed && days.size > 1;
  // null = automatic: filter on whenever something needs a look.
  // Results review passes false: a reviewer reads every class.
  const [onlyIssues, setOnlyIssues] = useState(defaultOnlyIssues);
  const filtered = (onlyIssues ?? issueRows > 0) && issueRows > 0;
  const failures = useMemo(() => failureSummary(preview?.dry_run ? preview : null), [preview]);
  const failedTotal = groups.reduce((n, g) => n + g.failedCount, 0);
  const allDuplicates = failures.length === 1 && failures[0].message === DUPLICATE_ERROR;
  // Clicking a failure reason narrows the table to those rows.
  const [errorFilter, setErrorFilter] = useState(null);
  const errorRows = failures.find((f) => f.message === errorFilter)?.indexes || null;
  // Default open: with a filter on, only groups holding what it shows
  // (failed rows first); a click on a group header overrides per group.
  const [toggled, setToggled] = useState(() => new Map());
  // A new Validate result starts from the defaults again (failed / issue
  // groups open), whatever was collapsed by hand before.
  const scroller = useRef(null);
  useEffect(() => {
    if (preview?.stale) return; // an edit, not a new Validate: keep the view
    setToggled(new Map());
    setErrorFilter(null);
    if (scroller.current) scroller.current.scrollLeft = 0; // Place column in view
  }, [preview]);
  // A class that was just added to `collapsed` closes, even if opened by hand.
  const lastCollapsed = useRef(collapsed);
  useEffect(() => {
    const before = lastCollapsed.current;
    lastCollapsed.current = collapsed;
    if (!collapsed || !before) return;
    const added = [...collapsed].filter((k) => !before.has(k));
    if (added.length) setToggled((prev) => { const m = new Map(prev); added.forEach((k) => m.delete(k)); return m; });
  }, [collapsed]);
  const defaultOpen = (g) => {
    if (errorRows) return true;
    if (collapsed?.has(g.key)) return false;
    if (!filtered) return !startCollapsed;
    return failedTotal ? g.failedCount > 0 : g.issueCount > 0;
  };
  const isOpen = (g) => (toggled.has(g.key) ? toggled.get(g.key) : defaultOpen(g));
  const toggle = (g) => setToggled((prev) => new Map(prev).set(g.key, !isOpen(g)));
  const setAll = (open) => setToggled(new Map(groups.map((g) => [g.key, open])));
  const openCount = groups.filter((g) => isOpen(g)).length;
  const pickError = (message) => { setErrorFilter((cur) => (cur === message ? null : message)); setToggled(new Map()); };
  const hasPoints = !!preview?.dry_run;
  // Rows sharing a name: one "Use" click fixes all of them.
  const sameName = (field, value) => records.filter((x) => x[field] === value).length;
  // Two-phase classes and jump-offs get more columns (faults, time, total).
  const anySecond = groups.some((g) => secondPhase(g));
  const columns = (hasPoints ? 8 : 7) + (anySecond ? 3 : 0);

  return (
    <div className="mt-2">
      {confirmDialog}
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className="font-semibold">{plural(records.length, 'result', 'results')} in {plural(groups.length, 'class', 'classes')}</span>
        {issueRows > 0 ? (
          <label className="flex items-center gap-2 text-gold cursor-pointer">
            <input type="checkbox" className="h-4 w-4 accent-gold" checked={filtered}
              onChange={(e) => setOnlyIssues(e.target.checked)} />
            {issueRows === 1 ? 'Show only the result that needs a look' : `Show only the ${issueRows.toLocaleString()} results that need a look`}
          </label>
        ) : <span className="text-muted">Nothing flagged</span>}
        {startCollapsed && groups.length > 1 && (
          <span className="ml-auto inline-flex gap-1">
            <button type="button" onClick={() => setAll(true)} disabled={openCount === groups.length}
              className="rounded-md px-2 py-1 text-[12px] text-muted hover:text-white hover:bg-white/[0.06] bg-transparent border-0 cursor-pointer disabled:opacity-50 disabled:cursor-default">Expand all</button>
            <button type="button" onClick={() => setAll(false)} disabled={openCount === 0}
              className="rounded-md px-2 py-1 text-[12px] text-muted hover:text-white hover:bg-white/[0.06] bg-transparent border-0 cursor-pointer disabled:opacity-50 disabled:cursor-default">Collapse all</button>
          </span>
        )}
      </div>
      {showFilters && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input className={`${FIELD} w-full sm:w-64`} type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search classes…" aria-label="Search classes" />
          {groupStatus && (
            <div role="group" aria-label="Show classes" className="inline-flex h-9 items-center gap-1 rounded-md border border-line bg-ink p-1 text-[13px]">
              {[['all', 'All'], ['waiting', 'Waiting'], ['approved', 'Approved']].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={stateF === k} onClick={() => setStateF(k)}
                  className={`h-7 rounded px-3 border-0 cursor-pointer transition-colors ${stateF === k ? 'bg-white/10 text-white' : 'bg-transparent text-muted hover:text-white'}`}>{l}</button>
              ))}
            </div>
          )}
          <label className="inline-flex h-9 items-center gap-2 rounded-md px-2 text-[13px] text-muted cursor-pointer hover:text-white">
            <input type="checkbox" className="h-4 w-4" checked={seriesOnly} onChange={(e) => setSeriesOnly(e.target.checked)} />
            Series classes only
          </label>
        </div>
      )}
      {failures.length > 0 && (
        <div className="mb-2 rounded-md border border-blood/40 bg-ink p-2.5 text-[13px]">
          <p className="font-semibold text-blood">{failedTotal} row(s) failed validation — they will not be saved</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by failure reason">
            {failures.map((f) => {
              const on = errorFilter === f.message;
              return (
                <button key={f.message} type="button" aria-pressed={on} onClick={() => pickError(f.message)}
                  className={`${FAILURE_CHIP} ${on ? 'border-blood bg-redbg text-blood' : 'border-line text-body hover:border-blood/60'}`}>
                  <b className="tabular-nums">{f.count}</b> × {f.message}
                </button>
              );
            })}
          </div>
          {allDuplicates && <p className="mt-1.5 text-muted">{DUPLICATE_HINT}</p>}
          {errorRows && <p className="mt-1.5 text-faint">Showing only “{errorFilter}” rows — click it again to show everything.</p>}
        </div>
      )}
      <div ref={scroller} className={`relative ${pageScroll ? 'overflow-x-auto' : 'max-h-[480px] overflow-auto'} rounded-md border border-line`}>
        <table className={TABLE}>
          {(byDay ? [...groups].sort((x, y) => String(x.date || '').localeCompare(String(y.date || ''))) : groups).map((g, gi, list) => {
            const rows = errorRows ? g.rows.filter((row) => errorRows.has(row.index))
              : filtered ? g.rows.filter((row) => row.issues.length) : g.rows;
            if (!rows.length || !groupShown(g)) return null;
            const open = isOpen(g);
            const shownBefore = list.slice(0, gi).filter((x) => groupShown(x));
            const newDay = byDay && (!shownBefore.length || (shownBefore[shownBefore.length - 1].date || '') !== (g.date || ''));
            const dayCount = byDay ? list.filter((x) => (x.date || '') === (g.date || '') && groupShown(x)).length : 0;
            return (
              <Fragment key={g.key}>
              {newDay && (
                <tbody>
                  <tr>
                    <th colSpan={columns} scope="colgroup" className={`bg-ink px-3 pb-2 text-left text-[12px] font-medium text-muted ${gi === 0 ? 'pt-3' : 'pt-6'}`}>
                      {g.date ? new Date(`${String(g.date).slice(0, 10)}T12:00:00`).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'short' }) : 'No date'}
                      <span className="ml-2 normal-case tracking-normal text-faint">· {plural(dayCount, 'class', 'classes')}</span>
                    </th>
                  </tr>
                </tbody>
              )}
              <tbody>
                <tr>
                  <th colSpan={columns} scope="colgroup" className={`border-b border-line border-l-2 bg-card px-2 py-2.5 text-left text-[13px] font-normal text-body ${groupTone?.(g) || 'border-l-transparent'}`}>
                    {/* On phones the table scrolls sideways: keep the class header pinned in view. */}
                    <div className="sticky left-2 flex max-w-[calc(100vw-6rem)] items-start gap-2 sm:static sm:max-w-none">
                      <button type="button" aria-expanded={open} onClick={() => toggle(g)}
                        aria-label={`${open ? 'Collapse' : 'Expand'} ${g.name || 'class'}`}
                        className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded bg-transparent border-0 cursor-pointer text-muted hover:text-white hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold">
                        <svg viewBox="0 0 16 16" aria-hidden="true" className={`h-4 w-4 transition-transform duration-150 ease-out ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <div className={`group/name relative ${CLASS_NAME_BOX}`}>
                            <EditCell value={g.name} label={`Class name, ${g.raw || g.name || 'class'}`} keepIfEmpty disabled={disabled} showTitle={false}
                              className="!border-line/0 pr-8 !text-[14px] font-semibold text-white hover:!border-line focus:!border-muted"
                              onSave={(v) => onRenameClass(g.rows.map((row) => row.index), v)} />
                            <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint opacity-60 group-hover/name:opacity-100 group-focus-within/name:opacity-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 2.5l2.5 2.5L6 12.5 3 13l.5-3z" /></svg>
                          </div>
                          <ClassSeries group={g} seriesKeys={seriesKeys} disabled={disabled} onChange={onClassSeries} />
                          {groupActions && <span className="sm:ml-auto">{groupActions(g)}</span>}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-1.5 text-[12px] text-muted">
                          {!byDay && g.date && <span className="whitespace-nowrap">{nzDay(g.date) ? fmtDay(g.date) : g.date} ·</span>}
                          <span className="whitespace-nowrap">{plural(g.rows.length, 'result', 'results')}</span>
                          {!!g.issueCount && <span className={`${badge(BADGE.goldfill)} ml-1 whitespace-nowrap`}>{g.issueCount} to check</span>}
                          {!!g.failedCount && <span className="text-blood whitespace-nowrap">· {g.failedCount} failed</span>}
                          {g.url && (
                            <a href={g.url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-gold hover:underline">· Open on the results site ↗</a>
                          )}
                          {rawWorthShowing(g.raw, g.name) && (
                            <span className="text-faint [overflow-wrap:anywhere]" title="The class name exactly as the results file wrote it. The name above is what the site shows.">· In the file: {g.raw}</span>
                          )}
                        </p>
                      </div>
                    </div>
                  </th>
                </tr>
                {open && (
                  <tr className="bg-card2/40">
                    <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>Place</th><th scope="col" className={`${TH} !pt-2 !pb-2`}>Rider</th><th scope="col" className={`${TH} !pt-2 !pb-2`}>Horse</th>
                    <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>{secondPhase(g) ? `${secondLabels(g).first} penalties` : 'Penalties'}</th>
                    <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>{secondPhase(g) ? `${secondLabels(g).first} time` : 'Time'}</th>
                    {anySecond && (secondPhase(g) ? (
                      <>
                        <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>{secondLabels(g).label} penalties</th>
                        <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>{secondLabels(g).label} time</th>
                        <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`} title={secondLabels(g).totalHint}>Total</th>
                      </>
                    ) : <th scope="col" colSpan={3} className={`${TH} !pt-2 !pb-2`}><span className="sr-only">No second round</span></th>)}
                    <th scope="col" className={`${TH} !pt-2 !pb-2`}>Status</th>
                    {hasPoints && <th scope="col" className={`${TH} ${NUM} !pt-2 !pb-2`}>Pts</th>}
                    <th scope="col" className={`${TH} !pt-2 !pb-2`}><span className="sr-only">Remove</span></th>
                  </tr>
                )}
                {open && rows.map(({ index, record: r, result, issues, info }) => {
                  const n = index + 1;
                  const errors = result && !result.ok ? (result.errors || []) : [];
                  const hasNotes = issues.length > 0 || info.length > 0 || errors.length > 0;
                  const cell = hasNotes ? `${TD} border-b-0 pb-1` : TD;
                  return (
                    <Fragment key={index}>
                    <tr className="align-top">
                      <td className={`${cell} ${NUM}`}>
                        <EditCell value={r.placing} label={`Placing, row ${n}`} className={`${PLACE_INPUT_WIDTH} text-right tabular-nums`}
                          onSave={(v) => onEdit(index, 'placing', v)} />
                      </td>
                      <td className={`${cell} w-[27%] min-w-[120px]`}>
                        <EditCell value={r.rider_name} label={`Rider, row ${n}`} required onSave={(v) => onEdit(index, 'rider_name', v)}
                          className={r.ungrounded?.includes('rider') ? 'text-blood' : ''} />
                      </td>
                      <td className={`${cell} w-[27%] min-w-[120px]`}>
                        <EditCell value={r.horse_name} label={`Horse, row ${n}`} required onSave={(v) => onEdit(index, 'horse_name', v)}
                          className={r.ungrounded?.includes('horse') ? 'text-blood' : ''} />
                      </td>
                      <td className={`${cell} ${NUM}`}>
                        {/* Like Equipe: penalties (faults + time faults) with the parts below as a note.
                            Editing the penalties changes the fence faults, time faults stay. */}
                        {/* No faults in the source stays empty: showing 0 would read as a clear round. */}
                        <EditCell value={hasNum(r.faults) || hasNum(r.time_faults) ? n0(r.faults) + n0(r.time_faults) : ''} label={`Phase I penalties, row ${n}`} className={`${NUM_INPUT_WIDTH} text-right tabular-nums`}
                          onSave={(v) => onEdit(index, 'faults', v === '' ? '' : String(Math.max(0, Number(v) - n0(r.time_faults))))} />
                        {(hasNum(r.faults) || hasNum(r.time_faults))
                          ? <span className="block pr-1.5 text-[11px] leading-none text-faint tabular-nums">({n0(r.faults)} + {n0(r.time_faults)})</span>
                          : <span className="block pr-1.5 text-[11px] leading-none text-faint">not given</span>}
                      </td>
                      <td className={`${cell} ${NUM}`}>
                        <EditCell value={r.time} label={`Time in seconds, row ${n}`} className={`${NUM_INPUT_WIDTH} text-right tabular-nums`}
                          onSave={(v) => onEdit(index, 'time', v)} />
                      </td>
                      {anySecond && (secondPhase(g) ? (
                        <>
                          <td className={`${cell} ${NUM}`}>
                            <EditCell value={r[`${secondPhase(g)}_faults`]} label={`${secondLabels(g).label} faults, row ${n}`} className={`${NUM_INPUT_WIDTH} text-right tabular-nums`}
                              onSave={(v) => onEdit(index, `${secondPhase(g)}_faults`, v)} />
                          </td>
                          <td className={`${cell} ${NUM}`}>
                            <EditCell value={r[`${secondPhase(g)}_time`]} label={`${secondLabels(g).label} time in seconds, row ${n}`} className={`${NUM_INPUT_WIDTH} text-right tabular-nums`}
                              onSave={(v) => onEdit(index, `${secondPhase(g)}_time`, v)} />
                          </td>
                          <td className={`${cell} ${NUM}`}><span className="inline-block border border-transparent px-1.5 py-1 text-[13px] font-semibold text-white tabular-nums">{totalPenalties(r, secondPhase(g))}</span></td>
                        </>
                      ) : <td colSpan={3} className={cell} />)}
                      <td className={cell}>
                        <select aria-label={`Status, row ${n}`} value={statusWord(r.status)} disabled={disabled}
                          onChange={(e) => onEdit(index, 'status', e.target.value === 'finished' ? '' : e.target.value)} className={SELECT}>
                          {STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                        </select>
                      </td>
                      {hasPoints && <td className={`${cell} ${NUM}`}><b className={result?.ok ? 'text-gold' : 'text-faint'}>{result?.ok ? result.preview.points : '–'}</b></td>}
                      <td className={cell}>
                        <button type="button" disabled={disabled} onClick={() => removeRow(index, [r.rider_name || r.rider, r.horse_name || r.horse].filter(Boolean).join(' on ') || `Row ${n}`)} aria-label={`Remove row ${n}`} title={live ? 'Delete this live result' : 'Remove this result from the draft'}
                          className="inline-flex items-center rounded p-1 text-faint bg-transparent border-0 cursor-pointer hover:text-blood focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed"><AdminIcon name="trash" /></button>
                      </td>
                    </tr>
                    {hasNotes && (
                      <tr>
                        <td colSpan={columns} className={`${TD} pt-0`}>
                          <div className="flex flex-wrap items-center gap-1 sm:pl-16">
                            {issues.map((i) => {
                              const sim = SIMILAR_FIELD[i] && result?.preview?.[i];
                              if (!sim) return <span key={i} className={`${badge(ISSUE_BADGE[i])} whitespace-nowrap`}>{ISSUE_LABELS[i]}</span>;
                              const [what, field] = SIMILAR_FIELD[i];
                              return (
                                <span key={i} className="inline-flex flex-wrap items-center gap-1">
                                  <span className={`${badge(ISSUE_BADGE[i])} [overflow-wrap:anywhere]`}>{what} looks like “{sim.name}” ({Math.round(sim.score * 100)}%)</span>
                                  <button type="button" className={USE_BTN} disabled={disabled}
                                    aria-label={`Use existing ${what} ${sim.name} for row ${n}`}
                                    onClick={() => onReplace(field, r[field], sim.name)}>Use {sim.name}{sameName(field, r[field]) > 1 ? ` (${sameName(field, r[field])} rows)` : ''}</button>
                                </span>
                              );
                            })}
                            {info.map((i) => <span key={i} className={`${badge(BADGE.gray)} whitespace-nowrap`}>{INFO_LABELS[i]}</span>)}
                            {errors.length > 0 && <span className="text-[12px] text-blood [overflow-wrap:anywhere]">{errors.join('; ')}</span>}
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
                {open && onAddRow && !errorRows && <AddRow columns={columns} group={g} disabled={disabled} onAdd={onAddRow} />}
              </tbody>
              </Fragment>
            );
          })}
        </table>
      </div>
      {filtered && !errorRows && <p className="mt-1 text-[12px] text-faint">Showing only the results that need a look. Untick to see all {records.length}.</p>}
    </div>
  );
}
