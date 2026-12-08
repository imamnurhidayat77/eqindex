'use client';
// The show-day ticket of an entry: QR (the check-in link, which carries only
// the entry number), the classes with start number and estimated time, and
// the paid items with whether the show office has handed them over.
// Used on the rider's order page and on the staff check-in page.
import { qrPath } from '../lib/qr-svg.mjs';
import { fmtDay } from '../lib/dates';

const NZ_TIME = { timeZone: 'Pacific/Auckland', weekday: 'short', hour: 'numeric', minute: '2-digit' };
export const fmtChecked = (iso) => new Date(iso).toLocaleString('en-NZ', NZ_TIME);

export function QrCode({ text, label }) {
  const { size, d } = qrPath(text);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"
      className="h-40 w-40 shrink-0 rounded-lg bg-white">
      <path d={d} fill="#000" />
    </svg>
  );
}

export function TicketClasses({ classes }) {
  return (
    <ul className="divide-y divide-rowline">
      {classes.map((c) => (
        <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
          <span className="min-w-0">
            <span className={`block [overflow-wrap:anywhere] ${c.scratched ? 'text-muted line-through' : ''}`}>
              {c.class_no != null && <span className="tabular-nums text-muted">Class {c.class_no} · </span>}{c.name}
            </span>
            <span className="block text-[13px] text-muted">{fmtDay(c.class_date)}{c.ring ? ` · ${c.ring}` : ''}{c.scratched ? ' · withdrawn' : ''}</span>
          </span>
          {!c.scratched && (
            <span className="shrink-0 text-right text-[13px]">
              <span className="block tabular-nums text-body">{c.start_order != null ? `Start no. ${c.start_order}` : 'Not on the list yet'}</span>
              {c.est_time && <span className="block tabular-nums text-muted">about {c.est_time}</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// action(item): optional control on the right (staff check-in buttons).
export function TicketItems({ items, action }) {
  return (
    <ul className="divide-y divide-rowline">
      {items.map((x) => (
        <li key={x.item} className="flex min-h-[52px] items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block [overflow-wrap:anywhere]">{x.name}</span>
            <span className={`block text-[13px] ${x.checked_at ? 'text-moss' : 'text-muted'}`}>
              {x.checked_at ? `✓ Checked in ${fmtChecked(x.checked_at)}` : 'Not checked in yet'}
            </span>
          </span>
          {action && <span className="shrink-0">{action(x)}</span>}
        </li>
      ))}
    </ul>
  );
}
