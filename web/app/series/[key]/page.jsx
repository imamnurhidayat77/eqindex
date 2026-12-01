import Link from 'next/link';
import { getJSON } from '../../../lib/api';
import { H1 } from '../../../lib/tokens';
import { SeriesRiderTable } from '../../../components/SeriesTables';
import { EmptyState } from '../../../components/EmptyState';

export const revalidate = 30;

const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : Number(v));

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

  // Series ranks riders, not combinations: merge every horse's points
  // into the rider's total. The per-round score maps ride along so the
  // table can drill down to where each point was scored (event + class).
  const byRider = {};
  for (const r of standings || []) {
    const k = r.rider || 'Unknown rider';
    const g = (byRider[k] ||= {
      rider: k,
      rd: r.rider_id ? { id: r.rider_id, rider_slug: r.rider_slug } : null,
      total: 0, horses: [],
    });
    g.total += Number(r.total) || 0;
    g.horses.push({
      horse: r.horse,
      total: Number(r.total) || 0,
      dropped: Number(r.dropped) || 0,
      scores: r.events || {},
      h: r.horse_id ? { id: r.horse_id, horse_slug: r.horse_slug } : null,
    });
  }
  const table = Object.values(byRider)
    .map((g) => ({ ...g, horses: g.horses.sort((a, b) => b.total - a.total) }))
    .sort((a, b) => b.total - a.total);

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

      <h2 className="text-[15px] font-semibold">Standings</h2>
      <p className="mb-3 mt-0.5 text-[13px] text-muted">Rider totals across all horses — click a row for the per-horse breakdown, then per event.</p>
      {info?.qual_rules && <p className="mb-3 text-[13px] text-muted">{info.qual_rules}</p>}
      <section className="mb-6 rounded-lg border border-line bg-card p-4">
        <SeriesRiderTable riders={table} seriesKey={key} />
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
