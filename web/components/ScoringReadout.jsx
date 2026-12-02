// Read-only, plain-English view of one scoring version: divisions, placing
// points, general rules and every series. Wording lives in lib/scoring-summary.
import Link from 'next/link';
import { CARD, H2, TABLE, TABLEWRAP, TD, TH, LINK } from '../lib/admin-tokens';
import { divisionRange, describeSeries, generalRules, ordinal, WC_KEY } from '../lib/scoring-summary.mjs';

const SCALE_ROWS = [['grand_prix', 'Grand Prix scale', 'Used at most shows.'], ['premier', 'Premier scale', 'Used at Premier shows and big championships.']];

function Points({ list }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {(list || []).map((v, i) => (
        <span key={i} className="inline-flex items-baseline gap-1 rounded-md border border-line px-2 py-0.5 text-[12px]">
          <span className="text-muted">{ordinal(i + 1)}</span><b className="tabular-nums text-body">{v}</b>
        </span>
      ))}
    </span>
  );
}

export default function ScoringReadout({ params, names }) {
  const p = params || {};
  const ez = p.esnz || {};
  const series = Object.entries(ez.series || {})
    .map(([key, cfg]) => describeSeries(key, cfg, ez, names))
    // World Cup last, the rest A to Z, so the table is easy to scan.
    .sort((a, b) => (a.key === WC_KEY) - (b.key === WC_KEY) || a.name.localeCompare(b.name));
  return (
    <>
      <section className={CARD}>
        <h2 className={H2}>Divisions</h2>
        <p className="text-[13px] text-muted mb-3">Every round falls into one division by its fence height. Colours show on stars and tables.</p>
        <div className="flex flex-wrap gap-2">
          {(p.divisions || []).map((d) => (
            <span key={d.key} className="inline-flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-[13px]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: d.color || '#888' }} />
              <b className="text-body">{d.label}</b>
              <span className="text-muted">{divisionRange(d)}</span>
            </span>
          ))}
        </div>
      </section>
      <section className={CARD}>
        <h2 className={H2}>Placing points</h2>
        <p className="text-[13px] text-muted mb-3">Points a horse earns for its placing in a series class.</p>
        <div className="flex flex-col gap-3">
          {SCALE_ROWS.map(([k, label, hint]) => (
            <div key={k} className="grid gap-1.5 sm:grid-cols-[180px_1fr] sm:items-center">
              <div><div className="text-[13px] font-medium text-body">{label}</div><div className="text-[12px] text-muted">{hint}</div></div>
              <Points list={ez.scales?.[k]} />
            </div>
          ))}
        </div>
        <h3 className="mt-5 mb-1.5 text-[13px] font-medium text-body">General rules</h3>
        <ul className="list-disc pl-5 text-[13px] text-muted space-y-1">
          {generalRules(ez).map((r) => <li key={r}>{r}</li>)}
        </ul>
      </section>
      <section className={CARD}>
        <h2 className={H2}>Series</h2>
        <p className="text-[13px] text-muted mb-3">How each series turns placings into a standing.</p>
        <ul className="md:hidden divide-y divide-rowline">
          {series.map((s) => (
            <li key={s.key} className="py-3 text-[13px]">
              <div className="font-medium text-body">{s.name}</div>
              <div className="mt-1"><span className="text-muted">Points from: </span>{s.points}</div>
              <div><span className="text-muted">What counts: </span>{s.counts}</div>
              {s.extras.map((x) => <div key={x} className="text-muted">{x}</div>)}
            </li>
          ))}
        </ul>
        <div className={`${TABLEWRAP} hidden md:block`}>
          <table className={TABLE}>
            <thead><tr><th className={TH}>Series</th><th className={TH}>Points from</th><th className={TH}>What counts</th><th className={TH}>Extra rules</th></tr></thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.key}>
                  <td className={`${TD} align-top font-medium text-body min-w-[160px]`}>{s.name}</td>
                  <td className={`${TD} align-top min-w-[200px]`}>{s.points}</td>
                  <td className={`${TD} align-top min-w-[150px]`}>{s.counts}</td>
                  <td className={`${TD} align-top min-w-[220px] text-muted`}>
                    {s.extras.length ? s.extras.map((x) => <div key={x}>{x}</div>) : 'None'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="mb-6 text-[13px] text-muted">Horse and rider rating weights are set on the <Link className={LINK} href="/admin/rating">Rating</Link> page.</p>
    </>
  );
}
