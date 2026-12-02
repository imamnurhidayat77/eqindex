'use client';
// Per-series rules editor for a scoring draft, in plain words: real series
// names, dropdowns, event checkboxes and a small sliding table instead of
// typed codes. Writes the same esnz.series[key] shape the engine reads and
// keeps fields it does not show (classNameContains, eventNameContains, ...).
import { useState } from 'react';
import { FIELD } from './AdminForm';
import { Fld, Num, Check } from './ScoringForms';
import { RowBtn } from './TableBits';
import { EVENT_KIND_NAMES, WC_KEY, describeSeries, seriesName } from '../lib/scoring-summary.mjs';

const KIND_LABELS = Object.fromEntries(Object.entries(EVENT_KIND_NAMES).map(([k, v]) => [k, v.charAt(0).toUpperCase() + v.slice(1)]));
const BIG_EVENT_KINDS = Object.keys(KIND_LABELS).filter((k) => k !== 'regular');
const SCALE_OPTIONS = [
  ['show_rating', 'By show level: Premier scale at Premier shows, Grand Prix scale elsewhere'],
  ['grand_prix', 'Always the Grand Prix scale'],
  ['premier', 'Always the Premier scale'],
  ['none', 'No placing points'],
];
const SUB_TITLE = 'text-[12px] font-medium text-body mt-4 mb-1.5';
const ADD_BTN = 'self-start text-[12px] text-body hover:text-white bg-none border border-line rounded-md px-2.5 py-1.5 cursor-pointer transition-colors';

export function KindChecks({ value, onChange, kinds = BIG_EVENT_KINDS }) {
  const on = new Set(value || []);
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {kinds.map((k) => (
        <Check key={k} label={KIND_LABELS[k]} value={on.has(k)}
          onChange={(v) => onChange(kinds.filter((x) => (x === k ? v : on.has(x))))} />
      ))}
    </div>
  );
}

function SeriesCard({ skey, cfg, ez, names, allKeys, edit, remove }) {
  const sum = describeSeries(skey, cfg, ez, names);
  const yhSeries = ez.youngHorse?.enabled !== false && (ez.youngHorse?.seriesKeys || []).includes(skey);
  const sliding = Array.isArray(cfg.sliding) && cfg.sliding.length > 0;
  const overrides = cfg.scaleOverride || [];
  const mults = cfg.multipliers || [];
  return (
    <details className="group rounded-md border border-line bg-card2/40">
      <summary className="flex cursor-pointer list-none items-start gap-3 p-3 [&::-webkit-details-marker]:hidden">
        <span className="mt-0.5 text-faint transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" aria-hidden>›</span>
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-body">{sum.name}</span>
          <span className="block text-[12px] text-muted">{sum.points}. {sum.counts}.</span>
        </span>
      </summary>
      <div className="border-t border-line p-3.5">
        {cfg.seasonTotal ? (
          <>
            <p className="text-[13px] text-muted">Adds up each horse's points from every other series, for the whole season.</p>
            <div className={SUB_TITLE}>Leave these series out</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {allKeys.filter((k) => k !== skey && k !== WC_KEY).map((k) => (
                <Check key={k} label={seriesName(k, names)} value={(cfg.excludeSeries || []).includes(k)}
                  onChange={(v) => edit((c) => { c.excludeSeries = allKeys.filter((x) => (x === k ? v : (c.excludeSeries || []).includes(x))); })} />
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 items-end [&>label]:min-w-0 [&>label]:max-w-full">
              <Fld label="Placing points">
                <select className={`${FIELD} w-full max-w-full`} value={cfg.scale || 'show_rating'} onChange={(e) => edit((c) => { c.scale = e.target.value; })}>
                  {SCALE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Fld>
              {(cfg.scale || 'show_rating') === 'none' && (
                <Fld label="At major shows">
                  <select className={`${FIELD} w-full max-w-full`} value={cfg.majorScale || ''} onChange={(e) => edit((c) => { c.majorScale = e.target.value || undefined; })}>
                    <option value="">Still no placing points</option>
                    <option value="grand_prix">Use the Grand Prix scale</option>
                    <option value="premier">Use the Premier scale</option>
                  </select>
                </Fld>
              )}
            </div>

            <div className={SUB_TITLE}>Which results count</div>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-[13px] text-muted cursor-pointer">
                <input type="radio" className="accent-gold" checked={!sliding}
                  onChange={() => edit((c) => { delete c.sliding; c.bestOf = c.bestOf || 12; })} />
                The best
                <Num value={cfg.bestOf} min={1} width={64} onChange={(v) => edit((c) => { c.bestOf = v; delete c.sliding; })} />
                results count
              </label>
              <label className="flex items-center gap-2 text-[13px] text-muted cursor-pointer">
                <input type="radio" className="accent-gold" checked={sliding}
                  onChange={() => edit((c) => { c.sliding = [[12, 8], [6, 4]]; c.bestOf = null; })} />
                Depends on how many rounds were held
              </label>
              {sliding && (
                <div className="ml-6 flex flex-col gap-1.5">
                  {cfg.sliding.map(([held, best], i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                      <Num value={held} min={1} width={64} onChange={(v) => edit((c) => { c.sliding[i][0] = v ?? 1; })} />
                      rounds held, best
                      <Num value={best} min={1} width={64} onChange={(v) => edit((c) => { c.sliding[i][1] = v ?? 1; })} />
                      count
                      {cfg.sliding.length > 1 && <RowBtn tone="danger" onClick={() => edit((c) => { c.sliding.splice(i, 1); })}>Remove</RowBtn>}
                    </div>
                  ))}
                  <button className={ADD_BTN} onClick={() => edit((c) => { c.sliding.push([1, 1]); })}>+ Add row</button>
                </div>
              )}
            </div>

            <div className={SUB_TITLE}>Clear round points</div>
            {yhSeries
              ? <p className="text-[13px] text-muted">Always on: this is a young horse series (see the Young horse tab).</p>
              : <Check label="Give clear round points (the young horse rule)" value={!!cfg.clearRound} onChange={(v) => edit((c) => { c.clearRound = v || undefined; })} />}

            <div className={SUB_TITLE}>Different scale at big events</div>
            <div className="flex flex-col gap-2">
              {overrides.map((o, i) => (
                <div key={i} className="rounded-md border border-line p-2.5">
                  <div className="flex flex-wrap items-center gap-2 mb-2 text-[13px] text-muted">
                    Use the
                    <select className={FIELD} value={o.scale} onChange={(e) => edit((c) => { c.scaleOverride[i].scale = e.target.value; })}>
                      <option value="premier">Premier scale</option>
                      <option value="grand_prix">Grand Prix scale</option>
                    </select>
                    at
                    <span className="ml-auto"><RowBtn tone="danger" onClick={() => edit((c) => { c.scaleOverride.splice(i, 1); if (!c.scaleOverride.length) delete c.scaleOverride; })}>Remove</RowBtn></span>
                  </div>
                  <KindChecks value={o.eventKinds} onChange={(v) => edit((c) => { c.scaleOverride[i].eventKinds = v; })} />
                  {!!(o.classNameContains || []).length && <p className="mt-1.5 text-[12px] text-faint">Also in classes named "{o.classNameContains.join('", "')}".</p>}
                </div>
              ))}
              <button className={ADD_BTN} onClick={() => edit((c) => { (c.scaleOverride ||= []).push({ scale: 'premier', eventKinds: ['national_championship'] }); })}>+ Add a different scale</button>
            </div>

            <div className={SUB_TITLE}>Extra points at big events</div>
            <div className="flex flex-col gap-2">
              {mults.map((m, i) => (
                <div key={i} className="rounded-md border border-line p-2.5">
                  <div className="flex flex-wrap items-center gap-2 mb-2 text-[13px] text-muted">
                    Points times
                    <Num value={m.mult} min={0.1} step={0.5} width={72} onChange={(v) => edit((c) => { c.multipliers[i].mult = v ?? 1; })} />
                    at
                    <span className="ml-auto"><RowBtn tone="danger" onClick={() => edit((c) => { c.multipliers.splice(i, 1); if (!c.multipliers.length) delete c.multipliers; })}>Remove</RowBtn></span>
                  </div>
                  <KindChecks value={m.eventKinds} onChange={(v) => edit((c) => { c.multipliers[i].eventKinds = v; })} />
                  {!!(m.eventNameContains || []).length && <p className="mt-1.5 text-[12px] text-faint">Also at events named "{m.eventNameContains.join('", "')}".</p>}
                </div>
              ))}
              <button className={ADD_BTN} onClick={() => edit((c) => { (c.multipliers ||= []).push({ mult: 2, eventKinds: ['national_championship'] }); })}>+ Add extra points</button>
            </div>

            <details className="mt-4">
              <summary className="cursor-pointer text-[12px] text-muted hover:text-white">More options</summary>
              <div className={SUB_TITLE}>Take results from other series instead</div>
              <p className="text-[12px] text-faint mb-1.5">Leave all unticked to use this series' own classes.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {allKeys.filter((k) => k !== skey && k !== WC_KEY).map((k) => (
                  <Check key={k} label={seriesName(k, names)} value={(cfg.sources || []).includes(k)}
                    onChange={(v) => edit((c) => {
                      const next = allKeys.filter((x) => (x === k ? v : (c.sources || []).includes(x)));
                      if (next.length) c.sources = next; else delete c.sources;
                    })} />
                ))}
              </div>
            </details>
          </>
        )}
        <div className="mt-4 border-t border-line pt-3">
          <RowBtn tone="danger" onClick={remove}>Remove {sum.name} from scoring</RowBtn>
        </div>
      </div>
    </details>
  );
}

export default function ScoringSeriesEditor({ ez, names, set }) {
  const [adding, setAdding] = useState('');
  const series = ez.series || {};
  const keys = Object.keys(series).filter((k) => k !== WC_KEY)
    .sort((a, b) => seriesName(a, names).localeCompare(seriesName(b, names)));
  const allKeys = [...new Set([...Object.keys(series), ...Object.keys(names || {})])];
  const missing = Object.keys(names || {}).filter((k) => !series[k] && k !== WC_KEY);
  return (
    <div className="flex flex-col gap-2">
      {keys.map((k) => (
        <SeriesCard key={k} skey={k} cfg={series[k]} ez={ez} names={names} allKeys={allKeys}
          edit={(fn) => set((n) => { fn(n.series[k]); })}
          remove={() => set((n) => { delete n.series[k]; })} />
      ))}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {missing.length ? (
          <>
            <Fld label="Add a series that has no rules yet">
              <select className={FIELD} value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Choose a series</option>
                {missing.map((k) => <option key={k} value={k}>{seriesName(k, names)}</option>)}
              </select>
            </Fld>
            <button className={ADD_BTN} disabled={!adding}
              onClick={() => { set((n) => { n.series ||= {}; n.series[adding] ||= { bestOf: 12, scale: 'show_rating' }; }); setAdding(''); }}>+ Add</button>
          </>
        ) : <p className="text-[12px] text-faint">Every series with results already has rules here.</p>}
      </div>
    </div>
  );
}
