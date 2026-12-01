// Shared stat-card primitives — one tidy visual language for every metric
// grid on EQIndex (profiles, events, dashboard, series, stable, about).
// Stat cards are numbers: label, figure, optional change. No sparklines.
//
// Layout contract (identical on every page):
//   row 1: truncated label
//   row 2: tabular value
// Cards share min-height so rows stay aligned across breakpoints.

const TONE = {
  gold: 'text-gold',
  mint: 'text-moss',
  blood: 'text-blood',
  faint: 'text-faint',
};

const PILL_TONE = {
  gold: 'text-gold bg-goldbg/40',
  mint: 'text-moss bg-greenbg/40',
  blood: 'text-blood bg-redbg/40',
  faint: 'text-faint bg-line/60',
};

export function StatCard({
  label,
  delta = null,
  tone = 'gold',
  pill = false,
  value,
  valueTone = null,
  sub = null,
  subTone = 'muted',
  highlight = false,
  title = null,
  compact = false,
}) {
  const hasDelta = delta !== null && delta !== undefined && delta !== '';
  const hasSub = sub !== null && sub !== undefined && sub !== '';
  const subCls = subTone === 'muted' ? 'text-muted' : subTone === 'gold' ? 'text-gold' : subTone === 'moss' ? 'text-moss' : 'text-faint';
  const valueCls = valueTone === 'blood' ? 'text-blood' : highlight ? 'text-gold' : '';
  const labelText = typeof label === 'string' ? label : undefined;
  return (
    <div
      title={title || labelText}
      className={`rounded-xl border bg-card flex flex-col ${compact ? 'p-3 min-h-[96px]' : 'p-4 min-h-[100px] sm:min-h-[112px]'} ${highlight ? 'border-gold/60' : 'border-line'}`}
    >
      <div className={`truncate font-medium text-muted ${compact ? 'text-[12px]' : 'text-[13px]'}`}>{label}</div>
      <div className="mt-2 flex flex-1 items-end justify-between gap-2">
        <span className={`font-semibold tracking-tight leading-none tabular-nums ${compact ? 'text-[20px]' : 'text-[24px]'} ${valueCls}`}>{value}</span>
      </div>
      <div className="mt-1.5 min-h-[18px] truncate text-[12px] tabular-nums">
        {hasDelta && (pill ? (
          <span className={`inline-block whitespace-nowrap rounded-md px-2 py-px text-[11px] font-medium ${PILL_TONE[tone] || PILL_TONE.gold}`}>{delta}</span>
        ) : (
          <span className={`font-semibold ${TONE[tone] || TONE.gold}`}>{delta}</span>
        ))}
        {hasDelta && hasSub && <span className="text-faint"> · </span>}
        {hasSub && <span className={subCls}>{sub}</span>}
      </div>
    </div>
  );
}

const GRID_COLS = {
  7: 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7',
  6: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6',
  5: 'grid-cols-2 md:grid-cols-5',
  4: 'grid-cols-2 lg:grid-cols-4',
  3: 'grid-cols-1 md:grid-cols-3',
  2: 'grid-cols-2',
};

export function StatGrid({ children, cols = 7, className = '' }) {
  return (
    <div className={`grid gap-3 mb-6 ${GRID_COLS[cols] || GRID_COLS[7]} ${className}`}>
      {children}
    </div>
  );
}
