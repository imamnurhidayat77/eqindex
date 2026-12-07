'use client';
// What a scorer or verifier sees first: the classes they work on, today's and live
// ones on top, each one tap from the scoring form. No show building tools.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY } from '../../lib/admin-tokens';
import { H1, BTN_PRIMARY } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { ROLE_LABEL } from '../../lib/organizer.mjs';

const STATUS = { live: ['Live', 'text-gold'], scheduled: ['To come', 'text-muted'], official: ['Signed off', 'text-moss'] };
const GO = `${BTN_PRIMARY} inline-flex h-11 items-center px-5 text-[14px] no-underline`;

export default function ScorerHome({ me }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [classes, setClasses] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    call(`${live.api}/classes`).then(setClasses).catch((e) => { setErr(e.message); setClasses([]); });
  }, []);
  // Per show: a verifier who does not score goes straight to the sign-off step.
  const rolesAt = (eventId) => new Set(me.team.filter((t) => t.event_id === eventId).map((t) => t.role));
  const roles = [...new Set(me.team.filter((t) => t.role === 'scorer' || t.role === 'verifier').map((t) => ROLE_LABEL[t.role]))].join(' and ');
  const days = useMemo(() => {
    const open = (classes || []).filter((c) => c.status !== 'official' || c.class_date >= new Date().toISOString().slice(0, 10));
    const byDay = new Map();
    for (const c of open) (byDay.get(c.class_date) || byDay.set(c.class_date, []).get(c.class_date)).push(c);
    // Nearest day first, live classes first within a day, then by start time.
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => [
      day, list.sort((a, b) => (b.status === 'live') - (a.status === 'live') || (a.starts_at || '').localeCompare(b.starts_at || '')),
    ]);
  }, [classes]);

  return (
    <>
      <p className="eyebrow">{roles}</p>
      <h1 className={`mt-4 ${H1} text-white`}>Scoring.</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">Pick a class to score riders and jump-offs. Live classes are on top.</p>
      {err && <p role="alert" className="mt-6 text-[13px] text-blood">{err}</p>}
      {classes === null && <div className={`${CARD} mt-8`}><p className={EMPTY}>Loading…</p></div>}
      {classes && days.length === 0 && <div className={`${CARD} mt-8`}><p className={EMPTY}>No classes to score yet.</p></div>}
      {days.map(([day, list]) => (
        <section key={day} className="mt-10">
          <h2 className="eyebrow mb-4">{fmtDay(day)}</h2>
          <ul className="grid gap-3">
            {list.map((c) => {
              const [label, tone] = STATUS[c.status] || [c.status, 'text-muted'];
              const mine = rolesAt(c.event_id);
              const verifyOnly = mine.has('verifier') && !mine.has('scorer');
              return (
                <li key={c.id} className={`${CARD} !mb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-3`}>
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</p>
                    <p className="mt-1 text-[13px] text-muted">
                      {c.event_name}{c.ring ? ` · ${c.ring}` : ''}{c.starts_at ? ` · ${c.starts_at}` : ''} · {c.starters} starters · <span className={tone}>{label}</span>
                    </p>
                  </div>
                  <Link href={`/organizer/live/${c.id}${verifyOnly ? '?tab=signoff' : ''}`} className={GO}>{c.status === 'official' ? 'View' : verifyOnly ? 'Sign off' : 'Score'}</Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <EntryLinks me={me} />
    </>
  );
}

// Someone who scores and also takes entries gets a link per show for the entries.
function EntryLinks({ me }) {
  const shows = me.team.filter((t) => t.role === 'entries');
  if (!shows.length) return null;
  return (
    <p className="mt-10 text-[13px] text-muted">
      Entries: {shows.map((t, i) => <span key={t.event_id}>{i > 0 && ' · '}<Link className="underline decoration-line underline-offset-4 hover:text-white" href={`/organizer/shows/${t.event_id}?tab=entries`}>{t.event_name}</Link></span>)}
    </p>
  );
}
