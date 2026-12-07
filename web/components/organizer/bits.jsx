'use client';
// Small shared pieces of the organiser console.
import { BTN_PRIMARY } from '../../lib/admin-tokens';
import { STATE_LABEL } from '../../lib/organizer.mjs';

// A link styled as the primary button (one gold action per screen).
export const PRIMARY_LINK = `${BTN_PRIMARY} inline-flex h-10 items-center px-5 text-[14px] no-underline`;
export const SECTION_TITLE = 'font-display text-[22px] font-medium leading-tight text-white [letter-spacing:-0.03em]';

const STATE_TONE = {
  draft: 'border-line text-muted',
  published: 'border-moss/50 text-moss',
  hidden: 'border-ember/60 text-ember',
  closed: 'border-line text-faint',
};

export function StateTag({ state, live = false }) {
  if (live && state === 'published') {
    return <span className="inline-flex items-center gap-1.5 border border-blood/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-blood"><span className="h-1.5 w-1.5 rounded-full bg-blood" aria-hidden="true" />Live</span>;
  }
  return <span className={`border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] ${STATE_TONE[state] || STATE_TONE.draft}`}>{STATE_LABEL[state] || state}</span>;
}

// Status line under a form or action: ok (green) or error (red).
export function Note({ ok, err }) {
  if (err) return <p role="alert" className="text-[13px] text-blood">{err}</p>;
  if (ok) return <p role="status" className="text-[13px] text-moss">{ok}</p>;
  return null;
}

// Save a CSV string as a file in the browser.
export function downloadCsv(name, csv) {
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Figure + label, for dashboards.
export function Stat({ label, value, sub, tone = '' }) {
  return (
    <div className="border border-line bg-card px-5 py-4">
      <p className="eyebrow">{label}</p>
      <p className={`mt-2 font-display text-[28px] font-medium tabular-nums leading-none [letter-spacing:-0.03em] ${tone || 'text-white'}`}>{value}</p>
      {sub && <p className="mt-2 text-[12px] text-muted">{sub}</p>}
    </div>
  );
}
