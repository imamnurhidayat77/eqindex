'use client';
// Arena scoreboard for one class: for a TV, projector or LED wall by the
// ring (Equipe-style scoreboard). Full screen, big type, refreshes itself.
// Open it in a browser on the screen and press F11.
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../../lib/api';
import { POLL_MS, SECOND_ROUND, faultsText, timeText, ringLabel } from '../../../../lib/live.mjs';
import { logoSrc } from '../../../../lib/sponsors.mjs';

const TOP = 5; // fits a 16:9 screen with the Next block
const NEXT = 3;

// Two lines for a narrow column: "4 faults" over "67.64s".
function resultLines(s) {
  if (!s) return ['', ''];
  const f = faultsText(s), t = timeText(s);
  return s.status !== 'finished' ? [f, ''] : [`${f} ${f === '1' ? 'fault' : 'faults'}`, t ? `${t}s` : ''];
}

function result(s) {
  if (!s) return '';
  const f = faultsText(s), t = timeText(s);
  return s.status !== 'finished' ? f : `${f} ${f === '1' ? 'fault' : 'faults'}${t ? ` · ${t}s` : ''}`;
}

export default function Scoreboard() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [stale, setStale] = useState(false);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let stop = false, timer = null;
    async function tick() {
      try {
        const r = await fetch(`${API}/live/classes/${id}`, { cache: 'no-store' });
        if (r.status === 404) { if (!stop) setMissing(true); }
        else if (!r.ok) throw new Error(String(r.status));
        else { const j = (await r.json()).data; if (!stop) { setD(j); setStale(false); setMissing(false); } }
      } catch { if (!stop) setStale(true); }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    }
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  const shell = 'fixed inset-0 z-[100] flex flex-col overflow-hidden bg-black text-white';
  if (!d && missing) {
    return (
      <div className={`${shell} items-center justify-center gap-[1vw] px-[6vw] text-center`}>
        <p className="text-[3vw]">This class is not public yet.</p>
        <p className="text-[1.6vw] text-neutral-400">The scoreboard shows once the show is published. It refreshes by itself.</p>
      </div>
    );
  }
  if (!d) return <div className={`${shell} items-center justify-center text-[3vw] text-neutral-500`}>{stale ? 'Connecting…' : 'Loading…'}</div>;

  const c = d.class;
  const second = SECOND_ROUND[c.format];
  const order = [...d.rows].sort((a, b) => a.start_order - b.start_order);
  const placed = d.rows.filter((r) => r.state === 'placed' && r.place).sort((a, b) => a.place - b.place).slice(0, TOP);
  const cur = d.current;
  const curIdx = cur ? order.findIndex((r) => r.entry_id === cur.entry_id) : order.length;
  const last = order.slice(0, curIdx).reverse().find((r) => r.r1 || r.r2) || null;
  const starters = order.filter((r) => r.state !== 'scratched').length;
  const ridden = order.filter((r) => r.r1 || r.r2).length;
  const logo = logoSrc(d.sponsor?.logo_url);
  const official = c.status === 'official';

  return (
    <div className={shell} style={{ fontFamily: 'inherit' }}>
      <header className="flex items-center justify-between gap-[2vw] border-b border-neutral-800 px-[3vw] py-[1.6vw]">
        <div className="min-w-0">
          <p className="truncate text-[1.4vw] uppercase tracking-[0.12em] text-neutral-400">{d.event.name} · {ringLabel(c.ring)}</p>
          <h1 className="truncate text-[3.4vw] font-semibold leading-tight tracking-[-0.03em]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-[2vw]">
          {logo && <span className="flex h-[5vw] w-[12vw] items-center justify-center bg-white p-[0.4vw]"><img src={logo} alt={d.sponsor.name} className="h-full w-full object-contain" /></span>}
          <span className={`text-[1.4vw] font-semibold uppercase tracking-[0.12em] ${official ? 'text-emerald-400' : 'text-red-500'}`}>{official ? 'Official' : stale ? 'Reconnecting' : '● Live'}</span>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[1.6fr_1fr] gap-[2.5vw] px-[3vw] py-[2.2vw]">
        <section className="flex min-w-0 flex-col justify-between">
          <div>
            <p className="text-[1.4vw] uppercase tracking-[0.12em] text-neutral-400">{official ? 'Winner' : 'On course'}</p>
            {(() => {
              const r = official ? placed[0] : cur;
              if (!r) return <p className="mt-[1vw] text-[3vw] text-neutral-500">{official ? 'No placings' : 'Waiting for the next rider'}</p>;
              return (
                <>
                  <p className="mt-[0.6vw] text-[6vw] font-semibold leading-[1.02] tracking-[-0.04em] [overflow-wrap:anywhere]">{r.rider_name}</p>
                  <p className="mt-[0.4vw] text-[3.4vw] leading-tight text-neutral-300 [overflow-wrap:anywhere]">{r.horse_name}</p>
                  <p className="mt-[0.8vw] text-[1.8vw] text-neutral-400">No. {r.start_order}{!official && starters ? ` · ${ridden} of ${starters} ridden` : ''}{official && r.r2 ? ` · ${second} ${result(r.r2)}` : ''}</p>
                </>
              );
            })()}
          </div>
          {!official && last && (
            <div className="border-t border-neutral-800 pt-[1.4vw]">
              <p className="text-[1.2vw] uppercase tracking-[0.12em] text-neutral-500">Last to go</p>
              <p className="mt-[0.3vw] text-[2.4vw] leading-tight">
                <b className="font-semibold">{last.rider_name}</b> <span className="text-neutral-400">· {last.horse_name}</span>
              </p>
              <p className="mt-[0.3vw] text-[2.6vw] font-semibold tabular-nums">
                {result(last.r2 || last.r1)}{last.place ? <span className="text-neutral-400"> · {last.hc ? 'HC' : `${last.place}${ordinal(last.place)}`}</span> : ''}
              </p>
            </div>
          )}
        </section>

        <section className="flex min-w-0 flex-col border-l border-neutral-800 pl-[2.5vw]">
          <p className="text-[1.4vw] uppercase tracking-[0.12em] text-neutral-400">{official ? 'Results' : 'Leaderboard'}</p>
          <ol className="mt-[0.8vw] divide-y divide-neutral-800">
            {placed.map((r) => (
              <li key={r.entry_id} className="grid grid-cols-[3vw_minmax(0,1fr)_auto] items-baseline gap-[1vw] py-[0.5vw]">
                <span className={`text-[2.2vw] font-semibold tabular-nums ${r.place === 1 ? 'text-[#D8B55E]' : 'text-neutral-400'}`}>{r.place}</span>
                <span className="min-w-0">
                  <span className="block text-[1.9vw] font-semibold leading-tight [overflow-wrap:anywhere]">{r.rider_name}</span>
                  <span className="block truncate pb-[0.15vw] text-[1.4vw] leading-snug text-neutral-400">{r.horse_name}</span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block text-[1.7vw] font-semibold leading-tight text-neutral-100">{resultLines(r.r2 || r.r1)[0]}</span>
                  <span className="block text-[1.4vw] leading-snug text-neutral-400">{resultLines(r.r2 || r.r1)[1]}</span>
                </span>
              </li>
            ))}
            {!placed.length && <li className="py-[1vw] text-[1.8vw] text-neutral-500">No scores yet</li>}
          </ol>
          {!official && d.on_deck.length > 0 && (
            <div className="mt-auto border-t border-neutral-800 pt-[1.2vw]">
              <p className="text-[1.2vw] uppercase tracking-[0.12em] text-neutral-500">Next</p>
              {d.on_deck.slice(0, NEXT).map((r) => (
                <p key={r.entry_id} className="mt-[0.3vw] flex justify-between gap-[1vw] text-[1.6vw] leading-[1.35]">
                  <span className="truncate pb-[0.1vw]"><b className="font-semibold">{r.rider_name}</b> <span className="text-neutral-400">· {r.horse_name}</span></span>
                  <span className="shrink-0 tabular-nums text-neutral-400">{r.est_time ? `~${r.est_time}` : ''}</span>
                </p>
              ))}
            </div>
          )}
        </section>
      </main>
      <footer className="px-[3vw] pb-[1vw] text-right text-[1vw] text-neutral-600">EQEvents live · placings are provisional until the class is signed off</footer>
    </div>
  );
}

const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
