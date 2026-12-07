'use client';
// Speaker / commentator view (Equipe has a speaker screen): the rider on
// course and the next ones, each with what EQIndex knows about the horse
// (breeding, age, colour) and both ratings and ranks, plus the score to beat.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CARD, H1 } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { SECOND_ROUND } from '../../lib/live.mjs';
import { Score } from '../LiveBits';

const REFRESH_MS = 5000;

function horseLine(h) {
  if (!h) return null;
  const year = h.year_of_birth ? `${new Date().getFullYear() - h.year_of_birth}yo` : null;
  const bits = [year, h.color, h.gender].filter(Boolean).join(' ');
  const breeding = h.sire ? `by ${h.sire}${h.dam ? ` out of ${h.dam}` : ''}${h.damsire ? ` (${h.damsire})` : ''}` : null;
  return [bits, breeding, h.breeder ? `bred by ${h.breeder}` : null].filter(Boolean).join(', ');
}

function Stats({ who, x }) {
  if (!x) return <p className="text-[13px] text-faint">No {who} record in EQIndex yet.</p>;
  const parts = [
    x.rank ? `#${x.rank} in the ${who} ranking` : null,
    x.rating != null ? `rating ${Math.round(x.rating)}` : null,
    x.starts ? `${x.starts} ${x.starts === 1 ? 'start' : 'starts'}` : null,
    x.wins ? `${x.wins} ${x.wins === 1 ? 'win' : 'wins'}` : null,
    x.clear_pct != null ? `${Math.round(x.clear_pct)}% clear` : null,
    who === 'rider' && x.region ? x.region : null,
  ].filter(Boolean);
  return <p className="text-[14px] text-body">{parts.join(' · ') || `In EQIndex, no ${who} stats yet.`}</p>;
}

export default function SpeakerView() {
  const { id } = useParams();
  const call = useAdminApi();
  const live = useLiveConsole();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stop = false, t = null;
    const tick = async () => {
      try { const x = await call(`${live.api}/classes/${id}/speaker`); if (!stop) { setD(x); setErr(''); } }
      catch (e) { if (!stop) setErr(e.message); }
      if (!stop) t = setTimeout(tick, REFRESH_MS);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, [id]);

  if (!d) return err ? <p role="alert" className="text-[13px] text-blood">{err}</p> : <p className="text-[13px] text-muted">Loading…</p>;
  const c = d.class;
  const [first, ...next] = d.riders;
  return (
    <div className="mx-auto max-w-[960px]">
      <Link href={`/organizer/live/${c.id}`} className="text-[13px] text-muted no-underline hover:text-white">← Class console</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Speaker · {d.event.name}{c.ring ? ` · ${c.ring}` : ''}</p>
          <h1 className={`${H1} mt-1`}>{c.class_no ? `${c.class_no}. ` : ''}{c.name}</h1>
        </div>
        <p className="text-[14px] text-muted">{d.left} to go{c.height_cm ? ` · ${c.height_cm}cm` : ''}</p>
      </div>
      {d.leader && (
        <p className="mt-4 border border-line bg-card px-4 py-3 text-[15px] text-body">
          To beat: <b className="text-white">{d.leader.rider_name}</b> on {d.leader.horse_name}, <Score s={d.leader.r2 || d.leader.r1} />
          {d.leader.r2 && SECOND_ROUND[c.format] ? ` (${SECOND_ROUND[c.format]})` : ''}
        </p>
      )}
      {!first && <p className={`${CARD} mt-4 text-muted`}>Nobody left to go in this class.</p>}
      {first && <Rider r={first} big />}
      {next.length > 0 && <p className="eyebrow mb-2 mt-8">Next</p>}
      <div className="space-y-3">{next.map((r) => <Rider key={r.entry_id} r={r} />)}</div>
    </div>
  );
}

function Rider({ r, big = false }) {
  const h = horseLine(r.horse);
  return (
    <section className={`${big ? 'mt-4 border-white/60 p-6' : 'p-4'} border border-line bg-card`} aria-label={`${r.rider_name} on ${r.horse_name}`}>
      <p className="text-[12px] uppercase tracking-[0.08em] text-faint">{r.on_course ? 'On course' : `No. ${r.start_order}${r.est_time ? ` · ~${r.est_time}` : ''}`}{r.hc ? ' · HC' : ''}</p>
      <p className={`${big ? 'text-[34px]' : 'text-[22px]'} mt-1 font-semibold leading-tight text-white [overflow-wrap:anywhere]`}>{r.rider_name}</p>
      <p className={`${big ? 'text-[24px]' : 'text-[17px]'} leading-tight text-body [overflow-wrap:anywhere]`}>{r.horse_name}</p>
      <div className={`mt-3 grid gap-2 ${big ? 'sm:grid-cols-2' : 'sm:grid-cols-2'}`}>
        <div>
          <p className="text-[12px] text-faint">Horse</p>
          {h && <p className="text-[14px] text-body">{h}</p>}
          <Stats who="horse" x={r.horse} />
        </div>
        <div>
          <p className="text-[12px] text-faint">Rider</p>
          <Stats who="rider" x={r.rider} />
        </div>
      </div>
    </section>
  );
}
