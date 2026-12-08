'use client';
// Ring mode: the scorer's phone at the ring. One ring, the class running in
// it, the rider on course with the big score pad, and the day's schedule
// for that ring (running late, start now, real pace). Scores and fixes go
// through the same class endpoints as the class console.
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { SECOND_ROUND, delayText } from '../../lib/live.mjs';
import { actualPace, classNow, dayToOpen, paceText, ringClasses, ringsOn, showDays } from '../../lib/organizer.mjs';
import { ScorePad, nextToGo } from '../live/LiveClassConsole';
import { QueueBar, queuedEntries, useScoreQueue } from '../live/ScoreQueue';
import { useShell } from './Shell';
import { shellShow } from './ShowWorkspace';
import { Note } from './bits';

const REFRESH_MS = 20000;
const PACE_GAP = 0.15; // offer the real pace when it is 15% off the plan
const CHIP = 'h-9 shrink-0 whitespace-nowrap border px-3 text-[13px] cursor-pointer transition-colors duration-150 ease-out';
const chipTone = (on) => (on ? 'border-white bg-card2 text-white' : 'border-line text-muted hover:text-white');
const SHIFT_BTN = 'h-11 border border-line bg-card2 text-[14px] font-medium tabular-nums text-body cursor-pointer transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 hover:border-faint/60 disabled:cursor-not-allowed disabled:opacity-50';
const nzToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });

export default function RingMode() {
  const { id } = useParams();
  const search = useSearchParams();
  const call = useAdminApi();
  const live = useLiveConsole();
  const { setShow } = useShell();
  const [view, setView] = useState(null);
  // Class data by id: switching class shows what we have at once and
  // refreshes behind, so the phone never waits on a tap.
  const [cache, setCache] = useState({});
  const inFlight = useRef(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState(null);
  const [last, setLast] = useState(null); // { entry_id, rider } of the last save, for Fix

  const loadShow = useCallback(async () => {
    try { setView(await call(`${live.api}/shows/${id}`)); } catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { loadShow(); }, [loadShow]);
  useEffect(() => {
    if (!view) return undefined;
    setShow(shellShow(view, id));
    return () => setShow(null);
  }, [view, id, setShow]);

  const days = view ? showDays(view.show.date_start, view.show.date_end) : [];
  const day = search.get('day') || (days.length ? dayToOpen(days, nzToday()) : '');
  const rings = view ? ringsOn(view.classes, day) : [];
  const ring = rings.find((r) => r.key === search.get('ring')) ? search.get('ring') : rings[0]?.key;
  const list = view ? ringClasses(view.classes, day, ring) : [];
  const chosenId = search.get('class');
  const cls = list.find((c) => c.id === chosenId) || classNow(list);
  const go = (patch) => {
    const q = new URLSearchParams({ day, ...(ring ? { ring } : {}), ...(cls ? { class: cls.id } : {}), ...patch });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    // URL only (no server round trip): useSearchParams follows replaceState.
    window.history.replaceState(null, '', `/organizer/shows/${id}/ring?${q}`);
  };

  const fetchClass = useCallback(async (classId) => {
    if (inFlight.current.has(classId)) return;
    inFlight.current.add(classId);
    try { const d = await call(`${live.api}/classes/${classId}`); setCache((m) => ({ ...m, [classId]: d })); setErr(''); }
    catch (e) { setErr(e.message); }
    finally { inFlight.current.delete(classId); }
  }, []);
  const loadClass = useCallback(async () => { if (cls) await fetchClass(cls.id); }, [cls?.id, fetchClass]);
  const data = cls ? cache[cls.id] || null : null;
  useEffect(() => { setSelected(null); setLast(null); loadClass(); }, [loadClass]);
  // Warm the other classes of this day (every ring) so ring and class chips
  // switch instantly.
  const dayList = view ? view.classes.filter((c) => c.class_date === day && c.status !== 'official') : [];
  const dayIds = dayList.map((c) => c.id).join(',');
  useEffect(() => { for (const c of dayList) if (!cache[c.id]) fetchClass(c.id); }, [dayIds]);
  // Another scorer or the office may change the class too: keep it fresh.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadClass(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [loadClass]);

  async function act(label, fn) {
    setBusy(label); setErr('');
    try { await fn(); await Promise.all([loadShow(), loadClass()]); } catch (e) { setErr(e.message); }
    setBusy('');
  }
  const shift = (minutes, includeFrom = true) => call(`${live.api}/shows/${id}/shift`, {
    method: 'POST', body: JSON.stringify({ from_class_id: cls.id, minutes, include_from: includeFrom }),
  });
  // Ring delay buttons: move the times here at once, save behind, and
  // reload (which puts the real times back) whatever happens.
  function shiftNow(minutes) {
    const at = list.findIndex((c) => c.id === cls.id);
    const moved = new Set(list.slice(at).filter((c) => c.status !== 'official').map((c) => c.id));
    const bump = (c) => (moved.has(c.id) ? { ...c, delay_minutes: Number(c.delay_minutes || 0) + minutes } : c);
    setView((v) => ({ ...v, classes: v.classes.map(bump) }));
    setCache((m) => Object.fromEntries(Object.entries(m).map(([k, d]) => [k, moved.has(k) ? { ...d, class: bump(d.class) } : d])));
    setErr('');
    shift(minutes).catch((e) => setErr(e.message)).finally(() => Promise.all([loadShow(), loadClass()]));
  }

  if (!view) return err ? <Note err={err} /> : <p className="text-[13px] text-muted">Loading…</p>;
  if (!view.can.score) return <Note err="Only the show's scorers can use Ring mode." />;

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Ring mode</p>
        <Link href={`/organizer/shows/${id}?tab=run`} className="text-[13px] text-muted no-underline hover:text-white">All classes</Link>
      </div>

      {days.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Day">
          {days.map((d) => <button key={d} type="button" aria-pressed={d === day} className={`${CHIP} ${chipTone(d === day)}`} onClick={() => go({ day: d, ring: '', class: '' })}>{fmtDay(d)}</button>)}
        </div>
      )}
      {rings.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Ring">
          {rings.map((r) => <button key={r.key} type="button" aria-pressed={r.key === ring} className={`${CHIP} ${chipTone(r.key === ring)}`} onClick={() => go({ ring: r.key, class: '' })}>{r.name}</button>)}
        </div>
      )}

      {!cls && <p className="mt-6 border border-line bg-card p-5 text-[14px] text-muted">{list.length ? 'Every class in this ring is official.' : 'No classes in this ring on this day.'}</p>}
      {cls && (
        <>
          <ClassBar cls={cls} list={list} data={data} busy={busy} onPick={(c) => go({ class: c.id })}
            onShift={shiftNow}
            onStartNow={(entryId) => act('now', async () => {
              const before = Number(data.class.delay_minutes || 0);
              const { delay_minutes: after } = await call(`${live.api}/classes/${cls.id}/sync-delay`, { method: 'POST', body: JSON.stringify({ entry_id: entryId }) });
              if (after !== before) await shift(after - before, false);
            })}
            onPace={(sec) => act('pace', () => call(`${live.api}/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ interval_seconds: sec }) }))} />
          <Note err={err} />
          {!data && <p className="mt-4 border border-line bg-card p-5 text-[14px] text-muted" aria-busy="true">Loading riders…</p>}
          {data && data.class.id === cls.id && (
            <Scoring data={data} selected={selected} last={last}
              onSelect={async (r) => {
                setSelected(r.entry_id);
                if (data.class.status !== 'official' && r.state !== 'scratched') {
                  await call(`${live.api}/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ current_entry_id: r.entry_id }) }).catch(() => {});
                }
              }}
              reload={loadClass}
              onSaved={(row, next, info) => { setLast({ entry_id: row.entry_id, rider: row.rider_name, queued: !!info?.queued }); setSelected(next); if (!info?.queued) act('', async () => {}); }}
              onNextClass={() => { const i = list.findIndex((c) => c.id === cls.id); const n = list.slice(i + 1).find((c) => c.status !== 'official'); if (n) go({ class: n.id }); }} />
          )}
        </>
      )}
    </div>
  );
}

// The class running in the ring: which one, how late, the pace, and the
// buttons to move the ring's schedule.
function ClassBar({ cls, list, data, busy, onPick, onShift, onStartNow, onPace }) {
  const pace = useMemo(() => (data?.class.id === cls.id ? actualPace(data.history) : null), [data, cls.id]);
  const planned = data?.setup.interval_seconds;
  const offPlan = pace && planned && Math.abs(pace - planned) / planned > PACE_GAP;
  const onCourse = data?.current || data?.rows.find((r) => r.state === 'to_go') || null;
  const official = cls.status === 'official';
  const toGo = data ? data.rows.filter((r) => r.state === 'to_go').sort((a, b) => a.start_order - b.start_order) : [];
  const nextUp = onCourse ? toGo.find((r) => r.entry_id !== onCourse.entry_id) || null : null;
  return (
    <section className="mt-4 border border-line bg-card p-4" aria-label="Class and schedule">
      <ClassPicker cls={cls} list={list} onPick={onPick} />
      <p className="mt-3 text-[18px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{cls.name}</p>
      {!official && onCourse && (
        <p className="mt-2 text-[14px] text-body">
          <span className="text-muted">On course: </span><span className="font-semibold text-white">{onCourse.rider_name}</span>
          {nextUp && <><span className="text-muted"> · Next: </span>{nextUp.rider_name}</>}
        </p>
      )}
      <p className="mt-0.5 text-[13px] text-muted">
        Starts {cls.starts_at || 'time not set'} · {delayText(cls.delay_minutes) || 'on time'}
        {planned ? ` · ${paceText(planned)} per rider planned` : ''}
      </p>
      {offPlan && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border border-ember/40 bg-emberbg px-3 py-2 text-[13px] text-body">
          <span>Riders are going every {paceText(pace)}, not {paceText(planned)}.</span>
          <button type="button" className="text-[13px] font-medium text-white underline cursor-pointer disabled:opacity-50" disabled={!!busy} onClick={() => onPace(pace)}>
            {busy === 'pace' ? 'Updating…' : 'Use the real pace'}
          </button>
        </div>
      )}
      {!official && (
        <>
        <p className="mt-4 mb-2 text-[12px] text-faint">Running late or early? This class and the later ones in this ring move together.</p>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Move this ring's schedule">
          <button type="button" className={SHIFT_BTN} disabled={!!busy} onClick={() => onShift(-5)} aria-label="5 minutes earlier">−5</button>
          <button type="button" className={SHIFT_BTN} disabled={!!busy} onClick={() => onShift(5)} aria-label="5 minutes later">+5</button>
          <button type="button" className={SHIFT_BTN} disabled={!!busy} onClick={() => onShift(10)} aria-label="10 minutes later">+10</button>
          <button type="button" className={SHIFT_BTN} disabled={!!busy || !onCourse} onClick={() => onStartNow(onCourse.entry_id)}
            title={onCourse ? `Set ${onCourse.rider_name}'s time to now` : undefined}>{busy === 'now' ? '…' : 'Start now'}</button>
        </div>
        </>
      )}
    </section>
  );
}

// One line with the class in the ring; tap it for the day's classes of this ring as a
// list (time, name, Live / Done) instead of a strip that scrolls sideways.
function ClassPicker({ cls, list, onPick }) {
  const [open, setOpen] = useState(false);
  const tag = (c) => (c.status === 'official' ? 'Done' : c.status === 'live' ? 'Live' : '');
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex h-12 w-full items-center justify-between gap-3 border border-line bg-card2 px-3 text-left text-[14px] text-white cursor-pointer">
        <span className="min-w-0 truncate"><span className="text-muted">Class · </span>{cls.starts_at || '–'} {cls.class_no ? `${cls.class_no}. ` : ''}{cls.name}</span>
        <span aria-hidden="true" className={`shrink-0 text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-[60vh] overflow-y-auto border border-line bg-card shadow-[0_12px_32px_rgba(0,0,0,0.6)]">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" aria-current={c.id === cls.id ? 'true' : undefined} onClick={() => { setOpen(false); onPick(c); }}
                className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-[14px] cursor-pointer ${c.id === cls.id ? 'bg-card2 text-white' : 'text-body hover:bg-card2/60'}`}>
                <span className="w-12 shrink-0 tabular-nums text-muted">{c.starts_at || '–'}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</span>
                {tag(c) && <span className={`shrink-0 text-[12px] ${c.status === 'live' ? 'text-gold' : 'text-moss'}`}>{tag(c)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Rider on course, the pad, and the order to tap another rider.
function Scoring({ data, selected, last, onSelect, onSaved, onNextClass, reload }) {
  const c = data.class;
  const order = useMemo(() => [...data.rows].sort((a, b) => a.start_order - b.start_order), [data.rows]);
  const queue = useScoreQueue(reload);
  const queued = queuedEntries(queue.items, c.id);
  const selId = selected || data.setup.current_entry_id || order.find((r) => r.state === 'to_go')?.entry_id || null;
  const row = order.find((r) => r.entry_id === selId) || null;
  const left = order.filter((r) => r.state === 'to_go').length;
  const second = SECOND_ROUND[c.format];

  if (c.status === 'official') {
    return <p className="mt-4 border border-line bg-card p-5 text-[14px] text-muted">This class is signed off. Pick the next class above.</p>;
  }
  return (
    <div className="mt-4 space-y-4">
      <QueueBar queue={queue} classId={c.id} />
      {last && (
        <div role="status" className="flex items-center justify-between gap-3 border border-line bg-card px-4 py-3 text-[13px]">
          <span className="text-muted">{last.queued ? `Saved ${last.rider} on this device, sends when online.` : `Saved ${last.rider}.`}</span>
          <button type="button" className="font-medium text-white underline cursor-pointer" onClick={() => onSelect({ entry_id: last.entry_id })}>Fix it</button>
        </div>
      )}
      {row
        ? <ScorePad key={`${row.entry_id}:${JSON.stringify([row.r1, row.r2])}`} cls={c} row={row} second={second}
            onSaved={(next, info) => onSaved(row, info?.queued && !next ? nextToGo(order, row, new Set([...queued, row.entry_id])) : next, info)} />
        : <p className="border border-line bg-card p-5 text-[14px] text-muted">No riders in this class yet.</p>}
      {!left && order.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-moss/40 bg-card px-4 py-3 text-[14px]">
          <span className="text-body">Everyone has jumped. Sign off from the class console.</span>
          <span className="flex gap-3">
            <Link href={`/organizer/live/${c.id}?tab=signoff`} className="text-white underline">Sign off</Link>
            <button type="button" className="text-white underline cursor-pointer" onClick={onNextClass}>Next class</button>
          </span>
        </div>
      )}
      <section className="border border-line bg-card" aria-label="Start order">
        <p className="eyebrow px-4 pt-4">Start order · {left} to go</p>
        <ol className="mt-2 divide-y divide-line">
          {order.map((r) => (
            <li key={r.entry_id}>
              <button type="button" onClick={() => onSelect(r)} aria-current={r.entry_id === selId ? 'true' : undefined}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left cursor-pointer ${r.entry_id === selId ? 'bg-card2' : 'hover:bg-card2/60'}`}>
                <span className="w-6 text-[13px] tabular-nums text-faint">{r.start_order}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[14px] ${r.state === 'scratched' ? 'text-faint line-through' : 'text-white'}`}>{r.rider_name}{r.hc && <span className="ml-1.5 text-[11px] text-muted">HC</span>}</span>
                  <span className="block truncate text-[12px] text-muted">{r.horse_name}</span>
                </span>
                <span className="text-right text-[12px] tabular-nums text-muted">{queued.has(r.entry_id) ? <span className="text-ember">Waiting to send</span> : scoreShort(r) || r.est_time || ''}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function scoreShort(r) {
  const s = r.r2 || r.r1;
  if (!s) return '';
  if (s.status !== 'finished') return s.status.charAt(0).toUpperCase();
  const f = Number(s.faults || 0) + Number(s.time_faults || 0);
  return `${f}${s.time_seconds != null ? ` · ${s.time_seconds}s` : ''}`;
}
