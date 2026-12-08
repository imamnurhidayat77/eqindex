'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FIELD } from './AdminForm';
import { rankOptions, highlightParts, isNewValue } from '../lib/combobox.mjs';

// Free-text input with a searchable list (replaces <input list> + <datalist>,
// whose browser popup ignores the admin theme). WAI-ARIA combobox pattern:
// arrows move, Enter picks the highlighted row (or submits the form when
// nothing is highlighted), Escape closes. The menu is portalled to <body> so
// it also shows above modals (a transformed dialog would trap a fixed menu).
//
// value / onChange(text): the text in the box (controlled).
// options: [{ value, label, meta? }], meta is shown on the right (e.g. "12 horses").
// pinned: optional { title, options } shown first under its own heading
//   (e.g. the suggested breeder); each option may carry a `hint` line.
// restTitle: heading over the other options when pinned rows show.
// allowCreate: offer “Create …” when the text matches no option.
// onSelect(option): after a row is picked; a created value has { created: true }.
// inputClassName: extra classes for the text box (e.g. a taller touch size).
const MAX_ROWS = 50;
const EDGE = 8;
const GAP = 4;
const MENU_MAX = 320;
const MIN_WIDTH = 240;

export default function Combobox({
  value, onChange, options = [], pinned, allowCreate = false, onSelect,
  placeholder, ariaLabel, restTitle = 'All', disabled = false, maxLength, className = '', inputClassName = '', createLabel = 'Create',
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState(null);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const listId = useId();

  const query = value || '';
  const pinnedRows = pinned?.options?.length ? rankOptions(pinned.options, query) : [];
  const pinnedValues = new Set(pinnedRows.map((o) => String(o.value)));
  const rows = rankOptions(options.filter((o) => !pinnedValues.has(String(o.value))), query, MAX_ROWS);
  const canCreate = allowCreate && isNewValue([...options, ...(pinned?.options || [])], query);
  const items = [
    ...pinnedRows.map((o) => ({ ...o, group: 'pinned' })),
    ...rows,
    ...(canCreate ? [{ value: query.trim(), label: query.trim(), created: true }] : []),
  ];
  const optionId = (i) => `${listId}-o${i}`;

  function place() {
    const r = inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - EDGE;
    const above = r.top - EDGE;
    const flip = below < 200 && above > below;
    const maxH = Math.max(120, Math.min(MENU_MAX, (flip ? above : below) - GAP));
    const width = Math.min(Math.max(r.width, MIN_WIDTH), window.innerWidth - 2 * EDGE);
    const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - width - EDGE));
    setPos({ left, width, maxH, ...(flip ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }) });
  }
  function show() { if (!disabled) { place(); setOpen(true); } }
  function close() { setOpen(false); setActive(-1); }
  function pick(o) {
    onChange(o.label);
    onSelect?.(o);
    close();
  }

  // Close on outside press, page scroll (the menu is fixed) and resize.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target) && !menuRef.current?.contains(e.target)) close(); };
    const onScroll = (e) => { if (!menuRef.current?.contains(e.target)) close(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // Keep the highlighted row in view while arrowing.
  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) { show(); setActive(0); return; }
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (open && items[active]) { e.preventDefault(); pick(items[active]); }
      else close(); // let the surrounding form submit the typed text
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); close(); }
    } else if (e.key === 'Tab') {
      close();
    }
  }

  const showMenu = open && items.length > 0 && pos;
  const pinnedCount = pinnedRows.length;

  return (
    <div ref={rootRef} className={`relative flex min-w-0 ${className}`}>
      <input
        ref={inputRef} type="text" role="combobox" aria-label={ariaLabel} aria-autocomplete="list"
        aria-expanded={Boolean(showMenu)} aria-controls={listId}
        aria-activedescendant={showMenu && active >= 0 ? optionId(active) : undefined}
        className={`${FIELD} w-full pr-9 ${inputClassName}`} value={query} placeholder={placeholder} maxLength={maxLength}
        autoComplete="off" spellCheck={false} disabled={disabled}
        onChange={(e) => { onChange(e.target.value); show(); setActive(e.target.value.trim() ? 0 : -1); }}
        onFocus={show} onClick={show} onKeyDown={onKeyDown}
      />
      <button
        type="button" tabIndex={-1} aria-label={open ? 'Close list' : 'Open list'} disabled={disabled}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => { if (open) close(); else { inputRef.current?.focus(); show(); } }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted hover:text-body disabled:opacity-40"
      >
        <svg viewBox="0 0 16 16" className={`h-4 w-4 transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
      </button>
      {showMenu && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH, zIndex: 95 }}
          className="overflow-y-auto overscroll-contain rounded-lg border border-line bg-card2 py-1 shadow-xl shadow-black/60"
        >
          <ul id={listId} role="listbox" aria-label={ariaLabel}>
            {items.map((o, i) => (
              <li key={`${o.created ? 'new' : o.value}-${i}`} role="presentation">
                {i === 0 && pinnedCount > 0 && <Heading>{pinned.title}</Heading>}
                {i === pinnedCount && pinnedCount > 0 && rows.length > 0 && <Heading divider>{restTitle}</Heading>}
                {o.created && i > 0 && <div className="my-1 border-t border-line" />}
                <div
                  id={optionId(i)} role="option" aria-selected={i === active}
                  onPointerDown={(e) => e.preventDefault()} onClick={() => pick(o)} onPointerMove={() => setActive(i)}
                  className={`mx-1 flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 text-[13px] ${i === active ? 'bg-line/70 text-white' : 'text-body'}`}
                >
                  {o.created ? (
                    <span className="min-w-0 flex-1 truncate text-muted">
                      {createLabel} <span className="font-semibold text-white">“{o.label}”</span>
                    </span>
                  ) : (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">
                        {highlightParts(o.label, query).map((p, k) => (p.hit
                          ? <mark key={k} className="bg-transparent font-semibold text-white">{p.text}</mark>
                          : <span key={k}>{p.text}</span>))}
                      </span>
                      {o.hint && <span className="block truncate text-[11px] text-faint">{o.hint}</span>}
                    </span>
                  )}
                  {o.meta && <span className="shrink-0 text-[11px] tabular-nums text-faint">{o.meta}</span>}
                </div>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}

function Heading({ children, divider = false }) {
  return (
    <div className={`px-3.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-faint ${divider ? 'mt-1 border-t border-line pt-2' : ''}`}>
      {children}
    </div>
  );
}
