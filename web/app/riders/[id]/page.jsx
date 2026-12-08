import Link from 'next/link';
import Avatar from '../../../components/Avatar';
import SeasonTimeline from '../../../components/SeasonTimeline';
import { notFound } from 'next/navigation';
import { getJSON, getEntityJSON } from '../../../lib/api';
import { projectForm, recommendHeight, suggestPartners } from '../../../lib/forecast';
import { statusBadge } from '../../../lib/tokens';
import WatchButton from '../../../components/WatchButton';
import { RiderSeasonChart, RiderMiniTrend } from '../../../components/rider-profile-charts';
import SurfaceSplits from '../../../components/SurfaceSplits';
import ExportCsv from '../../../components/ExportCsv';
import HistoryTable from '../../../components/HistoryTable';
import PhotoStrip from '../../../components/PhotoStrip';
import MediaDoorway from '../../../components/MediaDoorway';
import { bossPhotosUrl } from '../../../lib/bossmedia';
import { EmptyState, TableEmpty } from '../../../components/EmptyState';
import { StatCard, StatGrid } from '../../../components/StatCard';
import TalentFern from '../../../components/TalentFern';
import { talentFor } from '../../../lib/talent';
import { roundDivisionKey, roundTally, summaryDivisions } from '../../../lib/divisions.mjs';
import { BOARD_LIMIT } from '../../../lib/unranked-matches.mjs';
import SeasonPicker from '../../../components/SeasonPicker';
import SeriesPositions from '../../../components/SeriesPositions';
import RatingBreakdown from '../../../components/RatingBreakdown';
import { ALL_SEASONS, loadSeasonProfile, profileSeriesKeys, seasonStats, seriesPositions } from '../../../lib/profile-season.mjs';

export const revalidate = 30;

const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : Number(v));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Real medal: ribbon straps + medallion, tinted by division colour.
// Elite gets a gold outer ring + glow. No text — division comes from tooltip.
const shade = (hex, amt) => {
  const n = String(hex || '#888888').replace('#', '');
  const full = n.length === 3 ? n.split('').map((c) => c + c).join('') : n;
  const digits = parseInt(full, 16) || 0x888888;
  const cl = (v) => Math.max(0, Math.min(255, v));
  const rr = cl((digits >> 16) + amt), gg = cl(((digits >> 8) & 255) + amt), bb = cl((digits & 255) + amt);
  return `#${((rr << 16) | (gg << 8) | bb).toString(16).padStart(6, '0')}`;
};
const MedalIcon = ({ color, elite, label, detail }) => {
  const c = color || '#888888';
  return (
    <span tabIndex={0} role="img" aria-label={elite ? `Elite ${label} Medal — ${detail}` : `${label} Medal — ${detail}`} className="group relative inline-block leading-none cursor-default rounded focus:outline-none">
      <svg width="24" height="32" viewBox="0 0 24 32" aria-hidden="true">
        <polygon points="7,0 11.5,0 10,12 5.5,12" fill={shade(c, -45)} />
        <polygon points="13,0 17.5,0 19,12 14.5,12" fill={shade(c, -45)} />
        <polygon points="11.5,0 13,0 12.6,12 11.9,12" fill={shade(c, -70)} />
        <circle cx="12" cy="13.5" r="2" fill="none" stroke={elite ? '#FFD700' : shade(c, -40)} strokeWidth="1.6" />
        {elite && <circle cx="12" cy="23.5" r="8.6" fill="none" stroke="#FFD700" strokeWidth="1.6" />}
        <circle cx="12" cy="23.5" r="7.5" fill={c} />
        <circle cx="12" cy="23.5" r="5" fill={shade(c, 35)} opacity="0.55" />
        <circle cx="10" cy="21.5" r="1.6" fill="#ffffff" opacity="0.5" />
      </svg>
      <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-card2 px-2.5 py-1.5 text-center opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100">
        <span className="block text-[12px] font-semibold text-white">{elite ? `Elite ${label} Medal` : `${label} Medal`}</span>
        <span className="block text-[11px] text-muted">{detail}</span>
      </span>
    </span>
  );
};

// Jump range label, e.g. Bronze (1.20–1.30m).
const divRange = (d) => {
  const lo = d.min === null || d.min === undefined ? null : Number(d.min);
  const hi = d.max === null || d.max === undefined ? null : Number(d.max);
  if (lo === null && hi === null) return '';
  if (lo === null) return `up to ${(hi / 100).toFixed(2)}m`;
  if (hi === null) return `${(lo / 100).toFixed(2)}m+`;
  return `${(lo / 100).toFixed(2)}–${(hi / 100).toFixed(2)}m`;
};

function trendStatus(clearPct) {
  const c = num(clearPct);
  if (c >= 80) return ['Elite Peak', 'text-gold'];
  if (c >= 65) return ['Optimal', 'text-info'];
  if (c >= 55) return ['Improving', 'text-mint'];
  return ['Stable', 'text-muted'];
}

function groupBest(rows, keyFn, labelFn) {
  const g = {};
  for (const r of rows) {
    const k = keyFn(r);
    if (!k) continue;
    (g[k] ||= { rounds: 0, clears: 0, faults: 0, wins: 0, label: labelFn(r, k) });
    g[k].rounds += 1;
    if (r.clear_round) g[k].clears += 1;
    g[k].faults += num(r.total_faults);
    if (Number(r.finish_place) === 1) g[k].wins += 1;
  }
  const arr = Object.entries(g).map(([k, v]) => ({ key: k, ...v, clear: v.rounds ? (100 * v.clears) / v.rounds : 0, avg: v.rounds ? v.faults / v.rounds : 0 }));
  arr.sort((a, b) => b.clear - a.clear || b.rounds - a.rounds);
  return arr;
}

export async function generateMetadata(props) {
  const params = await props.params;
  const p = await getJSON(`/riders/${params.id}`).catch(() => null);
  return { title: p?.data?.name || 'Rider' };
}

export default async function RiderProfile(props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const seasonList = await getJSON('/seasons').catch(() => ({ data: [] }));
  const currentSeason = (seasonList.data || []).find((x) => x.is_current)?.key;
  const [p, allRiders, allHorses, heightStats, splits, mbBoard, fg, scoring, talent] = await Promise.all([
    loadSeasonProfile((season) => getEntityJSON(`/riders/${params.id}${season ? `?season=${season}` : ''}`), searchParams?.season, currentSeason),
    getJSON('/rankings/riders?limit=100').catch(() => ({ data: [] })),
    getJSON('/rankings/horses?limit=100').catch(() => ({ data: [] })),
    getJSON('/height-stats?limit=200').catch(() => ({ data: [] })),
    getJSON(`/riders/${params.id}/splits`).catch(() => ({ data: [] })),
    getJSON(`/rankings/modelb/riders?limit=${BOARD_LIMIT}&rider_id=${encodeURIComponent(params.id)}`).catch(() => ({ data: [] })),
    getJSON(`/formguide/rider/${params.id}`).catch(() => null),
    getJSON('/scoring/active').catch(() => null),
    getJSON('/talent-squads').catch(() => null),
  ]);
  const divisions = summaryDivisions(scoring?.data?.params?.divisions);
  if (!p?.data) notFound();
  const { data: r, history = [], partnerships = [], season: seasonKey, seasons } = p;
  const bySeason = seasonKey !== ALL_SEASONS;
  const seasonLabel = bySeason ? seasons.find((x) => x.key === seasonKey)?.label || seasonKey : 'All seasons';
  // A picked season counts its own rounds; All seasons keeps the career totals.
  const s = bySeason ? seasonStats(history) : p.stats;
  const esnz = scoring?.data?.params?.esnz || null;
  const seriesKeys = bySeason ? profileSeriesKeys(history) : [];
  const seriesDetails = await Promise.all(seriesKeys.map((k) =>
    getJSON(`/series/${encodeURIComponent(k)}/detail?season=${seasonKey}`).catch(() => null)));
  const positions = seriesKeys.flatMap((k, i) => {
    const d = seriesDetails[i]?.data;
    if (!d) return [];
    return seriesPositions({ seriesKey: k, standings: d.standings, profile: 'rider', id: r.id, history })
      .map((x) => ({ ...x, seriesName: d.info?.display_name || k, held: (d.rounds || []).length }));
  });
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(params.id) && r.slug && r.slug !== params.id) {
    const { redirect } = await import('next/navigation');
    redirect(`/riders/${r.slug}`);
  }
  const regional = await getJSON(`/rankings/riders?limit=100&region=${encodeURIComponent(r.region || '')}`).catch(() => ({ data: [] }));

  const starts = num(s?.starts ?? history.length);
  const clearPct = num(s?.clear_pct ?? 0);
  const avgFaults = num(s?.avg_faults ?? 0);
  const wins = num(s?.wins ?? history.filter((x) => Number(x.finish_place) === 1).length);
  const top10 = history.filter((x) => Number(x.finish_place) >= 1 && Number(x.finish_place) <= 10).length;
  const horsesRidden = num(s?.horses_ridden ?? new Set(history.map((x) => x.horse_id || x.horse)).size);
  const eventsEntered = new Set(history.map((x) => x.event_id || x.event_name)).size;
  const mbRow = (mbBoard.data || []).find((x) => x.rider_id === r.id || x.rider_id === params.id);
  const riderRating = mbRow ? Number(mbRow.best12) : null;
  // Same # as the Riders list (best-12 board), shown only once the rider is
  // eligible (20-round form window full).
  const boardRank = mbRow?.eligible ? mbRow.board_rank ?? null : null;
  const formEligible = fg?.data?.eligible ?? null;
  const formMin = fg?.data?.window?.min_n ?? 20;
  const formRounds = mbRow ? Number(mbRow.rounds) || 0 : 0;
  const roundsNeeded = fg?.data && !formEligible && riderRating !== null ? Math.max(0, formMin - formRounds) : 0;

  // ---- ranks (by clear rate) ----
  const ranked = (allRiders.data || [])
    .map((x) => ({ ...x }))
    .sort((a, b) => Number(b.clear_pct) - Number(a.clear_pct));
  const natRank = ranked.findIndex((x) => x.rider_id === params.id) + 1 || '—';
  const rankedRegional = (regional.data || [])
    .map((x) => ({ ...x }))
    .sort((a, b) => Number(b.clear_pct) - Number(a.clear_pct));
  const regionRank = rankedRegional.findIndex((x) => x.rider_id === params.id) + 1 || '—';
  const hiHeights = [...history].filter((x) => num(x.height_cm) >= 130);
  const hiClear = hiHeights.length ? (100 * hiHeights.filter((x) => x.clear_round).length) / hiHeights.length : 0;

  // ---- monthly / season trend from history ----
  const byMonth = {};
  for (const x of history) {
    if (!x.class_date) continue;
    const d = new Date(x.class_date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    (byMonth[key] ||= { key, label: MONTHS[d.getMonth()], year: d.getFullYear(), rounds: 0, clears: 0, faults: 0 });
    byMonth[key].rounds += 1;
    if (x.clear_round) byMonth[key].clears += 1;
    byMonth[key].faults += num(x.total_faults);
  }
  const monthly = Object.values(byMonth)
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((m) => {
      const clear = m.rounds ? (100 * m.clears) / m.rounds : 0;
      const avg = m.rounds ? m.faults / m.rounds : 0;
      return { label: m.label, clear, faults: avg, starts: m.rounds };
    });
  const byYear = {};
  for (const x of history) {
    if (!x.class_date) continue;
    const y = new Date(x.class_date).getFullYear();
    (byYear[y] ||= { label: String(y), rounds: 0, clears: 0, faults: 0 });
    byYear[y].rounds += 1;
    if (x.clear_round) byYear[y].clears += 1;
    byYear[y].faults += num(x.total_faults);
  }
  const season = Object.values(byYear)
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((m) => {
      const clear = m.rounds ? (100 * m.clears) / m.rounds : 0;
      const avg = m.rounds ? m.faults / m.rounds : 0;
      return { ...m, clear, faults: avg };
    });

  const markers = [
    { label: 'Total rounds', value: String(starts) },
    { label: 'Events entered', value: String(eventsEntered) },
    { label: 'Horses ridden', value: String(horsesRidden) },
    { label: 'Clear rate', value: `${Math.round(clearPct)}%` },
    { label: 'Avg faults', value: avgFaults.toFixed(2) },
    { label: 'Wins', value: String(wins) },
    { label: 'Top 10 finishes', value: String(top10) },
  ];

  // ---- partnerships ----
  const parts = [...partnerships].sort((a, b) => num(b.rounds_together) - num(a.rounds_together));
  const best = parts[0];

  // ---- divisions (same engine as horse profile) ----
  // World Cup classes count as Gold at any height.
  const divOf = (x) => roundDivisionKey(x, divisions);
  const divSummary = divisions
    .map((d) => {
      const rs = history.filter((x) => divOf(x) === d.key);
      // Jump-off / round 2 counts as its own round, so a double clear is 2 clears.
      const { rounds, clears } = rs.reduce((t, x) => {
        const one = roundTally(x);
        return { rounds: t.rounds + one.rounds, clears: t.clears + one.clears };
      }, { rounds: 0, clears: 0 });
      const faults = rs.reduce((t, x) => t + num(x.total_faults), 0);
      return { ...d, rounds, clears, faults, pct: rounds ? (100 * clears) / rounds : 0 };
    })
    .filter((d) => d.rounds > 0);
  const earnedBadges = divSummary
    .map((d) => ({ ...d, elite: d.clears >= 10 && d.faults <= 12 }))
    .filter((d) => d.clears >= 3 || d.elite);
  const divTotals = divSummary.reduce(
    (t, d) => ({ rounds: t.rounds + d.rounds, clears: t.clears + d.clears }),
    { rounds: 0, clears: 0 });


  // ---- where performs best ----
  const byHeight = groupBest(history, (x) => (x.height_cm ? `${(num(x.height_cm) / 100).toFixed(2)}m` : null), (x, k) => k);
  const byVenue = groupBest(history, (x) => x.event_name, (x) => x.event_name);
  const byLevel = groupBest(history, (x) => x.class_name, (x) => x.class_name);
  const bestVenueWins = [...byVenue].sort((a, b) => b.wins - a.wins || b.clear - a.clear)[0];

  // ---- forecast + recommendations ----
  const forecast = projectForm(monthly);
  const riderBands = byHeight.map((b) => ({
    label: b.key, cm: Math.round(parseFloat(b.key) * 100),
    rounds: b.rounds, clear: b.clear,
  }));
  const heightRec = recommendHeight(riderBands);
  const riderBestCm = riderBands.sort((a, b) => b.rounds - a.rounds)[0]?.cm || null;
  const riddenIds = new Set(history.map((x) => x.horse_id).filter(Boolean));
  const perHorseBest = {};
  for (const x of (heightStats.data || [])) {
    const k = x.horse_id;
    if (!perHorseBest[k] || num(x.clear_pct) > num(perHorseBest[k].clear_pct)) perHorseBest[k] = x;
  }
  const suggestions = suggestPartners({
    riddenIds: [...riddenIds],
    riderBestCm,
    horses: (allHorses.data || []).map((x) => ({
      id: x.horse_id, name: x.horse,
      clear: Number(x.clear_pct),
      bestCm: perHorseBest[x.horse_id] ? num(perHorseBest[x.horse_id].height_cm) : null,
      starts: num(x.starts),
    })),
  });

  return (
    <div className="text-[14px] text-body">
      {/* breadcrumb + title */}
      <div className="mb-1 text-[12px] text-faint">
        <Link href="/riders" className="text-muted hover:text-white">Riders</Link>
        <span className="mx-1.5">/</span>
        <span className="text-body">{r.name}</span>
      </div>
      {/* hero */}
      <div className="mb-6">
        <section className="rounded-2xl border border-line bg-card p-6 md:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 gap-5">
            <Avatar name={r.name} kind="rider" size="xl" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-muted">Rider</div>
              <h1 className="mt-1 flex items-center gap-2 font-display text-[30px] font-semibold leading-[1.1] [letter-spacing:-0.04em] text-white [overflow-wrap:anywhere] md:text-[40px]"><span className="min-w-0">{r.name}</span><TalentFern level={talentFor(talent, 'rider', r.id)} season={talent?.season} size={22} /></h1>
              {!!earnedBadges.length && (
                <div className="mt-2.5 flex flex-wrap gap-2" role="img" aria-label={`Division medals: ${earnedBadges.map((d) => d.label).join(', ')}`}>
                  {earnedBadges.map((d) => (
                    <MedalIcon key={d.key} color={d.color} elite={d.elite} label={d.label}
                      detail={d.elite
                        ? `${d.clears} clears · ${d.faults.toFixed(0)} faults`
                        : `${d.clears} clears`} />
                  ))}
                </div>
              )}
              <div className="mt-2"><WatchButton entityType="rider" entityId={params.id} /></div>
            </div>
            </div>
            <RatingBreakdown kind="rider" id={r.id} rating={riderRating} rank={boardRank} eligible={formEligible}
              roundsNeeded={roundsNeeded} minRounds={formMin} listName="Riders" />
          </div>
        </section>
      </div>

      <SeasonPicker seasons={seasons} value={seasonKey} />

      {/* markers */}
      <h2 className="text-[15px] font-semibold">{bySeason ? 'Season summary' : 'Career summary'}</h2>
      <StatGrid cols={7} className="mt-3">
        {markers.map((m) => (
          <StatCard
            key={m.label}
            label={m.label}
            value={m.value}
            compact
          />
        ))}
      </StatGrid>

      {!!divSummary.length && (
        <>
          <h2 className="text-[15px] font-semibold">Division summary</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">Rounds and clears per division {bySeason ? `in ${seasonLabel}` : 'across the recent record'}. A jump-off or second round counts as its own round.</p>
          <section className="mb-6 rounded-lg border border-line bg-card p-4">
            <div className="m-cards overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead><tr className="text-left text-[13px] text-muted [&>th]:font-medium">
                <th className="border-b border-line px-3 py-2.5 font-semibold"></th>
                {divSummary.map((d) => (
                  <th key={d.key} className="border-b border-line px-3 py-2.5 font-semibold text-right">
                    <span className="inline-flex items-center gap-1.5 justify-end">
                      <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: d.color || '#888' }} />
                      {d.label}
                    </span>
                    {divRange(d) && <span className="block text-[11px] font-normal text-faint">{divRange(d)}</span>}
                  </th>
                ))}
                <th className="border-b border-line px-3 py-2.5 font-semibold text-right">Total</th>
              </tr></thead>
              <tbody>
                <tr className="border-b border-line/50 hover:bg-white/[0.02]">
                  <td className="px-3 py-2.5 text-muted">Rounds</td>
                  {divSummary.map((d) => (
                    <td key={d.key} className="px-3 py-2.5 text-right text-muted">{d.rounds}</td>
                  ))}
                  <td className="px-3 py-2.5 text-right"><b>{divTotals.rounds}</b></td>
                </tr>
                <tr className="border-b border-line/50 hover:bg-white/[0.02]">
                  <td className="px-3 py-2.5 text-muted">Clear</td>
                  {divSummary.map((d) => (
                    <td key={d.key} className="px-3 py-2.5 text-right text-muted">{d.clears}</td>
                  ))}
                  <td className="px-3 py-2.5 text-right"><b>{divTotals.clears}</b></td>
                </tr>
                <tr className="hover:bg-white/[0.02]">
                  <td className="px-3 py-2.5 text-muted">Clear %</td>
                  {divSummary.map((d) => (
                    <td key={d.key} className="px-3 py-2.5 text-right tabular-nums">{d.pct.toFixed(1)}%</td>
                  ))}
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                    {divTotals.rounds ? `${((100 * divTotals.clears) / divTotals.rounds).toFixed(1)}%` : '–'}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </section>
        </>
      )}

      {!!positions.length && (
        <>
          <h2 className="text-[15px] font-semibold">Series standings</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">Places in this season's series. Open one to see every round and how the points add up.</p>
          <section className="mb-6">
            <SeriesPositions positions={positions} season={seasonKey} seasonLabel={seasonLabel} esnz={esnz} />
          </section>
        </>
      )}

      <h2 className="text-[15px] font-semibold">Season timeline</h2>
      <p className="mb-3 mt-0.5 text-[13px] text-muted">Recent rounds on every horse, oldest to newest. Hover or tap a round to see the show, class and horse.</p>
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        <SeasonTimeline history={history} partnerKey="horse" partnerTitle="Horse" />
      </section>

      {/* competition history */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Competition history</h2>
        <ExportCsv rows={history} filename={`${r.name}-record.csv`} />
      </div>
      <p className="mb-3 mt-0.5 text-[13px] text-muted">{bySeason ? `Every round in ${seasonLabel}, newest first.` : 'Recent rounds, newest first.'}</p>
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        <HistoryTable rows={history} mode="rider" />
      </section>

      <PhotoStrip query={{ rider_id: r.id, kind: 'photo' }} title="Photos" moreHref={bossPhotosUrl({ q: r.name, kind: 'photo' })} />

      <PhotoStrip query={{ rider_id: r.id, kind: 'reel' }} title="Reels" moreHref={bossPhotosUrl({ q: r.name, kind: 'reel' })} />

      <div className="mt-6">
        <MediaDoorway riderId={r.id} riderSlug={r.slug} riderName={r.name} />
      </div>

    </div>
  );
}
