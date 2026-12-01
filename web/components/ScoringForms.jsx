'use client';
// Shared scoring-form primitives for /admin/scoring (series rules).
// The Model B editor lives in ModelBEditor.jsx (/admin/rating).
import {  } from '../lib/admin-tokens';
import { FIELD } from './AdminForm';

export { MODELB_DEFAULTS } from '../lib/modelb.mjs';

export const Sec = ({ title, hint, children }) => (
  <div className="rounded border border-line bg-card2/50 p-3.5 mb-3">
    <div className="text-[13px] font-semibold">{title}</div>
    {hint && <div className="text-[12px] text-muted mt-0.5 mb-2">{hint}</div>}
    {children}
  </div>
);
export const Fld = ({ label, children }) => (
  <label className="text-[12px] text-muted flex flex-col gap-1">{label}{children}</label>
);
// Number input that also accepts comma decimals (id locale keyboards).
const parseNumInput = (raw) => {
  if (raw === '') return null;
  const v = Number(String(raw).replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
};
export const Num = ({ value, onChange, min, step = 1, width = 88 }) => (
  <input className={FIELD} type="number" min={min} step={step} style={{ width, textAlign: 'center', paddingLeft: 6, paddingRight: 6 }}
    value={value ?? ''} onChange={(e) => onChange(parseNumInput(e.target.value))} />
);
export const Txt = ({ value, onChange, placeholder, width }) => (
  <input className={FIELD} value={value ?? ''} onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder} style={width ? { width } : { width: '100%' }} />
);
export const Check = ({ value, onChange, label }) => (
  <label className="text-[12px] text-muted flex items-center gap-2 cursor-pointer">
    <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="accent-gold w-4 h-4" />
    {label}
  </label>
);
export const csvGet = (arr) => (arr || []).join(', ');
export const csvSet = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// ---- Series draft editor (no raw JSON) ----
export const parsePairs = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
  const [a, b] = x.split(':').map((y) => y.trim());
  return [a, b];
});
export const fmtSliding = (sl) => (sl || []).map(([h, c]) => `${h}:${c}`).join(', ');
export const parseSliding = (s) => parsePairs(s).map(([h, c]) => [Number(h), Number(c)]).filter(([h, c]) => Number.isFinite(h) && Number.isFinite(c));
export const fmtMult = (arr) => (arr || []).map((m) => `${(m.eventKinds || []).join('+')}:${m.mult}`).join(', ');
export const parseMult = (s) => parsePairs(s).map(([k, m]) => ({ eventKinds: k.split('+').map((x) => x.trim()).filter(Boolean), mult: Number(m) })).filter((m) => m.eventKinds.length && Number.isFinite(m.mult));
export const fmtOverride = (arr) => (arr || []).map((o) => `${(o.eventKinds || []).join('+')}:${o.scale}`).join(', ');
export const parseOverride = (s) => parsePairs(s).map(([k, sc]) => ({ eventKinds: k.split('+').map((x) => x.trim()).filter(Boolean), scale: (sc || '').trim() })).filter((o) => o.eventKinds.length && o.scale);

export function ModelBSummary({ mb }) {
  if (!mb) return null;
  const row = 'flex justify-between gap-3 py-1 border-b border-rowline/60 last:border-0 text-[13px]';
  return (
    <div className="mt-2.5 rounded border border-line bg-card2/40 p-3.5 text-muted">
      <div className="mb-2"><span className="inline-flex items-center rounded-full bg-goldbg px-2 py-[3px] text-[11px] font-semibold text-gold">MODEL B RATING</span></div>
      <div className={row}><span>Height base</span><span className="text-body text-right">{(mb.heightBase || []).map(([h, v]) => `${h}:${v}`).join(' · ')}</span></div>
      <div className={row}><span>Events</span><span className="text-body text-right">HOY {mb.eventMult?.HOY} · Finals {mb.eventMult?.Finals} · Premier {mb.eventMult?.Premier} · Other {mb.eventMult?.Other}</span></div>
      <div className={row}><span>Rules</span><span className="text-body text-right">best {mb.bestN} · double-clear ×{mb.dcBonus} · elim {mb.elimMult}</span></div>
    </div>
  );
}
