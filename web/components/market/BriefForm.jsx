'use client';
// The brand's brief form, for a new brief and for changes (API POST/PUT
// /api/sponsor-exchange/briefs). Same rules as the API: at least one level,
// dates in order, apply-by not past.
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { BTN_GHOST, BTN_PRIMARY, INP } from '../../lib/tokens';
import { LEVELS, SEEKING, briefProblem } from '../../lib/sponsor-exchange.mjs';

const FIELD = 'flex min-w-0 flex-col gap-1 text-[12px] text-muted';
const ASKS_MAX = 1000;

export const emptyBrief = () => ({
  brand_name: '', show_sponsor_id: '', title: '', levels: [], region: '', riders_wanted: 1, gives: 'product', gives_amount: '',
  asks: '', period_start: '', period_end: '', apply_by: '', requirements: '',
});
export const briefDraft = (b) => ({ ...emptyBrief(), ...Object.fromEntries(Object.keys(emptyBrief()).map((k) => [k, b[k] ?? emptyBrief()[k]])) });

export default function BriefForm({ initial, submitLabel, onSubmit, onCancel }) {
  const [f, setF] = useState(initial);
  const [sponsors, setSponsors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggleLevel = (k) => setF((x) => ({ ...x, levels: x.levels.includes(k) ? x.levels.filter((l) => l !== k) : [...x.levels, k] }));
  useEffect(() => {
    fetch(`${API}/market/sponsors`).then((r) => (r.ok ? r.json() : { data: [] })).then((j) => setSponsors(j.data || [])).catch(() => {});
  }, []);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const problem = briefProblem(f);
    if (problem) { setErr(problem); return; }
    setBusy(true); setErr('');
    try { await onSubmit({ ...f, riders_wanted: Number(f.riders_wanted), show_sponsor_id: f.show_sponsor_id || null }); }
    catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={FIELD}>Brand name
          <input className={INP} maxLength={120} value={f.brand_name} onChange={set('brand_name')} autoComplete="organization" />
        </label>
        <label className={FIELD}>Your EQMarket sponsor listing (optional, shows your logo)
          <select className={INP} value={f.show_sponsor_id || ''} onChange={(e) => {
            const s = sponsors.find((x) => x.id === e.target.value);
            setF((x) => ({ ...x, show_sponsor_id: e.target.value, brand_name: x.brand_name || s?.name || '' }));
          }}>
            <option value="">None</option>
            {sponsors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      <label className={FIELD}>Title
        <input className={INP} maxLength={120} value={f.title} onChange={set('title')} placeholder="Junior rider ambassador, Waikato 2026-27" />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[12px] text-muted">Levels you are looking for</legend>
        <div className="flex flex-wrap gap-2">
          {LEVELS.map(([k, label]) => {
            const on = f.levels.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => toggleLevel(k)}
                className={`rounded-md border px-3 py-1.5 text-[13px] transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 ${on ? 'border-gold/60 bg-goldbg text-white' : 'border-line bg-ink text-muted hover:text-white'}`}>{label}</button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={FIELD}>Region (optional)
          <input className={INP} maxLength={60} value={f.region || ''} onChange={set('region')} placeholder="Any region" />
        </label>
        <label className={FIELD}>Number of riders
          <input className={INP} type="number" inputMode="numeric" min="1" max="50" value={f.riders_wanted} onChange={set('riders_wanted')} />
        </label>
        <label className={FIELD}>You give
          <select className={INP} value={f.gives} onChange={set('gives')}>
            {SEEKING.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className={FIELD}>Amount or details (optional)
          <input className={INP} maxLength={120} value={f.gives_amount || ''} onChange={set('gives_amount')} placeholder="Up to $600 of tack" />
        </label>
      </div>
      <label className={FIELD}>What you ask of riders
        <textarea className={INP} rows={4} maxLength={ASKS_MAX} value={f.asks} onChange={set('asks')} placeholder="Logo on saddle pad at three shows, two posts a month, one stand appearance." />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={FIELD}>Starts
          <input className={INP} type="date" value={f.period_start} onChange={set('period_start')} />
        </label>
        <label className={FIELD}>Ends
          <input className={INP} type="date" value={f.period_end} onChange={set('period_end')} />
        </label>
        <label className={FIELD}>Apply by
          <input className={INP} type="date" value={f.apply_by} onChange={set('apply_by')} />
        </label>
      </div>
      <label className={FIELD}>Other requirements (optional)
        <textarea className={INP} rows={2} maxLength={600} value={f.requirements || ''} onChange={set('requirements')} placeholder="Public Instagram account" />
      </label>
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
        {onCancel && <button type="button" className={BTN_GHOST} onClick={onCancel} disabled={busy}>Cancel</button>}
      </div>
    </form>
  );
}
