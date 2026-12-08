'use client';
// Organiser console home: the shows this person runs or works on, and the
// way into a new one (from scratch or a copy of a past show).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY } from '../../lib/admin-tokens';
import { H1 } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtRange } from '../../lib/dates';
import { ROLE_LABEL } from '../../lib/organizer.mjs';
import { StateTag, PRIMARY_LINK } from './bits';
import ScorerHome from './ScorerHome';
import EntriesHome from './EntriesHome';

export default function ShowsHome() {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [me, setMe] = useState(null);
  const [shows, setShows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([call(`${live.api}/me`), call(`${live.api}/shows`)])
      .then(([m, s]) => { setMe(m); setShows(s); })
      .catch((e) => { setErr(e.message); setShows([]); });
  }, []);
  const canCreate = me && (me.admin || me.organizer);
  // Scorers and verifiers get a scoring page, not the show list.
  const scoringOnly = me && !canCreate && me.team.some((t) => t.role === 'scorer' || t.role === 'verifier');
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = (shows || []).filter((s) => s.date_end >= today && s.state !== 'closed').reverse();
  const past = (shows || []).filter((s) => !(s.date_end >= today && s.state !== 'closed'));

  if (scoringOnly) return <ScorerHome me={me} />;
  const secretaryOf = me && !canCreate ? new Set(me.team.filter((t) => t.role === 'entries').map((t) => t.event_id)) : null;
  if (secretaryOf?.size && shows) return <EntriesHome shows={shows.filter((s) => secretaryOf.has(s.id))} />;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow">{me?.organizer?.name || (me?.admin ? 'EQEvents admin' : 'Show team')}</p>
          <h1 className={`mt-4 ${H1} text-white`}>Your shows.</h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">
            One place per show, from the first draft to the official results: build the programme, take entries,
            run the rings live and close the books.
          </p>
        </div>
        {canCreate && <Link href="/organizer/new" className={PRIMARY_LINK}>New show</Link>}
      </div>
      {err && <p role="alert" className="mt-6 text-[13px] text-blood">{err}</p>}
      <ShowList title="Coming up" rows={shows === null ? null : upcoming} empty={canCreate ? 'No shows coming up. Start one, or copy a past show.' : 'No shows coming up.'} />
      {past.length > 0 && <ShowList title="Past and closed" rows={past} />}
    </>
  );
}

function ShowList({ title, rows, empty }) {
  return (
    <section className="mt-12">
      <h2 className="eyebrow mb-4">{title}</h2>
      {rows === null && <div className={CARD}><p className={EMPTY}>Loading…</p></div>}
      {rows?.length === 0 && <div className={CARD}><p className={EMPTY}>{empty}</p></div>}
      {rows?.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => (
            <li key={s.id}>
              <Link href={`/organizer/shows/${s.id}`}
                className="group block h-full border border-line bg-card p-5 no-underline transition-colors duration-150 ease-out hover:border-faint/60">
                <div className="flex items-center justify-between gap-3">
                  <span className="eyebrow">{fmtRange(s.date_start, s.date_end)}</span>
                  <StateTag state={s.state} live={s.live_classes > 0} />
                </div>
                <p className="mt-3 font-display text-[22px] font-medium leading-tight text-white [letter-spacing:-0.03em] [overflow-wrap:anywhere]">{s.name}</p>
                <p className="mt-1 text-[13px] text-muted">{s.venue}</p>
                <p className="mt-4 text-[13px] text-muted tabular-nums">
                  {s.classes} {s.classes === 1 ? 'class' : 'classes'} · {s.paid_entries} paid {s.paid_entries === 1 ? 'entry' : 'entries'}
                  {s.roles?.length > 0 && <> · You: {s.roles.map((r) => ROLE_LABEL[r]).join(', ')}</>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
