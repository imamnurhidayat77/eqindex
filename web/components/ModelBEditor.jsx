'use client';
// Model B rating editor for /admin/rating, written for a non-technical admin:
// plain labels, percent inputs instead of raw multipliers, editable tables
// instead of "cm:pts" strings, and a sample round that recalculates live.
// The stored JSON shape is unchanged (see MODELB_DEFAULTS in lib/modelb.mjs).
import { useEffect, useRef, useState } from 'react';
import { FIELD, FormField } from './AdminForm';
import Dropdown from './Dropdown';
import { BTN_GHOST } from '../lib/admin-tokens';
import {
  MODELB_DEFAULTS, FAULT_STEPS, EVENT_KINDS, EVENT_TIERS, CLASS_FORMATS,
  heightPoints, roundBreakdown, pctChange, effectiveModelb,
} from '../lib/modelb.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v));
const isNum = (v) => v !== null && v !== '' && Number.isFinite(Number(v));
// Float noise guard: 0.29 * 100 must show 29, 29 / 100 must store 0.29.
const tidy = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const fmt = (n, places = 2) => (isNum(n) ? String(tidy(Number(n), places)) : '–');

// Text input for numbers: accepts "0,4" and "0.4", always shows a dot, and
// can show a stored multiplier as a percent (scale 100) or as a bonus
// (offset 1: 1.1 shows as 10). Blank or junk stores null, which the page's
// checks flag, instead of silently snapping back to a default.
function NumberInput({ value, onChange, scale = 1, offset = 0, suffix, invalid, label, className = '' }) {
  const shown = (v) => (isNum(v) ? String(tidy((Number(v) - offset) * scale, 4)) : '');
  const [text, setText] = useState(shown(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(shown(value)); }, [value, scale, offset]);
  const change = (raw) => {
    setText(raw);
    const t = raw.trim().replace(',', '.');
    const n = Number(t);
    onChange(t === '' || !Number.isFinite(n) ? null : tidy(n / scale + offset, 6));
  };
  return (
    <span className={`relative flex min-w-0 ${className}`}>
      <input
        className={`${FIELD} w-full tabular-nums ${suffix ? 'pr-9' : ''} ${invalid ? 'border-blood/70' : ''}`}
        inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={invalid || undefined}
        value={text} onChange={(e) => change(e.target.value)}
        onFocus={() => { editing.current = true; }}
        onBlur={() => { editing.current = false; setText(shown(value)); }}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-faint">{suffix}</span>}
    </span>
  );
}

// One labelled number: FormField + NumberInput + its error.
function Num({ label, hint, path, errors, get, set, ...rest }) {
  return (
    <FormField label={label} hint={hint} error={errors[path]}>
      <NumberInput value={get(path)} onChange={(v) => set(path, v)} invalid={!!errors[path]} label={label} {...rest} />
    </FormField>
  );
}

function Section({ id, title, description, children }) {
  return (
    <section id={id} className="mb-6 scroll-mt-20 overflow-hidden rounded-xl border border-line bg-card">
      <header className="border-b border-line px-5 py-4 md:px-6">
        <h2 className="text-[15px] font-semibold text-white">{title}</h2>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">{description}</p>
      </header>
      <div className="px-5 py-5 md:px-6">{children}</div>
    </section>
  );
}

const Example = ({ children }) => (
  <p className="mt-4 rounded-md border border-line bg-white/[0.02] px-3 py-2 text-[12px] leading-relaxed text-muted">{children}</p>
);

// Toggle chips for "which events belong to this group".
function Chips({ options, selected, onToggle, label }) {
  const known = new Set(options.map(([v]) => v));
  const all = [...options, ...selected.filter((v) => !known.has(v)).map((v) => [v, v])];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {all.map(([v, text]) => {
        const on = selected.includes(v);
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onToggle(v)}
            className={`rounded-md border px-2 py-1 text-[12px] transition-colors duration-150 ease-out ${on ? 'border-gold/50 bg-goldbg text-gold' : 'border-line text-muted hover:text-body'}`}>
            {on && <span aria-hidden="true">✓ </span>}{text}
          </button>
        );
      })}
    </div>
  );
}

const TH = 'pb-2 pr-3 text-left text-[12px] font-medium text-muted';
const TD = 'py-1.5 pr-3 align-top';

const EVENT_GROUPS = [
  { key: 'HOY', name: 'Horse of the Year', list: 'HOY', options: EVENT_KINDS },
  { key: 'Finals', name: 'Finals and championships', list: 'Finals', options: EVENT_KINDS },
  { key: 'Premier', name: 'Premier shows', list: 'PremierTiers', options: EVENT_TIERS },
  { key: 'Other', name: 'Every other show' },
];

export default function ModelBEditor({ draft, setDraft, errors }) {
  const mb = effectiveModelb(draft);
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), mb);
  const edit = (fn) => setDraft((prev) => {
    const next = clone(prev || {});
    next.modelb ||= clone(MODELB_DEFAULTS);
    next.modelb.rankWindows ||= clone(MODELB_DEFAULTS.rankWindows);
    fn(next.modelb);
    return next;
  });
  const set = (path, v) => edit((m) => {
    const keys = path.split('.');
    const last = keys.pop();
    const parent = keys.reduce((o, k) => (o[k] ??= {}), m);
    parent[last] = v;
  });
  const p = { errors, get, set };

  const rows = mb.heightBase || [];
  const lowest = rows.reduce((lo, [h]) => (isNum(h) && Number(h) < lo ? Number(h) : lo), Infinity);
  const lowExample = Number.isFinite(lowest) ? Math.max(0, lowest - 10) : null;
  const field = Number(mb.fieldFull) || 50;
  const placeBonus = (place, starters) => (starters > 1 && isNum(mb.placeK) && isNum(mb.placeExp)
    ? mb.placeK * Math.pow((starters - place) / (starters - 1), mb.placeExp) : null);
  const sizeWeight = (n) => mb.fieldBase + (1 - mb.fieldBase) * Math.min(1, Math.log(Math.max(n, 2)) / Math.log(field));
  const formats = Object.keys(mb.classTypeMult || {});
  const unusedFormats = CLASS_FORMATS.filter((f) => !formats.includes(f));

  return (
    <>
      <Section id="mb-height" title="Points for fence height"
        description="Every round starts from the points for its fence height. A class gets the points of the highest row at or below its height, so a 112 cm class uses the 110 cm row.">
        {errors.heightBase && <p className="mb-3 text-[12px] text-blood">{errors.heightBase}</p>}
        <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 2xl:grid-cols-3">
          {rows.map(([h, pts], i) => {
            const hErr = errors[`heightBase.${i}.0`];
            const pErr = errors[`heightBase.${i}.1`];
            const name = isNum(h) ? `${h} cm` : `row ${i + 1}`;
            return (
              <li key={i}>
                <div className="flex items-center gap-2">
                  <NumberInput className="w-28" value={h} suffix="cm" label={`Height, row ${i + 1}`} invalid={!!hErr}
                    onChange={(v) => edit((m) => { m.heightBase[i][0] = v; })} />
                  <span className="text-faint" aria-hidden="true">→</span>
                  <NumberInput className="w-28" value={pts} suffix="pts" label={`Points for ${name}`} invalid={!!pErr}
                    onChange={(v) => edit((m) => { m.heightBase[i][1] = v; })} />
                  <button type="button" className={`${BTN_GHOST} h-9 disabled:opacity-30`} aria-label={`Remove ${name}`}
                    onClick={() => edit((m) => { m.heightBase.splice(i, 1); })} disabled={rows.length <= 1}>✕</button>
                </div>
                {(hErr || pErr) && <p className="mt-1 text-[12px] text-blood">{hErr || pErr}</p>}
              </li>
            );
          })}
        </ul>
        <button type="button" className={`${BTN_GHOST} mt-1 text-body`}
          onClick={() => edit((m) => {
            const top = m.heightBase.reduce((hi, [h]) => (isNum(h) ? Math.max(hi, Number(h)) : hi), 0);
            m.heightBase.push([top ? top + 5 : null, null]);
          })}>+ Add height</button>

        <div className="mt-6 border-t border-line pt-5">
          <p className="text-[13px] font-semibold text-white">Classes lower than the table{Number.isFinite(lowest) ? ` (under ${lowest} cm)` : ''}</p>
          <p className="mt-1 mb-4 max-w-2xl text-[13px] leading-relaxed text-muted">Points come from a straight line instead: start from the points at the reference height, then add (or take away) a fixed amount for every cm above (or below) it.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Num {...p} label="Reference height" path="lowHeight.fromCm" suffix="cm" />
            <Num {...p} label="Points at that height" path="lowHeight.base" suffix="pts" />
            <Num {...p} label="Points per extra cm" path="lowHeight.perCm" suffix="pts" />
          </div>
          {lowExample !== null && isNum(mb.lowHeight?.base) && isNum(mb.lowHeight?.fromCm) && isNum(mb.lowHeight?.perCm) && (
            <Example>Example: a {lowExample} cm class starts from <b className="text-body">{fmt(heightPoints(mb, lowExample), 1)} points</b>.</Example>
          )}
        </div>
      </Section>

      <Section id="mb-faults" title="Faults and eliminations"
        description="Faults in round 1 cut the points. Each box is the share of points the rider keeps. A rider who retired after finishing round 1 is scored on their round 1 faults.">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {FAULT_STEPS.map((k) => (
            <Num key={k} {...p} label={k === '0' ? 'Clear' : `${k} fault${k === '1' ? '' : 's'}`} path={`faults.${k}`} scale={100} suffix="%" />
          ))}
          <Num {...p} label="Over 16" path="faults.over16" scale={100} suffix="%" />
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Eliminated or retired" hint="With no finished round. Share of points kept." path="elimMult" scale={100} suffix="%" />
        </div>
      </Section>

      <Section id="mb-placing" title="Placing bonus"
        description="Riders who place higher get extra points. The winner gets the full bonus, last place gets none, and everyone in between gets a share.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Winner's bonus" hint="Extra points for 1st place." path="placeK" scale={100} suffix="%" />
          <Num {...p} label="Bonus curve" hint="1 = shrinks evenly down the order. Higher = only the top few get much." path="placeExp" />
          <Num {...p} label="Bonus for a one-horse class" hint="Used when only one horse started." path="fieldMinBonus" scale={100} offset={1} suffix="%" />
        </div>
        {isNum(placeBonus(1, 20)) && (
          <Example>In a class of 20: 1st gets +{fmt(placeBonus(1, 20) * 100, 0)}%, 2nd +{fmt(placeBonus(2, 20) * 100, 0)}%, 5th +{fmt(placeBonus(5, 20) * 100, 0)}%, 10th +{fmt(placeBonus(10, 20) * 100, 0)}%, 20th +0%.</Example>
        )}
      </Section>

      <Section id="mb-field" title="Class size"
        description="Beating a big field is worth more than winning a small one. Small classes count for part of their points, rising until the class is big enough to count in full.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Smallest class counts" hint="Starting share, before any starters are counted." path="fieldBase" scale={100} suffix="%" />
          <Num {...p} label="Full points from" hint="Starters needed to count 100%." path="fieldFull" suffix="starters" />
        </div>
        {isNum(mb.fieldBase) && isNum(mb.fieldFull) && Number(mb.fieldFull) >= 2 && (
          <Example>A class of 3 counts {fmt(sizeWeight(3) * 100, 0)}%, 10 counts {fmt(sizeWeight(10) * 100, 0)}%, 25 counts {fmt(sizeWeight(25) * 100, 0)}%, {mb.fieldFull} or more count 100%.</Example>
        )}
      </Section>

      <Section id="mb-difficulty" title="Course difficulty"
        description="A course where few riders go clear is harder, so it is worth more. When half the field goes clear the points do not change.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Biggest change" hint="Up when nobody goes clear, down when everyone does." path="diffK" scale={50} suffix="±%" />
        </div>
        {isNum(mb.diffK) && (
          <Example>Nobody clear: {pctChange(1 + mb.diffK * 0.5)}. Half clear: no change. Everyone clear: {pctChange(1 - mb.diffK * 0.5)}.</Example>
        )}
      </Section>

      <Section id="mb-event" title="Event type"
        description="Bigger shows count for more. Tick which events belong to each group. An event in more than one group uses the first one in this list.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead><tr><th className={TH}>Group</th><th className={`${TH} w-36`}>Points count</th><th className={TH}>Which events</th></tr></thead>
            <tbody>
              {EVENT_GROUPS.map((g) => (
                <tr key={g.key} className="border-t border-rowline">
                  <td className={`${TD} py-3 text-[13px] text-body`}>{g.name}</td>
                  <td className={`${TD} py-3`}>
                    <NumberInput value={get(`eventMult.${g.key}`)} scale={100} suffix="%" label={`${g.name}: points count`}
                      invalid={!!errors[`eventMult.${g.key}`]} onChange={(v) => set(`eventMult.${g.key}`, v)} />
                    {errors[`eventMult.${g.key}`] && <p className="mt-1 text-[12px] text-blood">{errors[`eventMult.${g.key}`]}</p>}
                  </td>
                  <td className={`${TD} py-3`}>
                    {g.list ? (
                      <>
                        {g.key === 'Premier' && <p className="mb-1.5 text-[12px] text-faint">By calendar tier</p>}
                        <Chips label={`Events in ${g.name}`} options={g.options} selected={mb.eventProfiles?.[g.list] || []}
                          onToggle={(v) => edit((m) => {
                            m.eventProfiles ||= {};
                            const list = m.eventProfiles[g.list] || [];
                            m.eventProfiles[g.list] = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
                          })} />
                      </>
                    ) : <span className="text-[13px] text-muted">Anything not in a group above</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="mb-format" title="Class format"
        description="Some formats count for less, for example speed classes. Formats not listed here count 100%.">
        {formats.length > 0 && (
          <table className="w-full max-w-md">
            <thead><tr><th className={TH}>Format</th><th className={`${TH} w-36`}>Points count</th><th className="w-10"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {formats.map((f) => (
                <tr key={f}>
                  <td className={`${TD} pt-3.5 text-[13px] text-body`}>{f}</td>
                  <td className={TD}>
                    <NumberInput value={mb.classTypeMult[f]} scale={100} suffix="%" label={`${f}: points count`}
                      invalid={!!errors[`classTypeMult.${f}`]} onChange={(v) => edit((m) => { m.classTypeMult[f] = v; })} />
                    {errors[`classTypeMult.${f}`] && <p className="mt-1 text-[12px] text-blood">{errors[`classTypeMult.${f}`]}</p>}
                  </td>
                  <td className={TD}>
                    <button type="button" className={`${BTN_GHOST} h-9`} aria-label={`Remove ${f}`}
                      onClick={() => edit((m) => { delete m.classTypeMult[f]; })}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {unusedFormats.length > 0 && (
          <div className="mt-2">
            <Dropdown variant="input" value="" placeholder="+ Add a format" ariaLabel="Add a format"
              options={unusedFormats.map((f) => ({ value: f, label: f }))}
              onSelect={(o) => edit((m) => { m.classTypeMult ||= {}; m.classTypeMult[o.value] = 1; })} />
          </div>
        )}
      </Section>

      <Section id="mb-dc" title="Double clear bonus"
        description="Extra points for a rider who is clear in round 1 and clear again in the jump-off or round 2.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Bonus" path="dcBonus" scale={100} offset={1} suffix="%" />
        </div>
      </Section>

      <Section id="mb-rankings" title="Rankings"
        description="How round points add up on the leaderboards. This does not change the points of any single round.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num {...p} label="Rounds counted in standings" hint="Each horse and rider pair keeps their best this many rounds." path="bestN" suffix="rounds" />
        </div>
        <div className="mt-6 overflow-x-auto">
          <p className="mb-1 text-[13px] font-semibold text-white">Form rankings</p>
          <p className="mb-3 max-w-2xl text-[13px] leading-relaxed text-muted">Rank horses and riders on recent form. Riders are counted across all their horses.</p>
          <table className="w-full min-w-[480px] max-w-2xl">
            <thead><tr>
              <th className={TH}><span className="sr-only">Who</span></th>
              <th className={TH}>Recent rounds looked at</th>
              <th className={TH}>Worst rounds ignored</th>
              <th className={TH}>Rounds needed to be ranked</th>
            </tr></thead>
            <tbody>
              {['horse', 'rider'].map((who) => (
                <tr key={who}>
                  <td className={`${TD} pt-3.5 text-[13px] text-body`}>{who === 'horse' ? 'Horses' : 'Riders'}</td>
                  {['last', 'drop', 'min'].map((f) => {
                    const path = `rankWindows.${who}.${f}`;
                    return (
                      <td key={f} className={TD}>
                        <NumberInput value={get(path)} label={`${who === 'horse' ? 'Horses' : 'Riders'}: ${{ last: 'recent rounds looked at', drop: 'worst rounds ignored', min: 'rounds needed to be ranked' }[f]}`}
                          invalid={!!errors[path]} onChange={(v) => set(path, v)} />
                        {errors[path] && <p className="mt-1 text-[12px] text-blood">{errors[path]}</p>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {['horse', 'rider'].every((w) => ['last', 'drop', 'min'].every((f) => isNum(get(`rankWindows.${w}.${f}`)))) && (
            <Example>A horse is ranked on its last {get('rankWindows.horse.last')} rounds minus the worst {get('rankWindows.horse.drop')}, once it has at least {get('rankWindows.horse.min')} rounds.</Example>
          )}
        </div>
      </Section>
    </>
  );
}

// ---- Sample round: what one round scores with the weights on screen ----
const SAMPLE = { heightCm: 120, faults: 0, eliminated: false, place: 1, starters: 20, clearRate: 0.5, eventKind: 'regular', tier: 'Premier', format: 'Jump-off', doubleClear: false };
const STEPS = {
  base: ['Height points', 'mb-height'], faults: ['Faults', 'mb-faults'], place: ['Placing', 'mb-placing'],
  field: ['Class size', 'mb-field'], difficulty: ['Difficulty', 'mb-difficulty'], event: ['Event', 'mb-event'],
  format: ['Format', 'mb-format'], doubleClear: ['Double clear', 'mb-dc'],
};

function SampleInput({ label, children }) {
  return <label className="flex min-w-0 flex-col gap-1.5"><span className="text-[12px] text-muted">{label}</span>{children}</label>;
}

export function SampleRound({ draft, hasErrors }) {
  const mb = effectiveModelb(draft);
  const [r, setR] = useState(SAMPLE);
  const put = (k) => (v) => setR((prev) => ({ ...prev, [k]: v }));
  const n = (k) => (v) => setR((prev) => ({ ...prev, [k]: isNum(v) ? Number(v) : prev[k] }));
  const calc = roundBreakdown(mb, { ...r, doubleClear: r.doubleClear && r.faults === 0 });
  const groupName = { HOY: 'Horse of the Year', Finals: 'Finals', Premier: 'Premier', Other: 'Other show' };

  return (
    <section className="rounded-xl border border-line bg-card" aria-labelledby="sample-title">
      <header className="border-b border-line px-5 py-4">
        <h2 id="sample-title" className="text-[15px] font-semibold text-white">Try a round</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">Points with the settings on this page, before you save. Change the round to test.</p>
      </header>
      <div className="grid grid-cols-2 gap-3 px-5 py-4">
        <SampleInput label="Fence height"><NumberInput value={r.heightCm} suffix="cm" label="Fence height" onChange={n('heightCm')} /></SampleInput>
        <SampleInput label="Round 1 faults"><NumberInput value={r.faults} label="Round 1 faults" onChange={n('faults')} /></SampleInput>
        <SampleInput label="Placed"><NumberInput value={r.place} label="Placed" onChange={n('place')} /></SampleInput>
        <SampleInput label="Starters"><NumberInput value={r.starters} label="Starters" onChange={n('starters')} /></SampleInput>
        <SampleInput label="Went clear"><NumberInput value={r.clearRate} scale={100} suffix="%" label="Share of starters that went clear" onChange={n('clearRate')} /></SampleInput>
        <SampleInput label="Format">
          <Dropdown variant="input" block value={r.format} ariaLabel="Format" options={CLASS_FORMATS.map((f) => ({ value: f, label: f }))} onSelect={(o) => put('format')(o.value)} />
        </SampleInput>
        <SampleInput label="Event">
          <Dropdown variant="input" block value={r.eventKind} ariaLabel="Event" options={EVENT_KINDS.map(([value, label]) => ({ value, label }))} onSelect={(o) => put('eventKind')(o.value)} />
        </SampleInput>
        <SampleInput label="Calendar tier">
          <Dropdown variant="input" block value={r.tier} ariaLabel="Calendar tier" options={EVENT_TIERS.map(([value, label]) => ({ value, label }))} onSelect={(o) => put('tier')(o.value)} />
        </SampleInput>
        <label className="col-span-2 flex items-center gap-2 text-[13px] text-body">
          <input type="checkbox" className="h-4 w-4 accent-gold" checked={r.eliminated} onChange={(e) => put('eliminated')(e.target.checked)} />
          Eliminated or retired
        </label>
        <label className={`col-span-2 flex items-center gap-2 text-[13px] ${r.faults === 0 && !r.eliminated ? 'text-body' : 'text-faint'}`}>
          <input type="checkbox" className="h-4 w-4 accent-gold" disabled={r.faults !== 0 || r.eliminated} checked={r.doubleClear && r.faults === 0 && !r.eliminated} onChange={(e) => put('doubleClear')(e.target.checked)} />
          Clear again in the jump-off
        </label>
      </div>
      <div className="border-t border-line px-5 py-4">
        <table className="w-full text-[13px]">
          <tbody>
            {calc.steps.map((s) => (
              <tr key={s.key}>
                <td className="py-1 text-muted">
                  <a className="underline decoration-transparent underline-offset-4 hover:text-body hover:decoration-line" href={`#${STEPS[s.key][1]}`}>{STEPS[s.key][0]}</a>
                  {s.key === 'event' && <span className="text-faint"> · {groupName[s.profile]}</span>}
                </td>
                <td className="py-1 text-right tabular-nums text-body">
                  {s.key === 'base' ? `${fmt(s.value, 1)} pts` : s.key === 'faults' ? `keeps ${fmt(s.value * 100, 1)}%` : pctChange(s.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
          <span className="text-[13px] text-muted">Round points</span>
          <span className="font-display text-[24px] font-semibold tabular-nums text-gold">{hasErrors || calc.total === null ? '–' : fmt(calc.total, 1)}</span>
        </div>
        {hasErrors && <p className="mt-1 text-[12px] text-blood">Fix the highlighted fields to see the points.</p>}
      </div>
    </section>
  );
}
