import Link from 'next/link';
import Avatar from '../../../components/Avatar';
import { notFound } from 'next/navigation';
import { getJSON, getEntityJSON } from '../../../lib/api';
import { LINK, statusBadge } from '../../../lib/tokens';
import WatchButton from '../../../components/WatchButton';
import ExportCsv from '../../../components/ExportCsv';
import HistoryTable from '../../../components/HistoryTable';
import PhotoStrip from '../../../components/PhotoStrip';
import MediaDoorway from '../../../components/MediaDoorway';
import { bossPhotosUrl } from '../../../lib/bossmedia';
import SeasonTimeline from '../../../components/SeasonTimeline';
import { StatCard, StatGrid } from '../../../components/StatCard';
import TalentFern from '../../../components/TalentFern';
import EqxPanel from '../../../components/EqxPanel';
import { talentFor } from '../../../lib/talent';
import { roundDivisionKey, roundTally, summaryDivisions } from '../../../lib/divisions.mjs';
import { BOARD_LIMIT } from '../../../lib/unranked-matches.mjs';
import SeasonPicker from '../../../components/SeasonPicker';
import SeriesPositions from '../../../components/SeriesPositions';
import RatingBreakdown from '../../../components/RatingBreakdown';
import { ALL_SEASONS, loadSeasonProfile, profileSeriesKeys, seasonStats, seriesPositions } from '../../../lib/profile-season.mjs';

export const revalidate = 30;

const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : Number(v));

// Real medal: ribbon straps + medallion, tinted by division colour.
// Elite gets a gold outer ring + glow. No text — division comes from tooltip.
const shade = (hex, amt) => {
  const n = String(hex || '#888888').replace('#', '');
  const full = n.length === 3 ? n.split('').map((c) => c + c).join('') : n;
  const num = parseInt(full, 16) || 0x888888;
  const cl = (v) => Math.max(0, Math.min(255, v));
  const r = cl((num >> 16) + amt), g = cl(((num >> 8) & 255) + amt), b = cl((num & 255) + amt);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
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

export async function generateMetadata(props) {
  const params = await props.params;
  const p = await getJSON(`/horses/${params.id}`).catch(() => null);
  return { title: p?.data?.name || 'Horse' };
}

export default async function HorseProfile(props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const hBand = (searchParams && searchParams.h) || '';
  const seasonList = await getJSON('/seasons').catch(() => ({ data: [] }));
  const currentSeason = (seasonList.data || []).find((x) => x.is_current)?.key;
  const [p, mbBoard, fg, scoring, talent] = await Promise.all([
    loadSeasonProfile((season) => getEntityJSON(`/horses/${params.id}${season ? `?season=${season}` : ''}`), searchParams?.season, currentSeason),
    getJSON(`/rankings/modelb/horses?limit=${BOARD_LIMIT}&horse_id=${encodeURIComponent(params.id)}`).catch(() => ({ data: [] })),
    getJSON(`/formguide/horse/${params.id}`).catch(() => null),
    getJSON('/scoring/active').catch(() => null),
    getJSON('/talent-squads').catch(() => null),
  ]);
  const divisions = summaryDivisions(scoring?.data?.params?.divisions);
  if (!p?.data) notFound();
  const { data: h, history = [], season: seasonKey, seasons } = p;
  const bySeason = seasonKey !== ALL_SEASONS;
  const seasonLabel = bySeason ? seasons.find((x) => x.key === seasonKey)?.label || seasonKey : 'All seasons';
  // A picked season counts its own rounds; All seasons keeps the career totals.
  const s = bySeason ? seasonStats(history) : p.stats;
  // UUID links and old slugs of merged horses both land on the current slug.
  if (h.slug && h.slug !== params.id) {
    const { redirect } = await import('next/navigation');
    redirect(`/horses/${h.slug}`);
  }

  const starts = num(s?.starts ?? history.length);
  const clearPct = num(s?.clear_pct ?? 0);
  const avgFaults = num(s?.avg_faults ?? 0);
  const wins = num(s?.wins ?? history.filter((r) => Number(r.finish_place) === 1).length);
  const top10 = history.filter((r) => Number(r.finish_place) >= 1 && Number(r.finish_place) <= 10).length;
  const eventsEntered = new Set(history.map((r) => r.event_id || r.event_name)).size;
  const mbRow = (mbBoard.data || []).find((x) => x.horse_id === h.id || x.horse_id === params.id);
  const horseRating = mbRow ? Number(mbRow.best12) : null;
  // Same # as the Horses list (best-12 board), shown only once the horse is
  // eligible (10-round form window full).
  const boardRank = mbRow?.eligible ? mbRow.board_rank ?? null : null;
  const formEligible = fg?.data?.eligible ?? null;
  const formMin = fg?.data?.window?.min_n ?? 10;
  const formRounds = mbRow ? Number(mbRow.rounds) || 0 : 0;
  const roundsNeeded = fg?.data && !formEligible && horseRating !== null ? Math.max(0, formMin - formRounds) : 0;

  const esnz = scoring?.data?.params?.esnz || null;
  const seriesKeys = bySeason ? profileSeriesKeys(history) : [];
  const seriesDetails = await Promise.all(seriesKeys.map((k) =>
    getJSON(`/series/${encodeURIComponent(k)}/detail?season=${seasonKey}`).catch(() => null)));
  const positions = seriesKeys.flatMap((k, i) => {
    const d = seriesDetails[i]?.data;
    if (!d) return [];
    return seriesPositions({ seriesKey: k, standings: d.standings, profile: 'horse', id: h.id, history })
      .map((x) => ({ ...x, seriesName: d.info?.display_name || k, held: (d.rounds || []).length }));
  });

  const placed = history.map((r) => Number(r.finish_place)).filter((p) => p >= 1);
  const bestPlace = placed.length ? Math.min(...placed) : null;
  // Deltas shown only when computed from real data — never invented.
  const metrics = [
    { label: 'Total rounds', value: String(starts) },
    { label: 'Events entered', value: String(eventsEntered || s?.starts ? eventsEntered : starts) },
    { label: 'Clear rate', value: `${Math.round(clearPct)}%` },
    { label: 'Avg faults', value: avgFaults.toFixed(2) },
    { label: 'Wins', value: String(wins) },
    { label: 'Top 10 finishes', value: String(top10) },
    { label: 'Best place', value: bestPlace === null ? '–' : `#${bestPlace}` },
  ];

  const bandHistory = history.filter((r) => {
    if (!hBand) return true;
    const cm = num(r.height_cm, 0);
    if (!cm) return false;
    const [lo, hi] = hBand.split('-');
    return cm >= Number(lo) && (!hi || cm <= Number(hi));
  });
  // World Cup classes count as Gold at any height.
  const divOf = (r) => roundDivisionKey(r, divisions);
  const divSummary = divisions
    .map((d) => {
      const rs = history.filter((r) => divOf(r) === d.key);
      // Jump-off / round 2 counts as its own round, so a double clear is 2 clears.
      const { rounds, clears } = rs.reduce((t, r) => {
        const one = roundTally(r);
        return { rounds: t.rounds + one.rounds, clears: t.clears + one.clears };
      }, { rounds: 0, clears: 0 });
      const faults = rs.reduce((t, r) => t + num(r.total_faults), 0);
      return { ...d, rounds, clears, faults, pct: rounds ? (100 * clears) / rounds : 0 };
    })
    .filter((d) => d.rounds > 0);
  const earnedBadges = divSummary
    .map((d) => ({ ...d, elite: d.clears >= 10 && d.faults <= 12 }))
    .filter((d) => d.clears >= 3 || d.elite);
  const divTotals = divSummary.reduce(
    (t, d) => ({ rounds: t.rounds + d.rounds, clears: t.clears + d.clears }),
    { rounds: 0, clears: 0 });



  return (
    <div className="text-[14px] text-body">
      {/* breadcrumb + title */}
      <div className="mb-1 text-[12px] text-faint">
        <Link href="/horses" className="text-muted hover:text-white">Horses</Link>
        <span className="mx-1.5">/</span>
        <span className="text-body">{h.name}</span>
      </div>
      {/* hero */}
      <div className="mb-6">
        <section className="rounded-2xl border border-line bg-card p-6 md:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 gap-5">
            <Avatar name={h.name} kind="horse" size="xl" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-muted">Horse</div>
              <h1 className="mt-1 flex items-center gap-2 font-display text-[30px] font-semibold leading-[1.1] [letter-spacing:-0.04em] text-white [overflow-wrap:anywhere] md:text-[40px]"><span className="min-w-0">{h.name}</span><TalentFern level={talentFor(talent, 'horse', h.id)} season={talent?.season} size={22} /></h1>
              {(h.sire || h.dam || h.breeder) && (
                <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                  {(h.sire || h.dam) && (
                    <div>
                      <dt className="inline text-muted">Breeding </dt>
                      <dd className="inline text-body">
                        {h.sire ? <Link href={`/stallions/${encodeURIComponent(h.sire)}`} className={LINK}>{h.sire}</Link> : 'Unknown sire'}
                        <span className="text-faint"> × </span>{h.dam || 'unknown dam'}
                        {h.damsire && <span className="text-muted"> ({h.damsire})</span>}
                      </dd>
                    </div>
                  )}
                  {h.breeder && (
                    <div>
                      <dt className="inline text-muted">Breeder </dt>
                      <dd className="inline"><Link href={`/breeders/${encodeURIComponent(h.breeder)}`} className={LINK}>{h.breeder}</Link></dd>
                    </div>
                  )}
                </dl>
              )}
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
            </div>
            </div>
            <div className="flex shrink-0 flex-row items-center justify-between gap-2.5 sm:flex-col sm:items-end">
              <RatingBreakdown kind="horse" id={h.id} rating={horseRating} rank={boardRank} eligible={formEligible}
                roundsNeeded={roundsNeeded} minRounds={formMin} listName="Horses" />
              <WatchButton entityType="horse" entityId={params.id} />
            </div>
          </div>
          <EqxPanel horseId={h.id} horseName={h.name} />
        </section>

      </div>

      <SeasonPicker seasons={seasons} value={seasonKey} />

      {/* metrics */}
      <h2 className="text-[15px] font-semibold">{bySeason ? 'Season summary' : 'Career summary'}</h2>
      <StatGrid cols={7} className="mt-3">
        {metrics.map((m) => (
          <StatCard
            key={m.label}
            label={m.label}
            value={m.value}
            compact
          />
        ))}
      </StatGrid>

      {/* division summary — rounds, clears and clear rate per division */}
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
      <p className="mb-3 mt-0.5 text-[13px] text-muted">Recent rounds, oldest to newest. Hover or tap a round to see the show and class.</p>
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        <SeasonTimeline history={history} />
      </section>

      {/* competition */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Competition performance</h2>        <span className="flex items-center gap-1.5">
          <ExportCsv rows={history} filename={`${h.name}-record.csv`} />
          {[['', 'All'], ['110-120', '1.10–1.20'], ['120-130', '1.20–1.30'], ['130-140', '1.30–1.40'], ['140-', '1.40m+']].map(([v, l]) => {
            const href = `/horses/${params.id}?season=${seasonKey}${v ? `&h=${v}` : ''}`;
            return <Link key={v || 'all'} href={href} className={`text-[11px] rounded-md px-2 py-0.5 border no-underline transition-colors ${hBand === v ? 'bg-card2 border-muted/50 text-white font-medium' : 'border-line text-muted hover:text-white'}`}>{l}</Link>;
          })}
        </span>
      </div>
      <p className="mb-3 mt-0.5 text-[13px] text-muted">{bySeason ? `Every round in ${seasonLabel}, newest first.` : 'Recent rounds, newest first.'}</p>
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        <HistoryTable rows={bandHistory} mode="horse" />
      </section>

      <PhotoStrip query={{ horse_id: h.id, kind: 'photo' }} title="Photos" moreHref={bossPhotosUrl({ q: h.name, kind: 'photo' })} />

      <PhotoStrip query={{ horse_id: h.id, kind: 'reel' }} title="Reels" moreHref={bossPhotosUrl({ q: h.name, kind: 'reel' })} />

      <div className="mt-6">
        <MediaDoorway horseId={h.id} horseSlug={h.slug} horseName={h.name} />
      </div>

    </div>
  );
}
