'use client';
// What a scorer or verifier sees first: their shows, then the classes of the chosen show
// (live ones on top), each one tap from the scoring form. No show building tools.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY } from '../../lib/admin-tokens';
import { FIELD } from '../AdminForm';
import { H1, BTN_PRIMARY } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay, fmtRange } from '../../lib/dates';
import { ROLE_LABEL, filterClasses } from '../../lib/organizer.mjs';

const STATUS = { live: ['Live', 'text-gold'], scheduled: ['To come', 'text-muted'], official: ['Signed off', 'text-moss'] };
const GO = `${BTN_PRIMARY} inline-flex h-11 items-center px-5 text-[14px] no-underline`;

export default function ScorerHome({ me }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [classes, setClasses] = useState(null);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  // The chosen show lives in ?show= so the browser back button returns to the list.
  const [showId, setShowId] = useState('');
  useEffect(() => {
    const read = () => setShowId(new URLSearchParams(window.location.search).get('show') || '');
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const pick = (id) => {
    window.history.pushState(null, '', id ? `?show=${id}` : window.location.pathname);
    setShowId(id);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    call(`${live.api}/classes`).then(setClasses).catch((e) => { setErr(e.message); setClasses([]); });
  }, []);
  // Per show: a verifier who does not score goes straight to the sign-off step.
  const rolesAt = (eventId) => new Set(me.team.filter((t) => t.event_id === eventId).map((t) => t.role));
  const roles = [...new Set(me.team.filter((t) => t.role === 'scorer' || t.role === 'verifier').map((t) => ROLE_LABEL[t.role]))].join(' and ');
  const shows = useMemo(() => {
    const byShow = new Map();
    for (const c of classes || []) {
      const s = byShow.get(c.event_id) || { id: c.event_id, name: c.event_name, first: c.class_date, last: c.class_date, count: 0, live: 0 };
      s.first = c.class_date < s.first ? c.class_date : s.first;
      s.last = c.class_date > s.last ? c.class_date : s.last;
      s.count += 1;
      if (c.status === 'live') s.live += 1;
      byShow.set(c.event_id, s);
    }
    return [...byShow.values()].sort((a, b) => b.live - a.live || a.first.localeCompare(b.first));
  }, [classes]);
  const show = shows.find((s) => s.id === showId);
  const days = useMemo(() => {
    const open = filterClasses(classes, query, status).filter((c) => c.event_id === showId).filter((c) => c.status !== 'official' || c.class_date >= new Date().toISOString().slice(0, 10));
    const byDay = new Map();
    for (const c of open) (byDay.get(c.class_date) || byDay.set(c.class_date, []).get(c.class_date)).push(c);
    // Nearest day first, live classes first within a day, then by start time.
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => [
      day, list.sort((a, b) => (b.status === 'live') - (a.status === 'live') || (a.starts_at || '').localeCompare(b.starts_at || '')),
    ]);
  }, [classes, showId, query, status]);

  return (
    <>
      <p className="eyebrow">{roles}</p>
      {show && <button type="button" onClick={() => pick('')} className="mt-4 text-[13px] text-muted hover:text-white">← All shows</button>}
      <h1 className={`mt-4 ${H1} text-white [overflow-wrap:anywhere]`}>{show ? show.name : 'Your shows.'}</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">{show ? 'Pick a class to score riders and jump-offs. Live classes are on top.' : 'Pick the show you are working at.'}</p>
      {show && rolesAt(show.id).has('scorer') && (
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href={`/organizer/shows/${show.id}/ring`} className={GO}>Open Ring mode</Link>
          <span className="text-[13px] text-muted">One screen for the ring: who is on course, big score buttons, running late or early.</span>
        </div>
      )}
      {err && <p role="alert" className="mt-6 text-[13px] text-blood">{err}</p>}
      {classes === null && <div className={`${CARD} mt-8`}><p className={EMPTY}>Loading…</p></div>}
      {classes && shows.length === 0 && <div className={`${CARD} mt-8`}><p className={EMPTY}>No classes to score yet.</p></div>}
      {classes && !show && shows.length > 0 && (
        <ul className="mt-8 grid gap-3">
          {shows.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => pick(s.id)} className={`${CARD} !mb-0 flex w-full items-center justify-between gap-4 text-left transition-colors duration-150 hover:border-white`}>
                <span className="min-w-0">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{s.name}</span>
                  <span className="mt-1 block text-[13px] text-muted">{fmtRange(s.first, s.last)} · {s.count} {s.count === 1 ? 'class' : 'classes'}{s.live ? <> · <span className="text-gold">{s.live} live</span></> : null}</span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-muted">→</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {show && (
        <div className="mt-8 flex flex-wrap gap-3">
          <input className={`${FIELD} w-full max-w-md`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search class number, name or ring" aria-label="Search classes" />
          <select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All classes</option>
            <option value="live">Live</option>
            <option value="scheduled">To come</option>
            <option value="official">Signed off</option>
          </select>
        </div>
      )}
      {show && days.length === 0 && <div className={`${CARD} mt-8`}><p className={EMPTY}>{query || status ? 'No classes match your search.' : 'No classes to score in this show.'}</p></div>}
      {show && days.map(([day, list]) => (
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
                      {[c.ring, c.starts_at].filter(Boolean).join(' · ')}{c.ring || c.starts_at ? ' · ' : ''}{c.starters} starters · <span className={tone}>{label}</span>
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
