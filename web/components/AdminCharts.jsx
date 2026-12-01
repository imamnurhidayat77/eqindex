'use client';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CARD } from '../lib/admin-tokens';
import { fmtDay } from '../lib/dates';
import { weeklyTotals } from '../lib/admin-stats';

// Recharts takes literal colours (SVG attributes can't read CSS vars):
// zinc values matching the console theme in app/admin/admin.module.css.
const tip = { backgroundColor: '#1E1E22', border: '1px solid #26262B', borderRadius: 6, fontSize: 12 };
const ROUNDS = '#71717A'; // zinc-500: readable bars that don't outshine the numbers
const CURRENT = '#FFD700'; // brand gold: only the current week, the one bar that matters
const AXIS = '#8D8D96';
const GRID = '#232327';

// Platform throughput: competition rounds per week (by class date).
// Imported rows run ~10x higher, so they stay a total in the subtitle;
// on a shared axis they flattened the rounds bars.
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
          <h2 className="text-[15px] font-semibold">Rounds per week</h2>
          {summary && (
            <p className="text-[12px] text-muted mt-0.5">
              Last {summary.days} days · <b className="text-white tabular-nums">{summary.totalRounds.toLocaleString()}</b> rounds
              {' · '}<b className="text-white tabular-nums">{summary.totalImported.toLocaleString()}</b> imported rows
              {' · '}~{avg} rounds/day
            </p>
          )}
        </div>
      </div>
      {data.length > 1 ? (
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 5, right: 0, bottom: 0, left: -16 }} barCategoryGap="24%">
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={28} />
              <YAxis tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={tip} labelFormatter={(l) => `Week of ${l}`} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
              <Bar dataKey="rounds" name="Rounds" fill={ROUNDS} radius={[2, 2, 0, 0]} isAnimationActive={false}>
                {data.map((w, i) => <Cell key={w.day} fill={i === data.length - 1 ? CURRENT : ROUNDS} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted text-sm py-6 text-center">The chart appears after a couple of weeks of imports.</p>
      )}
    </section>
  );
}
