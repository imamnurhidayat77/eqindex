'use client';
// Public live page for one class: who is on course, who is next with their
// estimated start time, and the provisional placings. Polls the API every
// few seconds while the tab is visible. Once the class is signed off the
// page says Official and stops polling.
import Link from 'next/link';
import ShowNotices from '../../../components/ShowNotices';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, H1, H2, INP } from '../../../lib/tokens';
import { fmtDay } from '../../../lib/dates';
import { POLL_MS, SECOND_ROUND, delayText, matchesRider, ringLabel } from '../../../lib/live.mjs';
import { PlacingsTable, Score } from '../../../components/LiveBits';
import { FollowStar } from '../../../components/Following';
import { logoSrc } from '../../../lib/sponsors.mjs';
import { hrefFor } from '../../../lib/products';

const clock = (v) => (v ? new Date(v).toLocaleTimeString('en-NZ', { timeZone: 'Pacific/Auckland', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');

export default function LiveClass() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading'); // loading | ok | stale | missing
  const [find, setFind] = useState('');
  useEffect(() => {
    let stop = false;
    let timer = null;
    async function tick() {
      if (document.visibilityState === 'visible') {
        try {
          const r = await fetch(`${API}/live/classes/${id}`, { cache: 'no-store' });
          if (r.status === 404) { if (!stop) setState('missing'); return; }
          if (!r.ok) throw new Error(String(r.status));
          const d = (await r.json()).data;
          if (stop) return;
          setData(d); setState('ok');
          if (d.class.status === 'official') return;
        } catch {
          if (!stop) setState((s) => (s === 'loading' ? 'loading' : 'stale'));
        }
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    }
    tick();
    const wake = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); tick(); } };
    document.addEventListener('visibilitychange', wake);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, [id]);

  if (state === 'missing') {
    return (
      <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
        <section className={CARD}><p className="text-[14px] text-muted">This live class does not exist. <Link className="underline" href="/live">See all live classes</Link></p></section>
      </main>
    );
  }
  if (!data) return <main className="max-w-shell mx-auto px-4 md:px-7 py-8"><p className="text-[13px] text-muted">{state === 'stale' ? 'Live results could not be loaded. Retrying…' : 'Loading…'}</p></main>;

  const c = data.class;
  const official = c.status === 'official';
  const second = SECOND_ROUND[c.format];
  const toGo = data.rows.filter((r) => r.state === 'to_go' && r.entry_id !== data.current?.entry_id && matchesRider(r, find)).sort((a, b) => a.start_order - b.start_order);
  const placed = data.rows.filter((r) => matchesRider(r, find));
  const SEARCH_FROM = 8; // show "Find a rider" once the class is long enough to need it
  const scratched = data.rows.filter((r) => r.state === 'scratched');
  return (
    <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
      <Link href="/live" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← Live results</Link>
      <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{data.event.name} · {fmtDay(c.class_date)} · <span className="font-semibold text-gold">{ringLabel(c.ring)}</span></p>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{c.name}</h1>
      {data.sponsor && <ClassSponsorLine s={data.sponsor} />}
      <ShowNotices notices={data.notices} />

      <div role="status" className={`mb-6 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-[14px] ${official ? 'border-moss/40 bg-greenbg' : c.status === 'live' ? 'border-blood/40 bg-redbg' : 'border-line bg-card'}`}>
        <b className={official ? 'text-moss' : c.status === 'live' ? 'text-blood' : 'text-body'}>
          {official ? 'COMPLETED' : c.status === 'live' ? 'LIVE' : `COMING SOON${c.starts_at ? ` · first rider ${c.starts_at}` : ''}`}
        </b>
        <span className="text-muted">
          {official ? <>Results signed off by the officials. <Link className="underline decoration-line underline-offset-4" href={hrefFor(`/events/${data.event.slug || data.event.id}`)}>Event results</Link></> : 'Placings can change until the class is signed off.'}
          {!official && c.starts_at && c.delay_minutes ? ` ${delayText(c.delay_minutes)}.` : ''}
        </span>
        <span className="text-[12px] text-faint tabular-nums sm:ml-auto">
          {state === 'stale' ? `Connection lost, last update ${clock(data.last_update)}` : `Updated ${clock(data.last_update)}`}
        </span>
      </div>

      {!official && (data.current || data.on_deck.length > 0) && (
        <div className="mb-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className={`${CARD} !mb-0 ${data.current ? "!border-gold/40" : ""}`} aria-label="On course">
            <h2 className="mb-2 flex items-center gap-2 text-[12px] uppercase tracking-wide text-faint">
              {data.current && <span className="inline-block h-2 w-2 rounded-full bg-moss" aria-hidden="true" />}On course
            </h2>
            {data.current ? (
              <>
                <p className="font-display text-[30px] font-semibold leading-tight text-white [overflow-wrap:anywhere]">{data.current.rider_name}</p>
                <p className="text-[15px] text-muted [overflow-wrap:anywhere]">{data.current.horse_name} · No. {data.current.start_order}</p>
                {data.current.r1 && <p className="mt-2 text-[14px]">Round 1: <Score s={data.current.r1} />{data.current.r2 && <> · {second}: <Score s={data.current.r2} /></>}</p>}
              </>
            ) : <p className="text-muted">Waiting for the next rider.</p>}
          </section>
          <section className={`${CARD} !mb-0`} aria-label="Next up">
            <h2 className="text-[12px] uppercase tracking-wide text-faint mb-1">Next up</h2>
            {data.on_deck.length ? (
              <ol className="space-y-1.5">
                {data.on_deck.map((r) => (
                  <li key={r.entry_id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]"><b>{r.rider_name}</b> <span className="text-muted">· {r.horse_name}</span></span>
                    {r.est_time && <span className="shrink-0 text-[13px] tabular-nums text-muted">~{r.est_time}</span>}
                  </li>
                ))}
              </ol>
            ) : <p className="text-muted">Last rider of the round.</p>}
          </section>
        </div>
      )}

      {data.rows.length > SEARCH_FROM && (
        <div className="mb-4">
          <label htmlFor="find-rider" className="sr-only">Find a rider or horse</label>
          <input id="find-rider" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a rider or horse"
            autoComplete="off" className={`${INP} h-11 w-full text-[15px] sm:max-w-sm`} />
        </div>
      )}

      <section className={CARD}>
        <h2 className={`${H2} mb-3`}>{official ? 'Results' : 'Provisional placings'}</h2>
        {find && !placed.some((r) => r.state === 'placed' || r.state === 'not_placed') && toGo.length === 0
          ? <p className="py-6 text-center text-[13px] text-muted">No rider or horse matches “{find}”.</p>
          : <PlacingsTable rows={placed} format={c.format} secondLabel={second} nameExtra={(r) => <FollowStar name={r.rider_name} />} />}
      </section>

      {!official && toGo.length > 0 && (
        <section className={CARD}>
          <h2 className={H2}>Still to go ({toGo.length})</h2>
          <p className="mb-3 text-[13px] text-muted">Estimated start times, NZ time. They move if the class runs late.</p>
          <ol className="divide-y divide-rowline">
            {toGo.map((r) => (
              <li key={r.entry_id} className="flex items-baseline gap-3 py-2">
                <span className="w-7 shrink-0 text-right text-[13px] tabular-nums text-faint">{r.start_order}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b>{r.rider_name}</b><FollowStar name={r.rider_name} /> <span className="text-muted">· {r.horse_name}</span></span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted">{r.est_time ? `~${r.est_time}` : ''}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {scratched.length > 0 && <p className="text-[13px] text-faint">Scratched: {scratched.map((r) => r.rider_name).join(', ')}</p>}
    </main>
  );
}

// "presented by" line with the sponsor's logo, under the class name.
function ClassSponsorLine({ s }) {
  const src = logoSrc(s.logo_url);
  const body = (
    <span className="inline-flex items-center gap-3 text-[13px] text-muted">
      {src && <span className="flex h-9 w-20 items-center justify-center bg-white p-1"><img src={src} alt="" className="h-full w-full object-contain" /></span>}
      <span>presented by <span className="text-body">{s.name}</span></span>
    </span>
  );
  return <p className="mb-3 mt-1">{s.link_url ? <a href={s.link_url} target="_blank" rel="noopener noreferrer sponsored" className="no-underline hover:text-white">{body}</a> : body}</p>;
}
