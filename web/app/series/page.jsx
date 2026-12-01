'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { H1, H2, SUB } from '../../lib/tokens';

// Age-based horse series vs rider/class series (per Charles sketch).
const isHorseSeries = (k) => /yo-series|young-horse/.test(k || '');
// FEI World Cup league: its own section (own scoring, ranked per rider).
const isWorldCup = (k) => /world-cup/.test(k || '');
// Shown before the first qualifier is published (the API lists only series
// with published classes), so the league is always visible.
const WORLD_CUP_PLACEHOLDER = { series_key: 'world-cup-series', series_name: 'FEI Jumping World Cup Series', classes: 0 };

function SeriesBox({ x }) {
  return (
    <Link
      href={`/series/${x.series_key}`}
      className="group flex items-center justify-between rounded-lg border border-line bg-card p-4 no-underline transition hover:border-gold/50"
    >
      <div className="min-w-0">
        <div className="text-[15px] font-semibold text-white group-hover:text-gold leading-tight">{x.series_name}</div>
        <div className="mt-1 text-[12px] text-muted">
          {x.classes ? `${x.entries} entries · ${x.events} events · ${x.classes} classes` : 'No results yet'}
        </div>
      </div>
      <span className="text-gold transition group-hover:translate-x-0.5 shrink-0 ml-3">→</span>
    </Link>
  );
}

export default function SeriesIndex() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`${API}/series`)
      .then((r) => r.json())
      .then((j) => setRows(j.data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = rows;

  const worldCupRows = filtered.filter((x) => isWorldCup(x.series_key));
  const worldCup = worldCupRows.length ? worldCupRows : [WORLD_CUP_PLACEHOLDER];
  const classSeries = filtered.filter((x) => !isHorseSeries(x.series_key) && !isWorldCup(x.series_key));
  // Youngest first: 5YO, 6YO, 7YO (key or name carries the age).
  const ageOf = (x) => {
    const m = `${x.series_key} ${x.series_name || ''}`.match(/(\d)\s*-?\s*yo|\b(five|six|seven|four|eight)-year/i);
    if (!m) return 99;
    return m[1] ? Number(m[1]) : { four: 4, five: 5, six: 6, seven: 7, eight: 8 }[m[2].toLowerCase()];
  };
  const horseSeries = filtered.filter((x) => isHorseSeries(x.series_key))
    .sort((a, b) => ageOf(a) - ageOf(b));

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className={H1}>Series</h1>
      </div>
      <p className={SUB}>Season-long points races across the NZ showjumping circuit.</p>

      {loading ? (
        <span className="grid gap-4 md:grid-cols-3 mb-6" aria-hidden="true" aria-label="Loading">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="flex items-center justify-between rounded-lg border border-line bg-card p-4">
              <span className="min-w-0">
                <span className="sk block h-[15px] w-40 !rounded" />
                <span className="sk mt-1 block h-3 w-56 !rounded" />
              </span>
              <span className="sk h-4 w-4 shrink-0 ml-3 !rounded" />
            </span>
          ))}
        </span>
      ) : (
        <>
          {!!worldCup.length && (
            <>
              <h2 className={`mb-3 ${H2}`}>FEI World Cup</h2>
              <div className="grid gap-4 md:grid-cols-3 mb-6">
                {worldCup.map((x) => <SeriesBox key={x.series_key} x={x} />)}
              </div>
            </>
          )}
          {!!classSeries.length && (
            <>
              <h2 className={`mb-3 ${H2}`}>Class series</h2>
              <div className="grid gap-4 md:grid-cols-3 mb-6">
                {classSeries.map((x) => <SeriesBox key={x.series_key} x={x} />)}
              </div>
            </>
          )}
          {!!horseSeries.length && (
            <>
              <h2 className={`mb-3 ${H2}`}>Horse series</h2>
              <div className="grid gap-4 md:grid-cols-3 mb-6">
                {horseSeries.map((x) => <SeriesBox key={x.series_key} x={x} />)}
              </div>
            </>
          )}
          {!classSeries.length && !horseSeries.length && !worldCup.length && (
            <p className="text-muted text-sm">No series match these filters — try a different season or search.</p>
          )}
        </>
      )}
    </>
  );
}
