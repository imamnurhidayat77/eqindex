'use client';
// Run event (ESNZ spec 6.2) and Results (spec 10.1). Run: each day and ring
// with entry counts, start-list readiness, who scores, the rider on course
// and the class state; one click opens the scoring console. Results: where
// every class stands (provisional, waiting for sign-off, official, published
// to EQIndex) and CSV exports of start lists and results.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { FORMAT_OPTIONS, delayText, faultsText, timeText } from '../../lib/live.mjs';
import { csvName, programme, toCsv } from '../../lib/organizer.mjs';
import { Note, PRIMARY_LINK, downloadCsv } from './bits';

const CLASS_STATE = {
  scheduled: ['Scheduled', 'text-muted'],
  live: ['Live · provisional', 'text-blood'],
  official: ['Official', 'text-moss'],
};
const LINKISH = 'text-[13px] text-body hover:text-white cursor-pointer disabled:opacity-50';

// Fetch one class with its rows (start order, times, scores, places).
function useClassExport() {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function run(key, id, build) {
    setBusy(key); setErr('');
    try { build(await call(`${live.api}/classes/${id}`)); }
    catch (e) { setErr(e.message); }
    setBusy('');
  }
  return { busy, err, run };
}

function startListCsv(show, d) {
  const rows = [...d.rows].sort((a, b) => a.start_order - b.start_order);
  downloadCsv(csvName(show.name, 'start list', d.class.name), toCsv([
    ['start_order', 'Order'], ['est_time', 'Estimated time'], ['rider_name', 'Rider'], ['horse_name', 'Horse'],
    [(r) => (r.state === 'scratched' ? 'Scratched' : ''), 'Note'],
  ], rows));
}

function resultsCsv(show, d) {
  const two = d.class.format !== 'none';
  downloadCsv(csvName(show.name, 'results', d.class.name), toCsv([
    [(r) => (r.hc ? 'HC' : r.place ?? ''), 'Place'], ['rider_name', 'Rider'], ['horse_name', 'Horse'],
    [(r) => faultsText(r.r1), 'Faults'], [(r) => timeText(r.r1), 'Time'],
    ...(two ? [[(r) => faultsText(r.r2), 'Faults 2'], [(r) => timeText(r.r2), 'Time 2']] : []),
    [(r) => (d.class.status === 'official' ? 'Official' : 'Provisional'), 'Status'],
  ], d.rows));
}

const PLAN_REFRESH_MS = 30000;

// The day's projected times per class and the rider clashes (GET /plan).
function usePlan(showId) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [plan, setPlan] = useState(null);
  const load = useCallback(() => call(`${live.api}/shows/${showId}/plan`).then(setPlan).catch(() => {}), [showId]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, PLAN_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);
  return { plan, reload: load };
}

function Clashes({ list, gap }) {
  if (!list?.length) return null;
  const where = (s) => `${s.time} ${s.class_name}${s.ring ? ` (${s.ring})` : ''}`;
  return (
    <section className="mb-6 border border-ember/40 bg-emberbg p-5" aria-labelledby="clash-h">
      <p id="clash-h" className="text-[15px] font-semibold text-white">{list.length} {list.length === 1 ? 'rider has' : 'riders have'} starts less than {gap} min apart</p>
      <p className="mt-1 text-[13px] text-muted">Move one of the starts in its start list, or shift a class. Estimated times, so they change when a ring runs late.</p>
      <ul className="mt-3 divide-y divide-line/60">
        {list.map((x) => (
          <li key={`${x.first.entry_id}-${x.second.entry_id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-[13px]">
            <span className="min-w-0 text-body">
              <b className="font-semibold text-white">{x.rider_name}</b> · {fmtDay(x.date)} · {where(x.first)} and {where(x.second)}
              <span className="text-ember"> · {x.gap_minutes ? `${x.gap_minutes} min apart` : 'same time'}</span>
            </span>
            <span className="flex gap-3 whitespace-nowrap">
              <Link className="text-body underline hover:text-white" href={`/organizer/live/${x.first.class_id}?tab=start`}>{x.first.class_name}</Link>
              <Link className="text-body underline hover:text-white" href={`/organizer/live/${x.second.class_id}?tab=start`}>{x.second.class_name}</Link>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RunTab({ view, reload }) {
  const ex = useClassExport();
  const call = useAdminApi();
  const live = useLiveConsole();
  const { plan, reload: reloadPlan } = usePlan(view.show.id);
  const [fitting, setFitting] = useState('');
  async function fit(c, delay) {
    setFitting(c.id);
    try { await call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ delay_minutes: delay }) }); await Promise.all([reload?.(), reloadPlan()]); }
    catch { /* the row keeps showing the advice */ }
    setFitting('');
  }
  const scorers = view.team.filter((t) => t.role === 'scorer').map((t) => t.name);
  const who = [...scorers, view.show.combined_roles ? 'Organiser' : null].filter(Boolean).join(', ') || 'Nobody yet';
  const groups = programme(view.classes);
  return (
    <>
      <p className="mb-6 max-w-2xl text-[14px] leading-relaxed text-muted">
        Paid entries are already on the start lists. Open a class to draw the order, call riders and score them: the public
        {' '}<a className="text-body" href="/live" target="_blank" rel="noopener noreferrer">live page</a> updates as you go. Scoring: {who}.
      </p>
      {view.can.score && groups.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border border-line bg-card p-5">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-white">Ring mode</p>
            <p className="mt-1 text-[13px] text-muted">For the phone at the ring: the rider on course, big score buttons, and running late or early for the whole ring.</p>
          </div>
          <Link href={`/organizer/shows/${view.show.id}/ring`} className={PRIMARY_LINK}>Open Ring mode</Link>
        </div>
      )}
      <p className="-mt-3 mb-6 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        <Link className="text-body underline hover:text-white" href={`/organizer/shows/${view.show.id}/print?doc=start`}>Print start lists</Link>
        <Link className="text-body underline hover:text-white" href={`/organizer/shows/${view.show.id}/print?doc=sheets`}>Print score sheets</Link>
      </p>
      <Note err={ex.err} />
      <Clashes list={plan?.clashes} gap={plan?.gap_minutes} />
      {!groups.length && <div className={CARD}><p className="py-6 text-center text-muted">No classes yet. Add them under Build.</p></div>}
      {groups.map((d) => (
        <div key={d.day} className={CARD}>
          <p className="eyebrow">{fmtDay(d.day)}</p>
          {d.rings.map((r) => (
            <div key={r.ring} className="mt-4">
              <p className="mb-2 text-[13px] font-semibold text-white">{r.ring}</p>
              <ul className="divide-y divide-line border-y border-line">
                {r.classes.map((c) => {
                  const [label, tone] = CLASS_STATE[c.status] || CLASS_STATE.scheduled;
                  const ready = c.starters > 0;
                  return (
                    <li key={c.id} className="grid gap-2 py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                      <span className="tabular-nums text-muted">{c.starts_at || '—'}</span>
                      <div className="min-w-0">
                        <p className="text-white [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</p>
                        <p className="text-[12px] text-muted">
                          <span className={tone}>{label}</span>
                          {' · '}{ready ? `${c.starters} ${c.starters === 1 ? 'rider' : 'riders'}` : 'No riders yet'}{c.scratched ? `, ${c.scratched} scratched` : ''}
                          {' · '}{FORMAT_OPTIONS.find((f) => f.value === c.format)?.label}
                          {c.status === 'live' && ` · ${c.scored} of ${c.starters} scored · ${delayText(c.delay_minutes)}`}
                          {c.status === 'live' && plan?.plan[c.id] && ` · ends ~${plan.plan[c.id].projected_end}`}
                        </p>
                        {c.status === 'scheduled' && plan?.plan[c.id]?.late_by > 0 && (
                          <p className="mt-1 text-[12px] text-ember">
                            Expected ~{plan.plan[c.id].projected_start}, {plan.plan[c.id].late_by} min late (the class before it runs over).{' '}
                            {view.can.score && (
                              <button type="button" className="text-white underline cursor-pointer disabled:opacity-50" disabled={fitting === c.id}
                                onClick={() => fit(c, plan.plan[c.id].suggested_delay)}>{fitting === c.id ? 'Moving…' : 'Move riders\' times'}</button>
                            )}
                          </p>
                        )}
                      </div>
                      <span className="flex items-center gap-4 whitespace-nowrap">
                        <button className={LINKISH} disabled={!ready || !!ex.busy} onClick={() => ex.run(`s${c.id}`, c.id, (d2) => startListCsv(view.show, d2))}>
                          {ex.busy === `s${c.id}` ? 'Preparing…' : 'Start list CSV'}
                        </button>
                        <Link href={`/organizer/live/${c.id}${c.status === 'scheduled' ? '?tab=start' : ''}`}
                          className={`border px-3 py-1.5 text-[13px] no-underline ${c.status === 'live' ? 'border-blood/60 text-white' : 'border-line text-body hover:text-white'}`}>
                          {c.status === 'live' ? 'Open scoring' : c.status === 'official' ? 'View' : 'Prepare'}
                        </Link>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

const REVIEW = {
  open: ['Waiting for EQIndex to publish', 'text-ember'],
  published: ['In EQIndex results', 'text-moss'],
  discarded: ['Reopened, sign off again', 'text-muted'],
};

export function ResultsTab({ view }) {
  const ex = useClassExport();
  const run = view.classes.filter((c) => c.starters > 0 || c.status !== 'scheduled');
  const official = run.filter((c) => c.status === 'official').length;
  return (
    <>
      <p className="mb-6 max-w-2xl text-[14px] leading-relaxed text-muted">
        Scores go live as provisional the moment they are saved. A verifier checks each class and signs it off: it becomes
        official and locks. Changing an official class needs a reason and is kept in the history. EQIndex then checks it once more and adds it to the rider and horse records.
      </p>
      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="eyebrow">{official} of {run.length} classes official</p>
          <Link className="text-[13px] text-body underline hover:text-white" href={`/organizer/shows/${view.show.id}/print?doc=results`}>Print results</Link>
        </div>
        <Note err={ex.err} />
        {!run.length && <p className="py-6 text-center text-muted">No class has riders yet.</p>}
        <ul className="mt-3 divide-y divide-line">
          {run.map((c) => {
            const [label, tone] = c.status === 'official'
              ? REVIEW[c.review_status] || (c.published_at ? REVIEW.published : ['Official', 'text-moss'])
              : c.status === 'live' ? (c.scored >= c.starters ? ['Waiting for sign-off', 'text-ember'] : ['Provisional, scoring', 'text-blood']) : ['Not started', 'text-muted'];
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-white [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</p>
                  <p className="text-[12px] text-muted">{fmtDay(c.class_date)} · <span className={tone}>{label}</span> · {c.scored} of {c.starters} scored</p>
                </div>
                <span className="flex items-center gap-4 whitespace-nowrap">
                  <button className={LINKISH} disabled={!c.scored || !!ex.busy} onClick={() => ex.run(`r${c.id}`, c.id, (d) => resultsCsv(view.show, d))}>
                    {ex.busy === `r${c.id}` ? 'Preparing…' : 'Results CSV'}
                  </button>
                  <a className="text-[13px] text-muted no-underline hover:text-white" href={`/live/${c.id}`} target="_blank" rel="noopener noreferrer">Public ↗</a>
                  {view.can.verify && c.status === 'live' && <Link className="border border-line px-3 py-1.5 text-[13px] text-body no-underline hover:text-white" href={`/organizer/live/${c.id}?tab=signoff`}>Sign off</Link>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
