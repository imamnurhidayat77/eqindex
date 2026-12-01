// Empty-state primitives: one plain voice for every "no data" moment across
// EQIndex, a title, an optional hint and an optional action. No icon
// medallion: the title already says what is missing.

// Inline section empty state (works inside CARD sections and plain blocks).
export function EmptyState({ title = 'Nothing here yet', hint = null, action = null, compact = false }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? 'px-4 py-8' : 'px-4 py-10'}`}>
      <div className="text-[14px] font-medium text-white">{title}</div>
      {hint && <p className="mt-1 max-w-[440px] text-[13px] leading-relaxed text-muted">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// Table-safe wrapper: <TableEmpty colSpan={n} … /> renders a full-width row.
export function TableEmpty({ colSpan = 99, title, hint, action }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-2">
        <EmptyState title={title} hint={hint} action={action} compact />
      </td>
    </tr>
  );
}

// Professional missing-value glyph for table cells: consistent, with a tooltip.
export function Dash({ label = 'Not recorded' }) {
  return (
    <span className="text-faint" title={label}>
      —
    </span>
  );
}
