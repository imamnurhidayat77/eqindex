import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEntityJSON } from '../../../lib/api';
import { ordinal } from '../../../lib/eq';
import { CARD, H1, H2, LINK, NUM, SUB, TABLE, TABLEWRAP, TD, TH } from '../../../lib/tokens';
import { fmtRange, fmtDay } from '../../../lib/dates';
import ClassResults from '../../../components/ClassResults';
import { EventDifficultyTable } from '../../../components/EventTables';
import { StatCard, StatGrid } from '../../../components/StatCard';
import PhotoStrip from '../../../components/PhotoStrip';
import MediaDoorway from '../../../components/MediaDoorway';
import { bossEventUrl, bossPhotosUrl } from '../../../lib/bossmedia';
import Fern from '../../../components/Fern';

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
  const strength = clearPct >= 50 ? 'Open field' : clearPct >= 35 ? 'Competitive field' : 'Elite field';
  const grade = maxH >= 140 ? 'A-Grade Event' : maxH >= 130 ? 'B-Grade Event' : 'Club Event';
  const horsesN = new Set(rounds.map((r) => r.horse)).size;
  const ridersN = new Set(rounds.map((r) => r.rider)).size;

  const fmtDate = fmtRange(e.date_start, e.date_end);

  // height + fault distributions
  const buckets = [[100, 110], [110, 120], [120, 130], [130, 140], [140, 999]];
  const hb = buckets.map(([lo, hi]) => {
    const rs = rounds.filter((r) => Number(r.height_cm) >= lo && Number(r.height_cm) < hi);
    return { label: hi >= 999 ? '1.40m and up' : `1.${String(lo).slice(1)}0 to 1.${String(hi).slice(1)}0m`, n: rs.length, p: rs.length ? 100 * rs.filter((r) => r.clear_round).length / rs.length : 0 };
  }).filter((b) => b.n > 0);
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

  return (
    <>
      <div className="flex items-start justify-between gap-4 mb-3.5">
        <div>
          <div className="mb-1 text-[12px] text-faint">
            <Link href="/events" className="text-muted hover:text-white">Events</Link>
          </div>
          <h1 className={H1}>{e.name}</h1>
          <p className={SUB}>{fmtDate}{e.venue ? ` · ${e.venue}` : ''}</p>
        </div>
        <div className="flex gap-2.5 items-center shrink-0 pt-1.5">
          {e.updated_at && <span className="text-muted text-xs">Updated {fmtDay(e.updated_at)}</span>}
        </div>
      </div>

      <section className={CARD}>
        <div className="flex items-center gap-2 mb-3">
          <h2 className={H2}>Details</h2>
          <div className="flex-1" />
          <span className="text-[13px] text-muted">{grade}</span>
        </div>
        <div className="flex gap-5 items-center">
          <div>
            <div className="text-muted text-xs">
              {e.region && <>Region: <b className="text-body">{e.region}, NZ</b>&nbsp;&nbsp;</>}
              {e.arena_type && <>Arena: <b className="text-body">{e.arena_type}</b>&nbsp;&nbsp;</>}
              {e.tier && <>Tier: <b className="text-body">{e.tier}</b></>}
            </div>
            {(e.series_flags || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {e.series_flags.map((f) => (
                  <span key={f} className="text-[11px] font-medium border border-line text-muted rounded-md px-2 py-0.5">{f}</span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <h2 className={H2}>At a glance</h2>
      {(a.hidden?.hidden_classes > 0) && (
        <p className="text-[12px] text-faint -mt-3 mb-6">
          {a.hidden.hidden_classes} class{a.hidden.hidden_classes === 1 ? '' : 'es'} ({a.hidden.hidden_rounds} rounds)
          left out of these numbers by an admin.
        </p>
      )}
      <StatGrid cols={7} className="mt-3">
        {[
          ['Classes', null, a.classes.length],
          ['Rounds', null, n],
          ['Horses', null, horsesN],
          ['Riders', null, ridersN],
          ['Clear rate', null, `${clearPct.toFixed(0)}%`],
          ['Avg faults', null, avgF.toFixed(1)],
          ['Clear rounds', null, clears],
        ].map(([lbl, delta, big]) => (
          <StatCard key={lbl} label={lbl} delta={delta} value={big} />
        ))}
      </StatGrid>

      <h2 className={H2}>Class results</h2>
      <p className={SUB}>Open a class to see placings, faults and times.</p>
      <ClassResults groups={groups} />

      <h2 className={H2}>Class difficulty</h2>
      <p className={SUB}>Clear rate and average faults per class.</p>
      <section className={CARD}>
        <EventDifficultyTable rows={a.classes} />
      </section>

      <h2 className={H2}>Charts</h2>
      <p className={SUB}>Clear rates and faults across rounds.</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className={CARD}>
          <h2 className={H2}>Clear rounds by height</h2>
          {hb.map((b) => (
            <div className="my-3" key={b.label}>
              <div className="flex justify-between text-[13px] mb-1"><span className="text-muted">{b.label}</span><span className="font-medium tabular-nums">{b.p.toFixed(0)}%</span></div>
              <div className="bg-line rounded h-2"><div className="h-2 rounded bg-muted" style={{ width: `${b.p}%` }} /></div>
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
                <td className={TD}><Link href={`/horses/${h.horse_slug || h.horse_id}`} className="text-white font-semibold">{h.horse}</Link><Fern kind="horse" id={h.horse_id} /></td>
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
                <td className={TD}><Link href={`/riders/${r.rider_slug || r.rider_id}`} className="text-white font-semibold">{r.rider}</Link><Fern kind="rider" id={r.rider_id} /></td>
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
