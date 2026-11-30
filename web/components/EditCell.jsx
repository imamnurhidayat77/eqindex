'use client';
// Inline text edit for admin tables (import review, Admin → Classes).
const CELL_INPUT = 'w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-1 text-[13px] text-body hover:border-line focus:border-gold/60 focus:bg-ink focus:outline-none disabled:opacity-60';

// Uncommitted text input: saves on blur or Enter, Escape restores. Keyed by
// value so an outside change (edit elsewhere, delete) resets the draft.
export default function EditCell({ value, label, onSave, required = false, keepIfEmpty = false, disabled = false, className = '', showTitle = true }) {
  const save = (el) => {
    if (keepIfEmpty && !el.value.trim()) { el.value = value ?? ''; return; }
    if (el.value.trim() !== String(value ?? '')) onSave(el.value.trim());
  };
  return (
    <input key={String(value ?? '')} defaultValue={value ?? ''} aria-label={label} title={showTitle && value ? String(value) : undefined} disabled={disabled}
      placeholder={required ? 'missing' : ''} className={`${CELL_INPUT} placeholder:text-blood ${className}`}
      onBlur={(e) => save(e.target)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.currentTarget.value = value ?? ''; e.currentTarget.blur(); }
      }} />
  );
}
