import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEntityJSON } from '../../../lib/api';
import { CARD, H1, NUM, SUB, TABLE, TD, TH } from '../../../lib/tokens';
import { StatCard, StatGrid } from '../../../components/StatCard';
import Fern from '../../../components/Fern';

export const revalidate = 30;

const OFFSPRING_PER_PAGE = 25;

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
  const pages = Math.max(1, Math.ceil(horses.length / OFFSPRING_PER_PAGE));
  const page = Math.min(Math.max(1, parseInt(searchParams?.page, 10) || 1), pages);
  const view = horses.slice((page - 1) * OFFSPRING_PER_PAGE, page * OFFSPRING_PER_PAGE);
  const pageHref = (n) => `/stallions/${params.name}${n > 1 ? `?page=${n}` : ''}`;
  const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString());

  return (
    <>
      <Link href="/stallions" className="text-muted hover:text-white">Stallions</Link>
      <h1 className={H1}>{d.stallion}</h1>
      <p className={SUB}>{d.offspring} offspring on the NZ circuit.</p>
      <StatGrid>
        <StatCard label="Offspring" value={num(d.offspring)} />
        <StatCard label="Starts" value={num(d.starts)} />
        <StatCard label="Wins" value={num(d.wins)} />
        <StatCard label="Points" value={num(d.total_points)} />
        <StatCard label="Clear %" value={d.clear_pct === null ? '—' : `${Number(d.clear_pct).toFixed(1)}%`} />
        <StatCard label="Avg faults" value={d.avg_faults === null ? '—' : Number(d.avg_faults).toFixed(2)} />
      </StatGrid>
      <section className={CARD}>
        <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead><tr><th className={TH}>Offspring</th><th className={TH}>Dam</th><th className={TH}>Breeder</th><th className={TH}>Born</th><th className={`${TH} ${NUM}`}>Starts</th><th className={`${TH} ${NUM}`}>Wins</th><th className={`${TH} ${NUM}`}>Points</th></tr></thead>
          <tbody>
            {view.map((h) => (
              <tr key={h.horse_id}>
                <td className={TD}><Link href={`/horses/${h.horse_slug || h.horse_id}`} className="text-white font-semibold">{h.horse}</Link><Fern kind="horse" id={h.horse_id} /></td>
                <td className={TD}>{h.dam || '—'}</td>
                <td className={TD}>{h.breeder ? <Link href={`/breeders/${encodeURIComponent(h.breeder)}`} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">{h.breeder}</Link> : '—'}</td>
                <td className={TD}>{h.year_of_birth || '—'}</td>
                <td className={`${TD} ${NUM}`}>{h.starts}</td>
                <td className={`${TD} ${NUM}`}>{h.wins}</td>
                <td className={`${TD} ${NUM}`}><b>{Number(h.total_points)}</b></td>
              </tr>
            ))}
            {!horses.length && <tr><td colSpan={7} className={`${TD} text-muted`}>No offspring recorded.</td></tr>}
          </tbody>
        </table>
        </div>
        {pages > 1 && (
          <nav aria-label="Offspring pages" className="mt-3 flex items-center justify-between text-[13px] text-muted">
            {page > 1
              ? <Link href={pageHref(page - 1)} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">← Prev</Link>
              : <span />}
            <span>Page {page} of {pages} · {horses.length} offspring</span>
            {page < pages
              ? <Link href={pageHref(page + 1)} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">Next →</Link>
              : <span />}
          </nav>
        )}
      </section>
    </>
  );
}
