import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEntityJSON } from '../../../lib/api';
import { CARD, H1, NUM, SUB, TABLE, TABLEWRAP, TD, TH } from '../../../lib/tokens';
import { StatCard, StatGrid } from '../../../components/StatCard';
import Fern from '../../../components/Fern';
import { heightBands, fmtPct, fmtHeight } from '../../../lib/stallion.mjs';

export const revalidate = 30;

const OFFSPRING_PER_PAGE = 25;
const LINK_SUBTLE = 'text-body underline decoration-line underline-offset-4 hover:decoration-muted';

export async function generateMetadata(props) {
  const params = await props.params;
  return { title: `${decodeURIComponent(params.name)} · Stallion` };
}

export default async function StallionProfile(props) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const name = decodeURIComponent(params.name);
  const res = await getEntityJSON(`/stallions/${encodeURIComponent(name)}`);
  if (!res || !res.data) notFound();
  const d = res.data;
  const horses = res.horses || [];
  const bands = heightBands(res.heights || []);
  const pages = Math.max(1, Math.ceil(horses.length / OFFSPRING_PER_PAGE));
  const page = Math.min(Math.max(1, parseInt(searchParams?.page, 10) || 1), pages);
  const first = (page - 1) * OFFSPRING_PER_PAGE;
  const view = horses.slice(first, first + OFFSPRING_PER_PAGE);
  const pageHref = (n) => `/stallions/${params.name}${n > 1 ? `?page=${n}` : ''}`;
  const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString());
  const competing = d.competing ?? horses.filter((h) => h.starts > 0).length;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-[13px] text-muted">
        <Link href="/stallions" className="hover:text-white">Stallions</Link>
        <span aria-hidden="true" className="mx-1.5 text-faint">/</span>
        <span className="text-body">{d.stallion}</span>
      </nav>
      <h1 className={H1}>{d.stallion}</h1>
      <p className={SUB}>
        {d.offspring} offspring on the NZ circuit{competing !== d.offspring ? `, ${competing} with results` : ''}.
      </p>

      <StatGrid cols={6}>
        <StatCard label="Offspring" value={num(d.offspring)} sub={`${competing} competing`} />
        <StatCard label="Starts" value={num(d.starts)} />
        <StatCard label="Wins" value={num(d.wins)} />
        <StatCard label="Points" value={num(d.total_points)} sub={d.avg_per_offspring != null ? `${Number(d.avg_per_offspring).toFixed(1)} per offspring` : null}
          title="Clear 10, clear jump-off or second phase +5, 1st to 5th +5 to +1, max 20 per round" />
        <StatCard label="Clear rate" value={fmtPct(d.clear_pct)} sub={d.avg_faults != null ? `${Number(d.avg_faults).toFixed(2)} avg faults` : null} />
        <StatCard label="Reached 1.30m+" value={fmtPct(d.pct_reaching_130)} sub="of competing offspring" />
      </StatGrid>

      {bands.some((b) => b.starts) && (
        <section className="mb-6">
          <h2 className="text-[15px] font-semibold">Clear rate by height</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">All offspring rounds, grouped by fence height.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {bands.map((b) => (
              <div key={b.key} className="rounded-xl border border-line bg-card px-4 py-3.5">
                <div className="text-[13px] text-muted">{b.label}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[22px] font-semibold tabular-nums">{b.starts ? fmtPct(b.clear_pct) : '—'}</span>
                  <span className="text-[13px] text-faint">clear</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <div className="h-full rounded-full bg-moss" style={{ width: `${b.starts ? Math.min(100, b.clear_pct) : 0}%` }} />
                </div>
                <div className="mt-2 text-[12px] text-muted tabular-nums">
                  {b.starts} round{b.starts === 1 ? '' : 's'} · {b.wins} win{b.wins === 1 ? '' : 's'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Offspring</h2>
          <p className="text-[12px] text-faint">Points: clear 10, clear jump-off +5, 1st–5th +5 to +1, max 20 per round.</p>
        </div>
        <div className={`m-cards m-rank ${TABLEWRAP}`}>
        <table className={TABLE}>
          <thead><tr>
            <th className={`${TH} w-8 ${NUM}`}>#</th>
            <th className={TH}>Offspring</th>
            <th className={`${TH} hidden md:table-cell`}>Dam</th>
            <th className={`${TH} hidden lg:table-cell`}>Breeder</th>
            <th className={`${TH} ${NUM}`}>Starts</th>
            <th className={`${TH} ${NUM}`}>Wins</th>
            <th className={`${TH} ${NUM} hidden sm:table-cell`}>Clear %</th>
            <th className={`${TH} ${NUM} hidden sm:table-cell`} title="Highest fence the horse has jumped">Top height</th>
            <th className={`${TH} ${NUM}`}>Points</th>
          </tr></thead>
          <tbody>
            {view.map((h, i) => (
              <tr key={h.horse_id} className="hover:bg-white/[0.02]">
                <td className={`${TD} ${NUM} text-faint`}>{h.starts ? first + i + 1 : ''}</td>
                <td className={`${TD} sm:min-w-[160px]`}>
                  <Link href={`/horses/${h.horse_slug || h.horse_id}`} className="font-semibold text-white hover:underline">{h.horse}</Link>
                  <Fern kind="horse" id={h.horse_id} />
                  {h.year_of_birth && <div className="text-[12px] text-faint">Born {h.year_of_birth}</div>}
                </td>
                <td className={`${TD} hidden text-muted md:table-cell`}>{h.dam || '—'}</td>
                <td className={`${TD} hidden lg:table-cell`}>
                  {h.breeder ? <Link href={`/breeders/${encodeURIComponent(h.breeder)}`} className={LINK_SUBTLE}>{h.breeder}</Link> : <span className="text-faint">—</span>}
                </td>
                <td className={`${TD} ${NUM}`}>{h.starts || <span className="text-faint">0</span>}</td>
                <td className={`${TD} ${NUM}`}>{h.wins || <span className="text-faint">0</span>}</td>
                <td className={`${TD} ${NUM} hidden text-muted sm:table-cell`}>{h.starts ? fmtPct(h.clear_pct, 0) : '—'}</td>
                <td className={`${TD} ${NUM} hidden text-muted sm:table-cell`}>{fmtHeight(h.max_height_cm)}</td>
                <td className={`${TD} ${NUM}`}><b className={first + i === 0 && h.total_points ? 'text-gold' : ''}>{num(h.total_points)}</b></td>
              </tr>
            ))}
            {!horses.length && <tr><td colSpan={9} className={`${TD} text-muted`}>No offspring recorded.</td></tr>}
          </tbody>
        </table>
        </div>
        {pages > 1 && (
          <nav aria-label="Offspring pages" className="mt-3 flex items-center justify-between text-[13px] text-muted">
            {page > 1 ? <Link href={pageHref(page - 1)} className={LINK_SUBTLE}>← Prev</Link> : <span />}
            <span>Page {page} of {pages} · {horses.length} offspring</span>
            {page < pages ? <Link href={pageHref(page + 1)} className={LINK_SUBTLE}>Next →</Link> : <span />}
          </nav>
        )}
      </section>
    </>
  );
}
