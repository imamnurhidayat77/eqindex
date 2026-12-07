import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEntityJSON } from '../../../lib/api';
import { ordinal } from '../../../lib/eq';
import { CARD, H1, H2, LINK, NUM, SUB, TABLE, TABLEWRAP, TD, TH } from '../../../lib/tokens';
import { fmtRange, fmtDay } from '../../../lib/dates';
import ClassResults from '../../../components/ClassResults';
import { EventDifficultyTable } from '../../../components/EventTables';
import PhotoStrip from '../../../components/PhotoStrip';
import MediaDoorway from '../../../components/MediaDoorway';
import { bossEventUrl, bossPhotosUrl } from '../../../lib/bossmedia';
import Fern from '../../../components/Fern';
import Avatar from '../../../components/Avatar';
import EventWinners from '../../../components/EventWinners';
import { heightStats, seriesFlagLabel } from '../../../lib/event-highlights.mjs';

// Line drawing of a show jump (wings and rails) behind the event title.
function JumpArt() {
  return (
    <svg aria-hidden="true" viewBox="0 0 320 160" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      className="pointer-events-none absolute -right-6 top-6 hidden h-[180px] w-[360px] text-white/[0.06] md:block">
      <path d="M30 150V40l14-14v124M276 150V40l14-14v124" />
      <path d="M44 62h232M44 86h232M44 110h232" strokeWidth="6" />
      <path d="M44 62h46M136 62h46M228 62h48M90 86h46M182 86h46M44 110h46M136 110h46M228 110h48" stroke="rgb(216 181 94 / 0.5)" strokeWidth="6" />
      <path d="M10 150h300" />
    </svg>
  );
}

export const revalidate = 30;

const pct1 = (v) => `${Number(v).toFixed(1)}%`;

export async function generateMetadata(props) {
  const params = await props.params;
  const a = await getEntityJSON(`/events/${params.id}/analytics`).catch(() => null);
  return { title: a?.event?.name || 'Event' };
}

export default async function EventDetail(props) {
  const params = await props.params;
  const a = await getEntityJSON(`/events/${params.id}/analytics`);
  if (!a?.event) notFound();
  const e = a.event;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(params.id) && e.slug && e.slug !== params.id) {
    const { redirect } = await import('next/navigation');
    redirect(`/events/${e.slug}`);
  }
  const rounds = a.rounds;
  const maxH = Math.max(0, ...rounds.map((r) => Number(r.height_cm) || 0));
  const n = rounds.length;
  const clears = rounds.filter((r) => r.clear_round).length;
  const clearPct = n ? 100 * clears / n : 0;
  const avgF = n ? rounds.reduce((s, r) => s + Number(r.total_faults), 0) / n : 0;
  // Event toughness from raw clear rate (lower clear = tougher track).
  const grade = maxH >= 140 ? 'A-Grade Event' : maxH >= 130 ? 'B-Grade Event' : 'Club Event';
  const horsesN = new Set(rounds.map((r) => r.horse)).size;
  const ridersN = new Set(rounds.map((r) => r.rider)).size;

  const fmtDate = fmtRange(e.date_start, e.date_end);

  // Charts: rounds and clear rate per height, faults spread.
  const byHeight = heightStats(rounds);
  const maxRounds = Math.max(1, ...byHeight.map((b) => b.rounds));
  const fb = [
    ['Clear', rounds.filter((r) => Number(r.total_faults) === 0).length],
    ['1 to 4 faults', rounds.filter((r) => Number(r.total_faults) >= 1 && Number(r.total_faults) <= 4).length],
    ['5 to 8 faults', rounds.filter((r) => Number(r.total_faults) >= 5 && Number(r.total_faults) <= 8).length],
    ['9 or more faults', rounds.filter((r) => Number(r.total_faults) >= 9).length],
  ].map(([label, c]) => ({ label, p: n ? 100 * c / n : 0 }));

  // Top lists derived from rounds (saves 3 aggregate queries in the API).
  const grades = (r) => [(r.finish_place ?? 9999), Number(r.total_faults), (r.time_seconds ?? 9999)];
  const cmpR = (x, y) => grades(x)[0] - grades(y)[0] || grades(x)[1] - grades(y)[1] || grades(x)[2] - grades(y)[2];
  const seenHorse = new Set();
  const topHorses = [...rounds].sort(cmpR).filter((r) => {
    if (seenHorse.has(r.horse_id)) return false;
    seenHorse.add(r.horse_id);
    return true;
  }).slice(0, 5);
  const rAgg = {};
  for (const r of rounds) {
    const g = (rAgg[r.rider_id] ||= { rider_id: r.rider_id, rider: r.rider, rider_slug: r.rider_slug, starts: 0, clears: 0, faults: 0, horses: new Set() });
    g.starts++; g.faults += Number(r.total_faults);
    if (r.clear_round) g.clears++;
    g.horses.add(r.horse_id);
  }
  const topRiders = Object.values(rAgg).map((g) => ({
    ...g, horses_ridden: g.horses.size,
    clear_pct: 100 * g.clears / g.starts, avg_faults: g.faults / g.starts,
  })).sort((x, y) => y.clear_pct - x.clear_pct || x.avg_faults - y.avg_faults).slice(0, 5);
  // per-class result groups (accordion), sorted by placing, nulls last
  const byClass = {};
  for (const r of rounds) {
    const k = r.class_id || r.class_name;
    (byClass[k] ||= { class_id: r.class_id, name: r.class_name || 'Unnamed class', height_cm: r.height_cm, class_type: null, rounds: [] });
    byClass[k].rounds.push(r);
  }
  const classMeta = Object.fromEntries((a.classes || []).map((c) => [c.class_id, c]));
  const classOrder = Object.fromEntries((a.classes || []).map((c, i) => [c.class_id, i]));
  const groups = Object.values(byClass).map((g) => {
    const meta = (g.class_id && classMeta[g.class_id]) || {};
    for (const k of ['class_type', 'class_number', 'format', 'series_key', 'result_status', 'height_cm', 'arena_type', 'surface']) {
      if (g[k] === null || g[k] === undefined) g[k] = meta[k] ?? g[k];
    }
    if (!g.height_cm && meta.height_cm) g.height_cm = meta.height_cm;
    const rs = [...g.rounds].sort((x, y) => (x.finish_place ?? 9999) - (y.finish_place ?? 9999));
    return { ...g, rounds: rs, clears: rs.filter((r) => r.clear_round).length };
  }).sort((x, y) => (classOrder[x.class_id] ?? 999) - (classOrder[y.class_id] ?? 999));

  const stats = [
    ['Classes', a.classes.length], ['Rounds', n], ['Horses', horsesN], ['Riders', ridersN],
    ['Clear rate', `${clearPct.toFixed(0)}%`], ['Avg faults', avgF.toFixed(1)],
  ];
  const tags = [e.tier && e.tier !== 'No Series' ? `${e.tier} tier` : null, grade].filter(Boolean);

  return (
    <>
      <header className="relative mb-8 overflow-hidden rounded-2xl border border-line bg-card px-6 pb-6 pt-5 md:px-8 md:pb-7 md:pt-6">
        <JumpArt />
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <Link href="/events" className="text-muted no-underline hover:text-white"><span aria-hidden="true">←</span> Events</Link>
            {e.updated_at && <span className="text-faint">Updated {fmtDay(e.updated_at)}</span>}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {tags.map((t, i) => (
              <span key={t} className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${i === 0 && e.tier && e.tier !== 'No Series' ? 'bg-goldbg text-gold' : 'bg-card2 text-body'}`}>{t}</span>
            ))}
          </div>
          <h1 className="mt-3 max-w-[900px] font-display text-[30px] leading-[1.1] text-white md:text-[44px]">{e.name}</h1>
          <p className="mt-2 text-[15px] text-muted">{[fmtDate, e.venue, e.region].filter(Boolean).join(' · ')}</p>
          {(e.series_flags || []).length > 0 && (
            <p className="mt-4 max-w-[900px] text-[13px] text-muted">
              <span className="text-body">Series here: </span>{e.series_flags.map(seriesFlagLabel).join(', ')}
            </p>
          )}
          <dl className="mt-6 grid grid-cols-3 gap-y-4 border-t border-line pt-5 sm:grid-cols-6">
            {stats.map(([lbl, v]) => (
              <div key={lbl} className="min-w-0">
                <dt className="text-[12px] text-muted">{lbl}</dt>
                <dd className="mt-0.5 font-display text-[22px] tabular-nums text-white">{v}</dd>
              </div>
            ))}
          </dl>
          {(a.hidden?.hidden_classes > 0) && (
            <p className="mt-3 text-[12px] text-faint">
              {a.hidden.hidden_classes} class{a.hidden.hidden_classes === 1 ? '' : 'es'} ({a.hidden.hidden_rounds} rounds) left out of these numbers by an admin.
            </p>
          )}
        </div>
      </header>

      <h2 className={`${H2} mb-3`}>Winners</h2>
      <EventWinners groups={groups} />

      <h2 className={H2}>Class results</h2>
      <p className={SUB}>Top 3 of every class. Open one for all placings, faults and times.</p>
      <ClassResults groups={groups} />

      <h2 className={H2}>Class difficulty</h2>
      <p className={SUB}>Clear rate and average faults per class.</p>
      <section className={CARD}>
        <EventDifficultyTable rows={a.classes} />
      </section>

      <h2 className={H2}>Charts</h2>
      <p className={SUB}>Clear rates and faults across rounds.</p>
      <div className="grid grid-cols-1 items-start md:grid-cols-2 gap-6">
        <section className={CARD}>
          <h2 className={H2}>Rounds and clears by height</h2>
          <p className="mb-3 text-[13px] text-muted">Bar length is rounds jumped, gold is the share that went clear.</p>
          {byHeight.map((b) => (
            <div key={b.height_cm} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-[13px] tabular-nums">
              <span className="text-muted">{(b.height_cm / 100).toFixed(2)}m</span>
              <span className="relative h-2.5 rounded-full bg-line" aria-hidden="true">
                <span className="absolute inset-y-0 left-0 rounded-full bg-muted/50" style={{ width: `${(100 * b.rounds) / maxRounds}%` }}>
                  <span className="absolute inset-y-0 left-0 rounded-full bg-gold" style={{ width: `${b.clear_pct}%` }} />
                </span>
              </span>
              <span className="whitespace-nowrap text-right"><span className="text-white">{b.rounds}</span><span className="text-muted"> · {b.clear_pct.toFixed(0)}% clear</span></span>
            </div>
          ))}
        </section>
        <section className={CARD}>
          <h2 className={H2}>Faults per round</h2>
          {fb.map((x, i) => (
            <div className="my-3" key={x.label}>
              <div className="flex justify-between text-[13px] mb-1"><span className="text-muted">{x.label}</span><span className="font-medium tabular-nums">{x.p.toFixed(0)}%</span></div>
              <div className="bg-line rounded h-2"><div className={`h-2 rounded ${i === 0 ? 'bg-gold' : 'bg-muted'}`} style={{ width: `${x.p}%` }} /></div>
            </div>
          ))}
        </section>
      </div>

      <h2 className={H2}>Top horses</h2>
      <p className={SUB}>Best placed horses at this show, one round each.</p>
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>Rank</th><th className={TH}>Horse</th><th className={TH}>Rider</th><th className={TH}>Height</th><th className={`${TH} ${NUM}`}>Jump faults</th><th className={`${TH} ${NUM}`}>Time</th><th className={TH}>Placing</th></tr></thead>
          <tbody>
            {topHorses.map((h, i) => (
              <tr key={h.horse_id}>
                <td className={`${TD} tabular-nums ${i === 0 ? 'text-gold font-semibold' : 'text-muted'}`}>{i + 1}</td>
                <td className={TD}><span className="inline-flex items-center gap-2.5"><Avatar name={h.horse} kind="horse" size="sm" /><Link href={`/horses/${h.horse_slug || h.horse_id}`} className="text-white font-semibold">{h.horse}</Link></span><Fern kind="horse" id={h.horse_id} /></td>
                <td className={TD}>{h.rider_slug || h.rider_id ? <><Link className={LINK} href={`/riders/${h.rider_slug || h.rider_id}`}>{h.rider}</Link><Fern kind="rider" id={h.rider_id} /></> : h.rider}</td>
                <td className={TD}>{h.height_cm ? `${(Number(h.height_cm) / 100).toFixed(2)}m` : '–'}</td>
                <td className={`${TD} ${NUM} ${Number(h.jump_faults) === 0 ? '' : 'text-blood'}`}>{h.jump_faults}</td>
                <td className={`${TD} ${NUM}`}>{h.time_seconds === null ? '–' : `${h.time_seconds}s`}</td>
                <td className={TD}>{ordinal(h.finish_place)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <h2 className={H2}>Top riders</h2>
      <p className={SUB}>Riders with the highest clear rate at this show.</p>
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>Rank</th><th className={TH}>Rider</th><th className={`${TH} ${NUM}`}>Horses</th><th className={`${TH} ${NUM}`}>Rounds</th><th className={`${TH} ${NUM}`}>Clear %</th><th className={`${TH} ${NUM}`}>Avg faults</th></tr></thead>
          <tbody>
            {topRiders.map((r, i) => (
              <tr key={r.rider_id}>
                <td className={`${TD} tabular-nums ${i === 0 ? 'text-gold font-semibold' : 'text-muted'}`}>{i + 1}</td>
                <td className={TD}><span className="inline-flex items-center gap-2.5"><Avatar name={r.rider} size="sm" /><Link href={`/riders/${r.rider_slug || r.rider_id}`} className="text-white font-semibold">{r.rider}</Link></span><Fern kind="rider" id={r.rider_id} /></td>
                <td className={`${TD} ${NUM}`}>{r.horses_ridden}</td>
                <td className={`${TD} ${NUM}`}>{r.starts}</td>
                <td className={`${TD} ${NUM}`}>{pct1(r.clear_pct)}</td>
                <td className={`${TD} ${NUM}`}>{Number(r.avg_faults).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <PhotoStrip query={{ event_id: params.id, kind: 'photo' }} title="Event photos" moreHref={bossEventUrl(e.slug || e.id)} />

      <PhotoStrip query={{ event_id: params.id, kind: 'reel' }} title="Event reels" moreHref={bossPhotosUrl({ q: e.name, kind: 'reel' })} />

      <div className="mb-6">
        <MediaDoorway eventId={e.id} eventSlug={e.slug} eventName={e.name} />
      </div>

    </>
  );
}
