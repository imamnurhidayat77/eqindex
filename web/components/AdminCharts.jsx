'use client';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CARD } from '../lib/tokens';
import { fmtDay } from '../lib/dates';
import { weeklyTotals } from '../lib/admin-stats';

const tip = { backgroundColor: '#1E1E1E', border: '1px solid #2A2A2A', borderRadius: 6, fontSize: 12 };
const ROUNDS = '#FFD700';
const IMPORTED = '#5A5A5A';

function Key({ color, label }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />{label}
    </span>
  );
}

// Platform throughput: competition rounds (by class date) + imported rows.
// Bars, not a smoothed area: rounds only happen on show days, and a curve
// drawn between them invents data on the days in between.
// Server component fetches /admin/stats/daily and passes {rows, summary}.
export default function AdminCharts({ rows = [], summary = null }) {
  // 90 one-day bars are hairlines; weekly totals stay readable.
  const data = weeklyTotals(rows).map((w) => ({
    ...w,
    label: fmtDay(w.day).replace(/ \d{4}$/, ''), // week starting '30 Nov'
  }));
  const avg = summary && summary.days ? Math.round(summary.totalRounds / summary.days) : 0;
  return (
    <section className={`${CARD} !mb-0`}>
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 mb-4">
        <div>
          <h2 className="text-[15px] font-bold">Throughput</h2>
          {summary && (
            <p className="text-[12px] text-muted mt-0.5">
              Last {summary.days} days · <b className="text-white tabular-nums">{summary.totalRounds.toLocaleString()}</b> rounds
              {' · '}<b className="text-white tabular-nums">{summary.totalImported.toLocaleString()}</b> imported rows
              {' · '}~{avg} rounds/day
            </p>
          )}
        </div>
        <div className="flex gap-4 text-[12px] text-muted">
          <Key color={ROUNDS} label="Rounds" />
          <Key color={IMPORTED} label="Imported rows" />
        </div>
      </div>
      {data.length > 1 ? (
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 5, right: 0, bottom: 0, left: -16 }} barGap={2} barCategoryGap="24%">
              <CartesianGrid stroke="#242424" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: '#8A8A8A', fontSize: 11 }} tickLine={false} axisLine={{ stroke: '#2A2A2A' }} minTickGap={28} />
              <YAxis tick={{ fill: '#8A8A8A', fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={tip} labelFormatter={(l) => `Week of ${l}`} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
              <Bar dataKey="rounds" name="Rounds" fill={ROUNDS} radius={[2, 2, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="imported" name="Imported rows" fill={IMPORTED} radius={[2, 2, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted text-sm py-6 text-center">Not enough daily data yet — import results to light up this chart.</p>
      )}
    </section>
  );
}
