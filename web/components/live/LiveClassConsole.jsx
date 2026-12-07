'use client';
// Live scoring console for one class (pilot). Three tabs:
//   Score       ring-side, tablet first: pick the rider, enter faults/time/
//               status, save. A second save for the same round is a
//               correction and needs a reason (the old score is kept).
//   Start list  riders in start order, estimated times, delay control.
//   Sign off    what still blocks sign-off, then lock the class and save it
//               into the normal results (POST /admin/import, undo works).
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD, H1, H2, LINK } from '../../lib/admin-tokens';
import { AREA, FIELD, FormField } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import { ConfirmDialog } from '../Modal';
import { useConfirm } from '../useConfirm';
import { PlacingsTable, Score, StatusBadge } from '../LiveBits';
import { fmtDay } from '../../lib/dates';
import { runImportChunks } from '../../lib/importRun';
import { FORMAT_OPTIONS, SECOND_ROUND, STATUS_LABEL, delayShort, delayText, shiftTime, money, move, moveAmong, moveTo, parseStartList, toCents } from '../../lib/live.mjs';
import Switch from '../Switch';
import { enqueue, isOffline } from '../../lib/score-queue.mjs';
import { QueueBar, queuedEntries, useScoreQueue } from './ScoreQueue';
import { chooseTimer, connectTimer, timerSupported, useTimer } from './TimerLink';
import { TIMERS } from '../../lib/timers.mjs';
import { hrefFor } from '../../lib/products';

const TABS = [['score', 'Score'], ['start', 'Start list & times'], ['signoff', 'Sign off']];
// Other devices (a second scorer, the verifier) see changes this often.
const REFRESH_MS = 8000;
const QUICK_FAULTS = [0, 4, 8, 12];
const DELAY_STEP = 5;
const STATUSES = ['finished', 'eliminated', 'retired', 'withdrawn'];
const TAB_BTN = 'h-10 rounded-md px-4 text-[14px] font-medium cursor-pointer transition-colors duration-150 ease-out';
const BIG_BTN = 'h-12 min-w-12 rounded-lg border px-4 text-[16px] font-semibold tabular-nums cursor-pointer transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';
const pick = (on) => (on ? 'border-gold bg-goldbg text-gold' : 'border-line bg-card2 text-body hover:border-faint/60');
// A scorer does not see Sign off, a verifier-only does not see Score (spec 10.1).
const allowedTab = (k, can) => !can || (k === 'score' ? can.score || can.manage : k === 'signoff' ? can.verify : true);
const newKey = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export default function LiveClassConsole() {
  const { id } = useParams();
  const search = useSearchParams();
  const call = useAdminApi();
  const live = useLiveConsole();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const wanted = TABS.some(([k]) => k === search.get('tab')) ? search.get('tab') : 'score';
  const tab = !data || allowedTab(wanted, data.can) ? wanted : 'start';
  // Tabs switch on the client only: a router.replace would re-run the console
  // layout on the server (two API calls) before the tab changes.
  const setTab = (k) => window.history.replaceState(null, '', `${live.href}/${id}${k === 'score' ? '' : `?tab=${k}`}`);

  const load = useCallback(async () => {
    try { setData(await call(`${live.api}/classes/${id}`)); setErr(''); }
    catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (!data) {
    return err ? <p role="alert" className="text-[13px] text-blood">{err}</p> : <p className="text-[13px] text-muted">Loading…</p>;
  }
  const c = data.class;
  return (
    <>
      <Link href={live.showHref ? live.showHref(data.event.id, 'run') : live.href} className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">
        ← {live.showHref ? data.event.name : 'Live scoring'}
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={`${H1} [overflow-wrap:anywhere]`}>{c.name}</h1>
          <p className="text-[13px] text-muted">
            {data.event.name} · {fmtDay(c.class_date)}{c.ring ? ` · ${c.ring}` : ''}{c.starts_at ? ` · starts ${c.starts_at}` : ''}
            {c.status !== 'official' && c.starts_at ? ` · ${delayText(c.delay_minutes)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge status={c.status} published={live.organizer || !!data.setup.published_at} />
          {live.organizer && data.can?.score && <Link className={`${LINK} text-[13px]`} href={`/organizer/shows/${data.event.id}/ring`}>Ring mode</Link>}
          {live.showHref && <Link className={`${LINK} text-[13px]`} href={`/organizer/live/${c.id}/speaker`}>Speaker</Link>}
          <a className={`${LINK} text-[13px]`} href={`/live/${c.id}/board`} target="_blank" rel="noopener noreferrer" title="Full screen scoreboard for a TV or LED wall by the ring">Scoreboard ↗</a>
          <a className={`${LINK} text-[13px]`} href={`/live/${c.id}`} target="_blank" rel="noopener noreferrer">Public page ↗</a>
        </div>
      </div>
      <div role="tablist" aria-label="Console sections" className="mb-5 inline-flex gap-1 rounded-lg border border-line bg-card p-1">
        {TABS.filter(([k]) => allowedTab(k, data.can)).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`${TAB_BTN} ${tab === k ? 'bg-card2 text-white' : 'text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {err && <p role="alert" className="mb-3 text-[13px] text-blood">Could not refresh: {err}</p>}
      {tab === 'score' && <ScoreTab data={data} reload={load} />}
      {tab === 'start' && !data.can?.manage && data.can?.score && c.status !== 'official' && (
        <p role="note" className="mb-4 max-w-3xl rounded-md border border-line bg-card px-4 py-3 text-[13px] text-muted">
          You can shift the times with Delay and move or scratch riders who have not gone yet. Class setup, adding and removing riders are done by the show organiser.
        </p>
      )}
      {tab === 'start' && <StartTab data={data} reload={load} />}
      {tab === 'signoff' && <SignOffTab data={data} reload={load} />}
    </>
  );
}

// ---------------- Score ----------------

function ScoreTab({ data, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const c = data.class;
  const locked = c.status === 'official';
  const second = SECOND_ROUND[c.format];
  const order = useMemo(() => [...data.rows].sort((a, b) => a.start_order - b.start_order), [data.rows]);
  const [selected, setSelected] = useState(null);
  const [courseNow, setCourseNow] = useState(null); // on course before the server confirms
  const [removed, setRemoved] = useState(null); // the last removed score, for Undo
  const [undoing, setUndoing] = useState(false);
  // Open on the rider on course, else the next to go, else one waiting for a jump-off,
  // else the first in the order, so scored riders can always be corrected.
  const selId = selected || data.setup.current_entry_id || order.find((r) => r.state === 'to_go')?.entry_id
    || order.find((r) => r.second_round_due)?.entry_id || order[0]?.entry_id || null;
  const row = order.find((r) => r.entry_id === selId) || null;
  const queue = useScoreQueue(reload);
  const queued = queuedEntries(queue.items, c.id);

  async function choose(r) {
    setSelected(r.entry_id);
    setRemoved(null);
    if (locked || r.state === 'scratched') return;
    // Tell the public page who is on course (no audit entry, see API).
    // The console marks the rider at once and saves behind.
    setCourseNow(r.entry_id);
    await call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ current_entry_id: r.entry_id }) }).catch(() => {});
    await reload();
    setCourseNow(null);
  }

  // Put a removed score back (a new score row, so the history stays complete).
  async function undoRemove() {
    setUndoing(true);
    const p = removed.prev;
    try {
      await call(`${live.api}/classes/${c.id}/scores`, { method: 'POST', body: JSON.stringify({
        entry_id: removed.entry_id, round: removed.round, status: p.status, faults: p.status === 'finished' ? p.faults : null,
        time_faults: p.time_faults || 0, time_seconds: p.time_seconds ?? null, client_key: newKey() }) });
      setRemoved(null);
      await reload();
    } catch (x) { setRemoved({ ...removed, error: x.message }); }
    setUndoing(false);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        <QueueBar queue={queue} classId={c.id} />
        {removed && (
          <p role="status" className={`${CARD} flex flex-wrap items-center justify-between gap-3 text-[14px]`}>
            <span>Removed {removed.rider}'s {removed.label}.{removed.error && <span className="ml-1 text-blood">{removed.error}</span>}</span>
            <span className="flex gap-2">
              <button type="button" className={BTN} disabled={undoing} onClick={undoRemove}>{undoing ? 'Putting it back…' : 'Undo'}</button>
              <button type="button" className="text-[13px] text-muted underline hover:text-white cursor-pointer" onClick={() => setRemoved(null)}>Dismiss</button>
            </span>
          </p>
        )}
        {locked
          ? <p className={`${CARD} text-[14px] text-muted`}>This class is signed off. Reopen it on the Sign off tab to correct a score.</p>
          : row
            ? <ScorePad key={`${row.entry_id}:${JSON.stringify([row.r1, row.r2])}`} cls={c} row={row} second={second}
                onSaved={(next, info) => { if (info?.removed) { setRemoved(info.removed); reload(); return; } setRemoved(null); setSelected(info?.queued && !next ? nextToGo(order, row, new Set([...queued, row.entry_id])) : next); if (!info?.queued) reload(); }} />
            : <p className={`${CARD} text-[14px] text-muted`}>Add riders on the Start list tab first.</p>}
        <section className={CARD}>
          <h2 className={`${H2} mb-3`}>Provisional placings</h2>
          <PlacingsTable rows={data.rows} format={c.format} secondLabel={second} compact />
        </section>
      </div>
      <section className={`${CARD} lg:sticky lg:top-4 lg:self-start`} aria-label="Start order">
        <h2 className={`${H2} mb-3`}>Start order</h2>
        <ol className="-mx-2 max-h-[70vh] overflow-y-auto">
          {order.map((r) => {
            const on = r.entry_id === selId;
            const isCurrent = r.entry_id === (courseNow || data.setup.current_entry_id);
            return (
              <li key={r.entry_id}>
                <button onClick={() => choose(r)} aria-current={isCurrent ? 'true' : undefined}
                  className={`flex w-full min-h-12 items-center gap-3 rounded-md px-2 py-2 text-left cursor-pointer transition-colors duration-150 ease-out ${on ? 'bg-card2' : 'hover:bg-white/[0.03]'} ${r.state === 'scratched' ? 'opacity-50' : ''}`}>
                  <span className="w-7 shrink-0 text-right text-[13px] tabular-nums text-faint">{r.start_order}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] font-semibold [overflow-wrap:anywhere] ${r.state === 'scratched' ? 'line-through' : ''}`}>{r.rider_name}{r.hc && <span className="ml-1.5 text-[11px] font-medium text-muted">HC</span>}</span>
                    <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{r.horse_name}</span>
                  </span>
                  <span className="shrink-0 text-right text-[12px]">
                    {queued.has(r.entry_id) && <span className="block text-ember">Waiting to send</span>}
                    {isCurrent && c.status !== 'official' && <span className="block font-semibold text-gold">On course</span>}
                    {r.state === 'to_go' && !isCurrent && <span className="block tabular-nums text-faint">{r.est_time || ''}</span>}
                    {r.state === 'scratched' && <span className="block text-faint">Scratched</span>}
                    {(r.state === 'placed' || r.state === 'not_placed') && <Score s={r.r1} />}
                    {r.r2 && <span className="block"><Score s={r.r2} dim /></span>}
                    {r.second_round_due && <span className="block text-ember">{second} due</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

// Entry pad for one rider. Remounts per rider (key), so nothing carries over.
// Also used by the organiser's Ring mode.
export function ScorePad({ cls, row, second, onSaved }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const canSecond = !!second && row.state === 'placed' && row.r1?.status === 'finished' && (Number(row.r1.faults || 0) + Number(row.r1.time_faults || 0)) === 0;
  const [round, setRound] = useState(canSecond && (row.second_round_due || row.r2) ? 'r2' : 'r1');
  const existing = round === 'r1' ? row.r1 : row.r2;
  const [faults, setFaults] = useState(existing?.status === 'finished' ? String(existing.faults ?? '') : '');
  const [timeFaults, setTimeFaults] = useState(existing?.time_faults ? String(existing.time_faults) : '');
  const [time, setTime] = useState(existing?.time_seconds != null ? String(existing.time_seconds) : '');
  const [status, setStatus] = useState(existing?.status || 'finished');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const keyRef = useRef(newKey());
  const timeRef = useRef(null);
  const amending = !!existing;
  const canRemove = amending && !(round === 'r1' && row.r2);

  function switchRound(r) {
    const s = r === 'r1' ? row.r1 : row.r2;
    setRound(r); setErr(''); setReason('');
    setFaults(s?.status === 'finished' ? String(s.faults ?? '') : '');
    setTimeFaults(s?.time_faults ? String(s.time_faults) : '');
    setTime(s?.time_seconds != null ? String(s.time_seconds) : '');
    setStatus(s?.status || 'finished');
    keyRef.current = newKey();
  }

  async function save(e) {
    e.preventDefault();
    setErr('');
    if (status === 'finished' && faults === '') { setErr('Enter the faults (0 for a clear round)'); return; }
    if (amending && reason.trim().length < 3) { setErr('This is a correction: give a short reason'); return; }
    setBusy(true);
    const path = `${live.api}/classes/${cls.id}/scores`;
    const body = {
      entry_id: row.entry_id, round, status, faults: status === 'finished' ? faults : null,
      time_faults: timeFaults || 0, time_seconds: time || null, reason: amending ? reason : null, client_key: keyRef.current,
    };
    // After a new first-round score the API moves "on course" on; follow it.
    // Staying on this rider (correction, second round): the pad stays mounted, so reset it.
    const stay = amending || round === 'r2';
    const done = (info) => {
      if (stay) { setBusy(false); setReason(''); keyRef.current = newKey(); }
      onSaved(stay ? row.entry_id : null, info);
    };
    try {
      await call(path, { method: 'POST', body: JSON.stringify(body) });
      done();
    } catch (x) {
      if (isOffline(x)) {
        // No connection at the ring: keep it on this device, send it later.
        enqueue({ key: keyRef.current, path, body, class_id: cls.id, entry_id: row.entry_id, rider_name: row.rider_name, round, at: Date.now() });
        done({ queued: true });
        return;
      }
      setErr(x.message);
      setBusy(false);
    }
  }

  // Remove the score: a new 'voided' row, so the history keeps it. The parent offers Undo.
  async function removeScore() {
    setErr(''); setBusy(true);
    try {
      await call(`${live.api}/classes/${cls.id}/scores`, { method: 'POST', body: JSON.stringify({
        entry_id: row.entry_id, round, status: 'voided', reason: 'Score removed', client_key: newKey() }) });
      onSaved(row.entry_id, { removed: { entry_id: row.entry_id, rider: row.rider_name, round, label: round === 'r2' ? second : 'score', prev: existing } });
    } catch (x) {
      setErr(isOffline(x) ? 'No connection. Reconnect to remove a score.' : x.message);
      setBusy(false);
    }
  }

  const finished = status === 'finished';
  return (
    <form onSubmit={save} className={`${CARD} space-y-5`} aria-label={`Score ${row.rider_name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] uppercase tracking-wide text-faint">No. {row.start_order}{row.est_time ? ` · est. ${row.est_time}` : ''}</p>
          <p className="font-display text-[24px] font-semibold leading-tight [overflow-wrap:anywhere]">{row.rider_name}</p>
          <p className="text-[16px] text-muted [overflow-wrap:anywhere]">{row.horse_name}</p>
        </div>
        {second && (
          <div role="radiogroup" aria-label="Round" className="inline-flex gap-1 rounded-lg border border-line p-1">
            <button type="button" role="radio" aria-checked={round === 'r1'} className={`${TAB_BTN} ${round === 'r1' ? 'bg-card2 text-white' : 'text-muted'}`} onClick={() => switchRound('r1')}>
              {cls.format === 'two_phase' ? 'Phase I' : 'Round 1'}
            </button>
            <button type="button" role="radio" aria-checked={round === 'r2'} disabled={!canSecond}
              className={`${TAB_BTN} ${round === 'r2' ? 'bg-card2 text-white' : 'text-muted'} disabled:opacity-40 disabled:cursor-not-allowed`} onClick={() => switchRound('r2')}>
              {second}
            </button>
          </div>
        )}
      </div>
      {row.state === 'scratched' && <p className="text-[14px] text-ember">Scratched. Put this rider back on the Start list tab to score them.</p>}
      {amending && <p className="rounded-md border border-ember/40 bg-emberbg px-3 py-2 text-[13px] text-body">Already scored: <Score s={existing} />. Change the numbers and save, or remove it. The old score stays in the history.</p>}

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Result</legend>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} className={`${BIG_BTN} ${pick(status === s)}`} onClick={() => setStatus(s)}>{STATUS_LABEL[s]}</button>
          ))}
        </div>
      </fieldset>

      {finished && (
        <>
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">Jumping faults</legend>
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_FAULTS.map((f) => (
                <button key={f} type="button" aria-pressed={faults === String(f)} className={`${BIG_BTN} ${pick(faults === String(f))}`}
                  onClick={() => { setFaults(String(f)); timeRef.current?.focus(); }}>{f}</button>
              ))}
              <label className="flex items-center gap-2 text-[13px] text-muted">
                Other
                <input className={`${FIELD} h-12 w-24 text-[16px] tabular-nums`} inputMode="decimal" value={faults} onChange={(e) => setFaults(e.target.value)} aria-label="Jumping faults" />
              </label>
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Time (seconds)">
              <input ref={timeRef} className={`${FIELD} h-12 text-[18px] tabular-nums`} inputMode="decimal" value={time} onChange={(e) => setTime(e.target.value)} placeholder="72.45" />
              <TimerLine onTime={(t) => setTime(String(t))} empty={!time} />
            </FormField>
            <FormField label="Time faults" optional>
              <input className={`${FIELD} h-12 text-[18px] tabular-nums`} inputMode="decimal" value={timeFaults} onChange={(e) => setTimeFaults(e.target.value)} placeholder="0" />
            </FormField>
          </div>
        </>
      )}

      {amending && (
        <FormField label="Reason for the correction" required>
          <input className={`${FIELD} h-12 text-[15px]`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. time keeper read 72.45, not 74.25" />
        </FormField>
      )}
      {err && <p role="alert" className="text-[14px] text-blood">{err}</p>}
      <button className={`${BTN_PRIMARY} h-14 w-full text-[16px]`} disabled={busy || row.state === 'scratched'}>
        {busy ? 'Saving…' : amending ? 'Save correction' : `Save ${round === 'r2' ? second : 'score'}`}
      </button>
      {canRemove && (
        <button type="button" className={`${BTN} h-11 w-full text-blood`} disabled={busy} onClick={removeScore}>{busy ? 'Please wait…' : 'Remove this score'}</button>
      )}
    </form>
  );
}

// The timer's last time under the Time field. A time that arrives while
// the pad is open fills an empty field by itself.
function TimerLine({ onTime, empty }) {
  const timer = useTimer();
  const [opened] = useState(() => Date.now());
  const fresh = timer.last && timer.last.at > opened;
  useEffect(() => { if (fresh && empty) onTime(timer.last.secs); }, [timer.last?.at]);
  if (!timerSupported()) return null;
  if (!timer.port) {
    return (
      <span className="mt-1.5 flex flex-wrap gap-x-2 text-[12px] text-faint">
        <select aria-label="Timer type" value={timer.kind} onChange={(e) => chooseTimer(e.target.value)}
          className="max-w-[16rem] border border-line bg-card2 px-1.5 py-0.5 text-[16px] text-body sm:text-[12px]">
          {Object.entries(TIMERS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
        </select>
        <button type="button" className="underline hover:text-white cursor-pointer" onClick={connectTimer}>Connect timer (beta)</button>
        {timer.error && <span className="text-blood">{timer.error}</span>}
      </span>
    );
  }
  return (
    <span className="mt-1.5 flex items-center gap-2 text-[12px] text-muted">
      <span className="inline-block size-1.5 rounded-full bg-moss" aria-hidden="true" />
      Timer {timer.last ? <b className="tabular-nums text-white">{timer.last.secs.toFixed(2)}s</b> : 'connected, waiting'}
      {timer.last && <button type="button" className="underline hover:text-white cursor-pointer" onClick={() => onTime(timer.last.secs)}>Use</button>}
    </span>
  );
}

// Next rider to score after `row`, skipping ones already waiting to send.
export const nextToGo = (order, row, queued) => order.slice(order.findIndex((r) => r.entry_id === row?.entry_id) + 1)
  .find((r) => r.state === 'to_go' && !queued.has(r.entry_id))?.entry_id || null;

// ---------------- Start list & times ----------------

function StartTab({ data, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [confirm, confirmDialog] = useConfirm();
  const c = data.class;
  // The organiser edits the whole start list. A scorer can only move or scratch riders who
  // have not gone yet (the server checks it too); names, adding and removing stay with the organiser.
  const official = c.status === 'official';
  const locked = official || !data.can?.manage;
  const orderOnly = !official && !data.can?.manage && !!data.can?.score;
  const scored = useMemo(() => new Set(data.rows.filter((r) => r.r1 || r.r2).map((r) => r.entry_id)), [data.rows]);
  // Riders a scorer cannot move: they have a score or are on course.
  const gone = (r) => orderOnly && !!r && (scored.has(r.id) || r.id === data.setup.current_entry_id);
  const movable = (r) => !locked || (orderOnly && !gone(r));
  const fromServer = () => [...data.rows].sort((a, b) => a.start_order - b.start_order)
    .map((r) => ({ id: r.entry_id, rider_name: r.rider_name, horse_name: r.horse_name, scratched: r.state === 'scratched', est_time: r.est_time }));
  const [list, setList] = useState(fromServer);
  const [dirty, setDirty] = useState(false);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  // Follow the server while nothing is being edited here.
  useEffect(() => { if (!dirty) setList(fromServer()); }, [data.rows]);
  const clashes = useRiderClashes(data.event.id, c.id, `${data.last_update}|${c.delay_minutes}`);
  // Drag to reorder with the grip (pointer). Keyboard users keep the arrows.
  // https://microinteractions.dev/markdown/drag-reorder.md (simplified: the
  // list reorders live as the row crosses its neighbours, no gap animation).
  const listRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  // Pointer events can outrun renders: read the latest list and row from refs.
  const drag = useRef({ index: null, list });
  drag.current.list = list;
  function startDrag(e, index) {
    if (!movable(drag.current.list[index]) || e.button !== 0) return;
    e.preventDefault();
    drag.current.index = index; setDragging(index);
  }
  // Listen on window: React moves the row in the DOM as it reorders, which
  // would drop a pointer capture on the grip.
  useEffect(() => {
    if (dragging === null) return undefined;
    window.addEventListener('pointermove', dragMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointermove', dragMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, [dragging === null]);
  function dragMove(e) {
    const from = drag.current.index;
    if (from === null || !listRef.current) return;
    const rows = [...listRef.current.children];
    const to = rows.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; });
    if (to === -1 || to === from) return;
    const next = orderOnly ? moveAmong(drag.current.list, from, to, gone) : moveTo(drag.current.list, from, to);
    if (next === drag.current.list) return;
    drag.current = { index: to, list: next };
    edit(next); setDragging(to);
  }
  const endDrag = () => { drag.current.index = null; setDragging(null); };
  // A scorer's moves save by themselves a moment after the last tap (no Save button to forget).
  useEffect(() => {
    if (!orderOnly || !dirty || dragging !== null) return undefined;
    const t = setTimeout(saveList, 600);
    return () => clearTimeout(t);
  }, [orderOnly, dirty, list, dragging]);
  const edit = (next) => { setList(next); setDirty(true); setMsg(''); };
  const update = (i, patch) => edit(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function addPasted() {
    const { rows, errors } = parseStartList(paste);
    if (errors.length) { setErr(errors.join('. ')); return; }
    setErr('');
    edit([...list, ...rows.map((r) => ({ id: null, ...r, scratched: false }))]);
    setPaste('');
  }

  async function draw() {
    setBusy('draw'); setErr(''); setMsg('');
    try {
      await call(`${live.api}/classes/${c.id}/draw`, { method: 'POST' });
      setMsg('Start order drawn.'); await reload();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }

  async function saveList() {
    setBusy(true); setErr('');
    try {
      if (orderOnly) {
        await call(`${live.api}/classes/${c.id}/order`, { method: 'PUT', body: JSON.stringify({ order: list.map(({ id, scratched }) => ({ id, scratched })) }) });
      } else {
        await call(`${live.api}/classes/${c.id}/entries`, {
          method: 'PUT', body: JSON.stringify({ entries: list.map(({ id, rider_name, horse_name, scratched }) => ({ id, rider_name, horse_name, scratched })) }),
        });
      }
      setDirty(false); setMsg(orderOnly ? 'Order saved.' : 'Start list saved.');
      await reload();
    } catch (x) {
      setErr(x.message);
      if (orderOnly) { setList(fromServer()); setDirty(false); } // put the list back as the server has it
    }
    setBusy(false);
  }

  return (
    <div>
      <TimingCard data={data} reload={reload} locked={official} />
      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className={H2}>Start list ({list.filter((r) => !r.scratched).length} riders)</h2>
          {!dirty && !locked && !scored.size && list.length > 1 && (
            <button className={BTN} onClick={draw} disabled={busy}>{busy === 'draw' ? 'Drawing…' : 'Draw start order'}</button>
          )}
          {dirty && !locked && (
            <div className="flex gap-2">
              <button className={BTN} onClick={() => { setList(fromServer()); setDirty(false); }} disabled={busy}>Discard</button>
              <button className={BTN_PRIMARY} onClick={saveList} disabled={busy}>{busy === true ? 'Saving…' : 'Save start list'}</button>
            </div>
          )}
        </div>
        {orderOnly && dirty && !err && <p role="status" className="mb-2 text-[13px] text-muted">Saving…</p>}
        {msg && <p role="status" className="mb-2 text-[13px] text-moss">{msg}</p>}
        {err && <p role="alert" className="mb-2 text-[13px] text-blood">{err}</p>}
        {!list.length && <p className="py-6 text-center text-[13px] text-muted">No riders yet. Paste the start list below.</p>}
        <ol ref={listRef} className="divide-y divide-rowline">
          {list.map((r, i) => (
            <li key={r.id || `new-${i}`} className={`flex flex-wrap items-center gap-2 py-2 md:flex-nowrap ${r.scratched ? 'opacity-60' : ''} ${dragging === i ? 'bg-card2 shadow-[0_8px_24px_rgba(0,0,0,0.5)]' : ''}`}>
              {(!locked || orderOnly) && (
                <button type="button" aria-hidden="true" tabIndex={-1} title="Drag to move"
                  className={`flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-faint hover:text-white active:cursor-grabbing ${movable(r) ? '' : 'invisible'}`}
                  onPointerDown={(e) => startDrag(e, i)}>⠿</button>
              )}
              <span className="w-7 text-right text-[13px] tabular-nums text-faint">{i + 1}</span>
              <input className={`${FIELD} min-w-0 flex-1 basis-40`} value={r.rider_name} disabled={locked} onChange={(e) => update(i, { rider_name: e.target.value })} aria-label={`Rider ${i + 1}`} maxLength={120} />
              <input className={`${FIELD} min-w-0 flex-1 basis-40`} value={r.horse_name} disabled={locked} onChange={(e) => update(i, { horse_name: e.target.value })} aria-label={`Horse ${i + 1}`} maxLength={120} />
              <span className="w-12 shrink-0 text-[13px] tabular-nums text-muted">{dirty ? '' : (r.est_time || '')}</span>
              {!dirty && clashes[r.id] && (
                <span className="basis-full order-last pl-[60px] text-[12px] text-ember md:order-none md:basis-auto md:pl-0" title={clashes[r.id].full}>
                  {clashes[r.id].short}
                </span>
              )}
              {(!locked || orderOnly) && (
                <span className={`flex shrink-0 gap-1 ${movable(r) ? '' : 'invisible'}`}>
                  <button className={`${BTN} px-2.5`} onClick={() => edit(orderOnly ? moveAmong(list, i, i - 1, gone) : move(list, i, -1))} disabled={i === 0 || gone(list[i - 1])} aria-label={`Move ${r.rider_name} up`}>↑</button>
                  <button className={`${BTN} px-2.5`} onClick={() => edit(orderOnly ? moveAmong(list, i, i + 1, gone) : move(list, i, 1))} disabled={i === list.length - 1} aria-label={`Move ${r.rider_name} down`}>↓</button>
                  <button className={BTN} onClick={() => update(i, { scratched: !r.scratched })}>{r.scratched ? 'Unscratch' : 'Scratch'}</button>
                  {/* A scored rider can only be scratched: keep the slot so rows line up. */}
                  {!locked && <button className={`${BTN} ${scored.has(r.id) ? 'invisible' : ''}`} disabled={scored.has(r.id)} onClick={async () => { if (await confirm({ title: `Remove ${r.rider_name}?`, body: `${r.rider_name} on ${r.horse_name} leaves this start list. To keep them but skip their turn, scratch them instead.`, confirmLabel: 'Remove rider' })) edit(list.filter((_, j) => j !== i)); }} aria-label={`Remove ${r.rider_name}`}>Remove</button>}
                  {confirmDialog}
                </span>
              )}
            </li>
          ))}
        </ol>
        {!locked && (
          <div className="mt-4 border-t border-line pt-4">
            <FormField label="Add riders" hint='One per line: "Rider / Horse". A copied spreadsheet (rider, horse columns) works too.'>
              <textarea className={`${AREA} min-h-[110px]`} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Ann Lee / Bo Peep\nTom Ray / Kahu'} />
            </FormField>
            <button className={`${BTN} mt-2`} onClick={addPasted} disabled={!paste.trim()}>Add to list</button>
          </div>
        )}
      </section>
    </div>
  );
}

// Delay control. The number changes the moment you tap, the save runs behind
// (taps in a row are sent as one save) and a failed save puts it back.
const SAVE_AFTER_MS = 500;
function DelayCard({ data, reload, locked }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const c = data.class;
  const server = Number(c.delay_minutes) || 0;
  const [delay, setDelay] = useState(server);
  const [state, setState] = useState('idle'); // idle | waiting | saving | saved
  const [err, setErr] = useState('');
  const timer = useRef(null);
  const toGo = data.rows.filter((r) => r.state === 'to_go').sort((a, b) => a.start_order - b.start_order);
  const [syncEntry, setSyncEntry] = useState(data.setup.current_entry_id || toGo[0]?.entry_id || '');
  const [syncing, setSyncing] = useState(false);

  // Follow other devices while nothing of ours is on its way.
  useEffect(() => { if (state === 'idle' || state === 'saved') setDelay(server); }, [server]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function change(next) {
    setDelay(next); setErr(''); setState('waiting');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState('saving');
      try {
        await call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify({ delay_minutes: next }) });
        setState('saved'); await reload();
      } catch (x) { setDelay(server); setErr(`Not saved: ${x.message}`); setState('idle'); }
    }, SAVE_AFTER_MS);
  }
  async function syncNow() {
    setSyncing(true); setErr('');
    try {
      const d = await call(`${live.api}/classes/${c.id}/sync-delay`, { method: 'POST', body: JSON.stringify({ entry_id: syncEntry }) });
      setDelay(Number(d.delay_minutes) || 0); setState('saved'); await reload();
    } catch (x) { setErr(x.message); }
    setSyncing(false);
  }

  const noStart = !c.starts_at;
  const off = locked || noStart;
  const shift = delay - server; // est_time from the server already holds `server`
  const next = toGo[0];
  const late = delay > 0;
  const status = state === 'waiting' || state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : '';

  return (
    <section className={`${CARD} !mb-0`} aria-labelledby="delay-h">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="delay-h" className={H2}>Delay</h2>
          <p className="text-[13px] text-muted">Moves the start time of every rider still to go.</p>
        </div>
        <span role="status" aria-live="polite" className="h-5 text-[12px] text-faint">{status}</span>
      </div>

      {noStart ? (
        <p className="mt-4 rounded-md border border-line bg-card2 p-3 text-[13px] text-muted">
          Add the first rider&apos;s start time in Class setup, then you can shift it here.
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button type="button" aria-label={`${DELAY_STEP} minutes earlier`} className={`${BIG_BTN} ${pick(false)} w-20 disabled:cursor-not-allowed disabled:opacity-40`} disabled={off} onClick={() => change(delay - DELAY_STEP)}>−{DELAY_STEP}</button>
            <div className="min-w-[9rem] text-center">
              <p className={`text-[34px] font-semibold leading-none tabular-nums tracking-tight ${late ? 'text-ember' : 'text-white'}`}>{delayShort(delay)}</p>
              <p className="mt-1 text-[12px] text-muted">{delay ? delayText(delay) : 'Published times'}</p>
            </div>
            <button type="button" aria-label={`${DELAY_STEP} minutes later`} className={`${BIG_BTN} ${pick(false)} w-20 disabled:cursor-not-allowed disabled:opacity-40`} disabled={off} onClick={() => change(delay + DELAY_STEP)}>+{DELAY_STEP}</button>
            {delay !== 0 && (
              <button type="button" className={`${LINK} text-[13px]`} disabled={off} onClick={() => change(0)}>Back to published times</button>
            )}
          </div>

          <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-faint">Class starts</dt>
              <dd className="tabular-nums text-body">
                {shiftTime(c.starts_at, delay)}
                {delay !== 0 && <span className="text-faint"> (was {c.starts_at})</span>}
              </dd>
            </div>
            <div>
              <dt className="text-faint">Next to go</dt>
              <dd className="text-body">
                {next ? <>{next.rider_name}{next.est_time ? <span className="tabular-nums"> · ~{shiftTime(next.est_time, shift)}</span> : ''}</> : <span className="text-muted">No riders in the start list yet</span>}
              </dd>
            </div>
          </dl>

          {toGo.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-[13px] text-muted">Or set it from the ring: pick the rider who is starting now.</p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[14rem] flex-1">
                  <Dropdown block variant="input" value={syncEntry} ariaLabel="Rider starting now" searchable
                    options={toGo.map((r) => ({ value: r.entry_id, label: `${r.start_order}. ${r.rider_name}` }))} onSelect={(o) => setSyncEntry(o.value)} />
                </div>
                <button type="button" className={BTN} disabled={locked || syncing || !syncEntry} onClick={syncNow}>{syncing ? 'Matching…' : 'Starts now'}</button>
              </div>
            </div>
          )}
        </>
      )}
      {err && <p role="alert" className="mt-3 text-[13px] text-blood">{err}</p>}
    </section>
  );
}

// Riders in this class who also start in another class within a few minutes
// (same day, any ring). entry id -> { short, full }.
function useRiderClashes(eventId, classId, version) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [out, setOut] = useState({});
  useEffect(() => {
    let gone = false;
    call(`${live.api}/shows/${eventId}/plan`).then((d) => {
      if (gone) return;
      const m = {};
      for (const x of d.clashes) {
        for (const [me, other] of [[x.first, x.second], [x.second, x.first]]) {
          if (me.class_id !== classId) continue;
          m[me.entry_id] = {
            short: `Also ${other.time} in ${other.class_name}`,
            full: `${x.rider_name} starts ${other.class_name}${other.ring ? ` (${other.ring})` : ''} at ${other.time}, ${x.gap_minutes} min apart`,
          };
        }
      }
      setOut(m);
    }).catch(() => {}); // a missing warning must not break the start list
    return () => { gone = true; };
  }, [eventId, classId, version]);
  return out;
}

function TimingCard({ data, reload, locked }) {
  // A scorer may shift times (Delay) but not change the class set-up.
  const setupLocked = locked || !data.can?.manage;
  const call = useAdminApi();
  const live = useLiveConsole();
  const c = data.class;
  const fee0 = data.setup.entry_fee_cents;
  const [form, setForm] = useState({ starts_at: c.starts_at || '', interval_seconds: String(data.setup.interval_seconds), format: c.format, ring: c.ring || '', height_cm: c.height_cm ? String(c.height_cm) : '', entry_fee: fee0 == null ? '' : String(fee0 / 100), entries_open: data.setup.entries_open, class_no: c.class_no == null ? '' : String(c.class_no), max_entries: data.setup.max_entries == null ? '' : String(data.setup.max_entries) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function patch(body, done) {
    setBusy(true); setErr(''); setMsg('');
    try {
      await call(`${live.api}/classes/${c.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setMsg(done); await reload();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <div className="mb-6 grid items-start gap-6 lg:grid-cols-2">
      <DelayCard data={data} reload={reload} locked={locked} />
      <section className={`${CARD} !mb-0`}>
        <h2 className={`${H2} mb-3`}>Class setup</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="First rider starts" hint="NZ time">
            <input type="time" className={FIELD} value={form.starts_at} disabled={setupLocked} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </FormField>
          <FormField label="Seconds per rider">
            <input type="number" inputMode="numeric" min={15} max={1800} className={FIELD} value={form.interval_seconds} disabled={setupLocked} onChange={(e) => setForm({ ...form, interval_seconds: e.target.value })} />
          </FormField>
          <FormField label="Ring" optional>
            <input className={FIELD} value={form.ring} maxLength={60} disabled={setupLocked} onChange={(e) => setForm({ ...form, ring: e.target.value })} />
          </FormField>
          <FormField label="Height (cm)" optional>
            <input type="number" inputMode="numeric" min={50} max={200} className={FIELD} value={form.height_cm} disabled={setupLocked} onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
          </FormField>
          <FormField label="Class number" optional>
            <input type="number" inputMode="numeric" min={1} max={999} className={FIELD} value={form.class_no} disabled={setupLocked} onChange={(e) => setForm({ ...form, class_no: e.target.value })} />
          </FormField>
          <FormField label="Place limit" optional hint="Online entry closes when it is reached. Empty = no limit.">
            <input type="number" inputMode="numeric" min={1} max={500} className={FIELD} value={form.max_entries} disabled={setupLocked} onChange={(e) => setForm({ ...form, max_entries: e.target.value })} />
          </FormField>
          <FormField label="Entry fee (NZ$)" optional hint="Per horse. Empty = no online entry.">
            <input inputMode="decimal" className={FIELD} value={form.entry_fee} disabled={setupLocked} onChange={(e) => setForm({ ...form, entry_fee: e.target.value })} placeholder="45" />
          </FormField>
          <FormField label="Online entries">
            <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
              <Switch on={form.entries_open} onFlip={() => setForm({ ...form, entries_open: !form.entries_open })} label="Open for online entry" disabled={setupLocked || !form.entry_fee.trim() || c.status !== 'scheduled'} />
              {c.status !== 'scheduled' ? 'Closed: the class has started' : form.entries_open && form.entry_fee.trim() ? `Open at ${money(toCents(form.entry_fee))}` : 'Closed'}
            </span>
          </FormField>
          <FormField label="Format" wide>
            <Dropdown block variant="input" value={form.format} options={FORMAT_OPTIONS} ariaLabel="Format" disabled={setupLocked} onSelect={(o) => setForm({ ...form, format: o.value })} />
          </FormField>
        </div>
        <button className={`${BTN_PRIMARY} mt-4`} disabled={busy || setupLocked}
          onClick={() => {
            const fee = toCents(form.entry_fee);
            if (Number.isNaN(fee)) { setErr('Entry fee must be an amount in dollars, like 45'); return; }
            const { entry_fee, ...rest } = form;
            patch({ ...rest, entry_fee_cents: fee, entries_open: fee !== null && form.entries_open, starts_at: form.starts_at || null, ring: form.ring || null, height_cm: form.height_cm || null, class_no: form.class_no || null, max_entries: form.max_entries || null }, 'Class saved.');
          }}>Save setup</button>
        {msg && <p role="status" className="mt-2 text-[13px] text-moss">{msg}</p>}
        {err && <p role="alert" className="mt-2 text-[13px] text-blood">{err}</p>}
      </section>
    </div>
  );
}

// ---------------- Sign off ----------------

const REVIEW_TEXT = {
  open: 'Sent to EQIndex. The results go live once they are checked.',
  published: 'Checked and published into the event results.',
  discarded: 'EQIndex did not publish these placings. Contact EQIndex if that is unexpected.',
};

function SignOffTab({ data, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const c = data.class;
  const official = c.status === 'official';
  // An organiser's sign-off waits in Results review until EQIndex publishes it.
  const review = data.review;
  const published = !!data.setup.published_at;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [seriesWarn, setSeriesWarn] = useState('');
  const [reason, setReason] = useState('');
  const amendments = data.history.filter((h) => h.reason);
  const entryName = useMemo(() => new Map(data.rows.map((r) => [r.entry_id, r.rider_name])), [data.rows]);
  // Score each correction replaced (history is oldest first).
  const previous = useMemo(() => {
    const last = new Map(), out = new Map();
    for (const h of data.history) {
      const k = `${h.entry_id}|${h.round}`;
      if (last.has(k)) out.set(h.id, last.get(k));
      last.set(k, h);
    }
    return out;
  }, [data.history]);

  // Save the official class into the results tables (same path as Results review).
  async function publish(records, seriesAck = false) {
    const batchId = newKey();
    const out = await runImportChunks(call, records, {
      dry: false, batchId, target: { event_id: data.event.id },
      options: { update_existing: true, source: 'MANUAL' }, acks: { series_ack: seriesAck },
    });
    if (out.error) throw new Error(out.error);
    const failed = out.rows.filter((r) => !r.ok);
    if (failed.length) throw new Error(`${failed.length} row(s) were not saved: ${failed.map((r) => (r.errors || []).join(', ')).join('. ')}`);
    await call(`${live.api}/classes/${c.id}/published`, { method: 'POST', body: JSON.stringify({ batch_id: batchId }) });
  }

  async function run(step, seriesAck = false) {
    setBusy(step); setErr(''); setSeriesWarn('');
    try {
      const d = step === 'signoff'
        ? await call(`${live.api}/classes/${c.id}/sign-off`, { method: 'POST' })
        : await call(`${live.api}/classes/${c.id}/records`);
      // "Not a series class" chosen in the programme is the organiser's answer to the series check.
      if (!live.organizer) await publish(d.records, seriesAck || data.setup.series_key === 'none');
    } catch (x) {
      if (/series tag/.test(x.message)) setSeriesWarn(x.message);
      else setErr(x.message);
    }
    setConfirm(false); setBusy('');
    await reload();
  }

  async function reopen() {
    setBusy('reopen'); setErr('');
    try {
      await call(`${live.api}/classes/${c.id}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) });
      setReason('');
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <section className={CARD}>
        <h2 className={`${H2} mb-3`}>{official ? 'Official placings' : 'Placings to sign off'}</h2>
        <PlacingsTable rows={data.rows} format={c.format} secondLabel={SECOND_ROUND[c.format]} />
      </section>
      <div className="space-y-6">
        <section className={`${CARD} !mb-0`}>
          <h2 className={H2}>Verify</h2>
          {err && <p role="alert" className="mb-3 text-[13px] text-blood">{err}</p>}
          {seriesWarn && (
            <div role="alert" className="mb-3 rounded-md border border-ember/40 bg-emberbg px-3 py-2 text-[13px]">
              <p>{seriesWarn}.</p>
              <p className="mt-1 text-muted">Tag the series later in Events, Edit results, or publish now without one.</p>
              <button className={`${BTN} mt-2`} disabled={!!busy} onClick={() => run('publish', true)}>{busy === 'publish' ? 'Publishing…' : 'Publish without series'}</button>
            </div>
          )}
          {!official && data.blockers.length > 0 && (
            <>
              <p className="mb-2 text-[13px] text-muted">Not ready yet:</p>
              <ul className="mb-3 list-disc space-y-1 pl-5 text-[13px]">{data.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </>
          )}
          {!official && !data.blockers.length && (
            <>
              <p className="mb-3 text-[13px] text-muted">
                Every rider is scored. Signing off locks the class and marks it Official on the live page.
                {live.organizer ? ' EQIndex then checks the placings and publishes them into the results with points.' : ' It also saves the class into the results with points.'}
              </p>
              <button className={BTN_PRIMARY} disabled={!!busy} onClick={() => setConfirm(true)}>Sign off class</button>
            </>
          )}
          {official && (
            <>
              <p className="mb-3 text-[13px] text-muted">Signed off by {(data.setup.signed_off_by || '').replace(/\s*<.*>$/, '')}{c.signed_off_at ? ` at ${new Date(c.signed_off_at).toLocaleTimeString('en-NZ', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit' })}` : ''}.</p>
              {live.organizer
                ? <p className={`text-[13px] ${review?.status === 'published' ? 'text-moss' : 'text-muted'}`}>{REVIEW_TEXT[review?.status] || REVIEW_TEXT.open}</p>
                : published
                ? <p className="text-[13px] text-moss">Saved into the results. <Link className={LINK} href={hrefFor(`/admin/events/${data.event.id}/results`)}>Open event results</Link></p>
                : <button className={BTN_PRIMARY} disabled={!!busy} onClick={() => run('publish')}>{busy === 'publish' ? 'Saving…' : 'Save into results'}</button>}
            </>
          )}
        </section>
        {official && (
          <section className={`${CARD} !mb-0`}>
            <h2 className={H2}>Reopen</h2>
            <p className="mb-3 text-[13px] text-muted">For a correction after sign-off. The class goes back to provisional until it is signed off again, which updates the results.</p>
            <FormField label="Reason" required>
              <input className={FIELD} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. jury changed rider 12 to 4 faults" />
            </FormField>
            <button className={`${BTN} mt-3`} disabled={!!busy || reason.trim().length < 3} onClick={reopen}>{busy === 'reopen' ? 'Reopening…' : 'Reopen class'}</button>
          </section>
        )}
        <section className={`${CARD} !mb-0`}>
          <h2 className={H2}>Corrections ({amendments.length})</h2>
          {!amendments.length && <p className="text-[13px] text-muted">No scores were corrected.</p>}
          <ul className="divide-y divide-rowline text-[13px]">
            {amendments.map((h) => (
              <li key={h.id} className="py-2">
                <b>{entryName.get(h.entry_id)}</b> {h.round === 'r2' ? SECOND_ROUND[c.format] : 'round 1'}: <Score s={previous.get(h.id)} dim /> → <Score s={h} />
                <span className="block text-muted">{h.reason}</span>
                <span className="block text-[12px] text-faint">{h.actor.replace(/\s*<.*>$/, '')} · {new Date(h.created_at).toLocaleTimeString('en-NZ', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit' })}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {confirm && (
        <ConfirmDialog title="Sign off this class?" danger={false} confirmLabel={busy ? 'Signing off…' : live.organizer ? 'Sign off' : 'Sign off and save results'} busy={!!busy}
          body={live.organizer
            ? 'The placings become official on the live page and scoring locks. EQIndex checks them before they go into the results. You can reopen with a reason if something is wrong.'
            : 'The placings become official, scoring locks and the results are saved with points. You can reopen with a reason if something is wrong.'}
          onCancel={() => setConfirm(false)} onConfirm={() => run('signoff')} />
      )}
    </div>
  );
}
