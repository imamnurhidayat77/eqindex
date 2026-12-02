import Link from 'next/link';
import { getJSON } from '../../../lib/api';
import { H1 } from '../../../lib/tokens';
import { SeriesHorseTable, SeriesRiderTable } from '../../../components/SeriesTables';
import { groupByHorse, groupByRider, HORSE_RANKED_SERIES } from '../../../lib/series-standings.mjs';
import { EmptyState } from '../../../components/EmptyState';

export const revalidate = 30;

export async function generateMetadata(props) {
  const params = await props.params;
  const key = decodeURIComponent(params.key);
  const d = await getJSON(`/series/${key}/detail`).catch(() => null);
  return { title: d?.data?.info?.display_name || d?.data?.standings?.[0]?.series_name || 'Series' };
}

export default async function SeriesPage(props) {
  const params = await props.params;
  const key = decodeURIComponent(params.key);
  const [d] = await Promise.all([
    getJSON(`/series/${key}/detail`).catch(() => null),
  ]);
  if (!d) {
    return (
      <div className="text-[14px] text-body">
        <div className="mb-1 text-[12px] text-faint">
          <Link href="/series" className="text-muted hover:text-white">Series</Link>
          <span className="mx-1.5">/</span><span className="text-gold">Not found</span>
        </div>
        <h1 className={H1}>Series not found</h1>
        <p className="text-muted">No standings published for this key.</p>
      </div>
    );
  }
  const { info, standings, events } = d.data;
  const name = info?.display_name || standings[0]?.series_name || key;

  // Series rank riders (all horses merged), young horse series rank the
  // horse (all riders merged). Rounds ride along for the drill-down.
  const byHorse = HORSE_RANKED_SERIES.has(key);
  const table = byHorse ? groupByHorse(standings) : groupByRider(standings);

  return (
    <div className="text-[14px] text-body">
      <div className="mb-1 text-[12px] text-faint">
        <Link href="/series" className="text-muted hover:text-white">Series</Link>
        <span className="mx-1.5">/</span>
        <span className="text-gold">{name}</span>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className={H1}>{name}</h1>
        <span className="rounded-md border border-gold/50 px-2.5 py-1 text-[12px] font-medium text-gold">◦ Points Race</span>
      </div>

      <h2 className="mb-3 text-[15px] font-semibold">Standings</h2>
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        {byHorse
          ? <SeriesHorseTable horses={table} seriesKey={key} />
          : <SeriesRiderTable riders={table} seriesKey={key} />}
        {!table.length && (
          <EmptyState
            title="No standings for this series yet"
            hint="Standings appear once classes in this series publish results."
            compact
          />
        )}
      </section>

    </div>
  );
}
