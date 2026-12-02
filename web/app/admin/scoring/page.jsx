'use client';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN_PRIMARY, BTN_DANGER, badge, BADGE } from '../../../lib/admin-tokens';
import { FIELD, FormField } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { AdminFormSk, AdminCardsSk } from '../../../components/Skeletons';
import { RowBtn } from '../../../components/TableBits';
import Modal, { ConfirmDialog } from '../../../components/Modal';
import { Sec, Fld, Num, Txt, Check, csvGet, csvSet, parsePairs, fmtSliding, parseSliding, fmtMult, parseMult, fmtOverride, parseOverride, MODELB_DEFAULTS, ModelBSummary } from '../../../components/ScoringForms';
import { TrashIcon } from '../../../components/AdminTable';
import { nzDateTime } from '../../../lib/dates';
import { rulesChanges, seriesName, divisionRange, WC_KEY } from '../../../lib/scoring-summary.mjs';
import ScoringReadout from '../../../components/ScoringReadout';

// Earlier versions shown before "Show older" (rating saves add one each time).
const OLD_SHOWN = 4;

const stBadge = (s) => s === 'active' ? badge(BADGE.green) : s === 'draft' ? badge(BADGE.goldfill) : badge(BADGE.gray);

const TABS = [
  ['divisions', 'Divisions'], ['scales', 'Scales'], ['rules', 'Rules'], ['younghorse', 'Young horse'], ['series', 'Series'], ['worldcup', 'World Cup'],
];
// FEI World Cup NZ League runs its own scoring (own tab, never the generic
// series editor: that one cannot round-trip the event-name multiplier).
const WC_DEFAULTS = {
  byRider: true, bestOf: 3, scale: 'none', table: [20, 17, 15, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  placesCounted: 16, zeroFaultThreshold: null, moveUp: true,
  multipliers: [{ eventKinds: [], eventNameContains: ['final'], mult: 1.5 }],
};
const EVENT_KINDS = ['regular', 'national_championship', 'series_final', 'islands', 'hoy', 'national_young_horse'];

// Read-only summary of a rules params object (defaults or any version).
function RulesSummary({ p }) {
  if (!p) return null;
  if ((p.mode || 'eqindex') === 'esnz') return (<>
    <EsnzSummary ez={p.esnz || {}} divisions={p.divisions} />
    {p.modelb && <ModelBSummary mb={p.modelb} />}
  </>);
  const divs = p.divisions || [];
  const pts = p.points || {};
  const bt = p.bestTen || {};
  const st = p.status || {};
  const aw = p.awards || {};
  const row = 'flex justify-between gap-3 py-1 border-b border-rowline/60 last:border-0 text-[13px]';
  return (
    <div className="mt-2.5 rounded-lg border border-line bg-card2/40 p-3.5 text-muted">
      <div className="flex flex-wrap gap-1.5 mb-2.5">
        {divs.map((d) => (
          <span key={d.key} className="inline-flex items-center gap-1.5 rounded border border-line px-2 py-[3px] text-[12px]"
            title={divisionRange(d)}>
            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: d.color || '#888' }} />
            <b className="text-body">{d.label}</b> {divisionRange(d)}
          </span>
        ))}
      </div>
      <div className={row}><span>Points</span><span className="text-body text-right">clear {pts.clear} · double {pts.doubleBonus} · placing {(pts.placing || []).join('/')} · cap {pts.classMax} (2-phase {pts.twoPhaseMax}, 1-round {pts.singleRoundMax})</span></div>
      <div className={row}><span>Best-ten</span><span className="text-body text-right">top {bt.n} · min field {bt.minField}{bt.riderLimitPerClass ? ' · 1 round/rider/class' : ''}</span></div>
      <div className={row}><span>Status routes</span><span className="text-body text-right">{st.clearRoute} clears · {st.consecutiveRoute} consecutive · {st.participationTop}/{st.participationWindow} recent · step {st.stepDownPerSeason}/season</span></div>
      <div className={row}><span>Awards</span><span className="text-body text-right">min {aw.minStarts} starts · tiebreak {aw.tiebreakMinStarts}</span></div>
    </div>
  );
}

function EsnzSummary({ ez, divisions }) {
  const row = 'flex justify-between gap-3 py-1 border-b border-rowline/60 last:border-0 text-[13px]';
  const series = ez.series || {};
  return (
    <div className="mt-2.5 rounded-lg border border-line bg-card2/40 p-3.5 text-muted">
      <div className="mb-2"><span className="inline-flex items-center rounded-md bg-card2 px-2 py-0.5 text-[12px] font-medium text-muted">Series scoring · {ez.scope === 'all_classes' ? 'all classes score' : 'series classes only'}</span></div>
      <div className={row}><span>Divisions</span><span className="text-body text-right">{(divisions || []).map((d) => d.label).join(' · ') || 'None'}</span></div>
      <div className={row}><span>Grand Prix scale</span><span className="text-body text-right">{(ez.scales?.grand_prix || []).join(' / ')}</span></div>
      <div className={row}><span>Premier scale</span><span className="text-body text-right">{(ez.scales?.premier || []).join(' / ')}</span></div>
      <div className={row}><span>Rules</span><span className="text-body text-right">top {ez.placesCounted} · zero at {ez.zeroFaultThreshold ?? 'off'} faults · equal share {ez.shareEqualPlacings === false ? 'off' : 'on'} · nomination {ez.nominationRule === false ? 'off' : 'on'}</span></div>
      <div className={row}><span>Young-horse clear</span><span className="text-body text-right">{ez.youngHorse?.enabled === false ? 'off' : `${ez.youngHorse?.firstClear}/${ez.youngHorse?.doubleClearTotal} on ${(ez.youngHorse?.seriesKeys || []).join(', ') || 'none'}`}</span></div>
      <div className={row}><span>Series configured</span><span className="text-body text-right">{Object.keys(series).length}</span></div>
    </div>
  );
}

// ---- Series draft editor (no raw JSON; formatters live in ScoringForms) ----

function EsnzSections({ draft, setDraft, tab }) {
  const set = (fn) => setDraft((prev) => {
    const next = JSON.parse(JSON.stringify(prev || {}));
    next.mode = 'esnz';
    next.esnz ||= {};
    fn(next.esnz);
    return next;
  });
  const ez = (draft || {}).esnz || {};
  const series = ez.series || {};
  if (!draft) return <AdminFormSk rows={4} />;
  return (
    <>
      {tab === 'divisions' && <DivisionsEditor draft={draft} set={set} />}
      {tab === 'scales' && (<Sec title="Placing scales" hint="Points per placing, 1st to last scoring place. The number of boxes must match places counted. Changes go live when this draft is put live.">
        <div className="flex flex-wrap gap-4 items-end">
          {['grand_prix', 'premier'].map((k) => (
            <Fld key={k} label={k === 'grand_prix' ? 'Grand Prix scale' : 'Premier scale'}>
              <span className="flex gap-1.5">
                {(ez.scales?.[k] || []).map((v, i) => (
                  <Num key={i} value={v} min={0} width={64} onChange={(nv) => set((n) => { n.scales[k][i] = nv ?? 0; })} />
                ))}
              </span>
            </Fld>
          ))}
          <Fld label="Places counted"><Num value={ez.placesCounted} min={1} width={64} onChange={(v) => set((n) => { n.placesCounted = v ?? 6; })} /></Fld>
        </div>
      </Sec>)}
      {tab === 'rules' && (<Sec title="General rules" hint="The first setting is the big switch: only series classes score, or every class scores on its show's scale.">
        <div className="flex flex-wrap gap-3 items-end">
          <Fld label="Which classes score">
            <select className={FIELD} value={ez.scope || 'series_only'}
              onChange={(e) => set((n) => { n.scope = e.target.value; })}>
              <option value="series_only">Only series classes score (strict)</option>
              <option value="all_classes">Every class scores on its show's scale</option>
            </select>
          </Fld>
          <Fld label="Zero at faults ≥"><Num value={ez.zeroFaultThreshold} min={1} width={72} onChange={(v) => set((n) => { n.zeroFaultThreshold = v; })} /></Fld>
          <span className="pb-1"><Check value={ez.shareEqualPlacings !== false} label="Equal placings share points (half-up rounding)"
            onChange={(v) => set((n) => { n.shareEqualPlacings = v; })} /></span>
          <span className="pb-1"><Check value={ez.nominationRule !== false} label="First-horse nomination (series points only for the nominated horse)"
            onChange={(v) => set((n) => { n.nominationRule = v; })} /></span>
        </div>
        <div className="text-[12px] text-faint mt-2">Event kinds for overrides/multipliers: {EVENT_KINDS.join(', ')}</div>
      </Sec>)}
      {tab === 'younghorse' && (<Sec title="Young-horse clear points" hint="First-round clear and double-clear totals (double = total, not added). Applies to the series keys below, plus any series with clearRound on.">
        <div className="flex flex-wrap gap-3 items-end">
          <span className="pb-1"><Check value={ez.youngHorse?.enabled !== false} label="Enabled"
            onChange={(v) => set((n) => { n.youngHorse.enabled = v; })} /></span>
          <Fld label="First-round clear"><Num value={ez.youngHorse?.firstClear} min={0} width={72} onChange={(v) => set((n) => { n.youngHorse.firstClear = v ?? 4; })} /></Fld>
          <Fld label="Double-clear total"><Num value={ez.youngHorse?.doubleClearTotal} min={0} width={72} onChange={(v) => set((n) => { n.youngHorse.doubleClearTotal = v ?? 6; })} /></Fld>
          <Fld label="Series keys (comma separated)"><Txt value={csvGet(ez.youngHorse?.seriesKeys)} placeholder="five-yo-series, six-yo-series, seven-yo-series"
            onChange={(v) => set((n) => { n.youngHorse.seriesKeys = csvSet(v); })} /></Fld>
        </div>
      </Sec>)}
      {tab === 'series' && (<Sec title="Per-series rules" hint="bestOf XOR sliding table. Scale: show_rating follows the show tier. Multipliers/overrides as kind:mult pairs (kinds joined by +).">
        <div className="flex flex-col gap-3">
          {Object.entries(series).filter(([key]) => key !== WC_KEY).map(([key, cfg]) => (
            <div key={key} className="rounded border border-line p-3">
              <div className="flex items-center gap-2 mb-2">
                <b className="text-[13px]">{key}</b>
                <span className="ml-auto"><RowBtn onClick={() => set((n) => { delete n.series[key]; })} tone="danger">Remove</RowBtn></span>
              </div>
              <div className="flex flex-wrap gap-3 items-end">
                <Fld label="Best of (N)"><Num value={cfg.bestOf} min={1} width={64} onChange={(v) => set((n) => { n.series[key].bestOf = v; })} /></Fld>
                <Fld label="or sliding held:count,…"><Txt value={fmtSliding(cfg.sliding)} placeholder="15:10, 14:9, …" width={220}
                  onChange={(v) => set((n) => { n.series[key].sliding = parseSliding(v).length ? parseSliding(v) : undefined; })} /></Fld>
                <Fld label="Scale">
                  <select className={FIELD} value={cfg.scale || 'show_rating'}
                    onChange={(e) => set((n) => { n.series[key].scale = e.target.value; })}>
                    {['show_rating', 'grand_prix', 'premier', 'none'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Fld>
                <Fld label="Major scale"><Txt value={cfg.majorScale || ''} placeholder="grand_prix"
                  onChange={(v) => set((n) => { n.series[key].majorScale = v || undefined; })} /></Fld>
                <span className="pb-1"><Check value={!!cfg.clearRound} label="Clear-round points"
                  onChange={(v) => set((n) => { n.series[key].clearRound = v || undefined; })} /></span>
              </div>
              <div className="flex flex-wrap gap-3 items-end mt-2">
                <Fld label="Multipliers kind:mult,…"><Txt value={fmtMult(cfg.multipliers)} placeholder="national_championship:2, series_final+hoy:1.5" width={300}
                  onChange={(v) => set((n) => { n.series[key].multipliers = parseMult(v).length ? parseMult(v) : undefined; })} /></Fld>
                <Fld label="Scale override kind:scale,…"><Txt value={fmtOverride(cfg.scaleOverride)} placeholder="series_final+hoy:premier" width={300}
                  onChange={(v) => set((n) => { n.series[key].scaleOverride = parseOverride(v).length ? parseOverride(v) : undefined; })} /></Fld>
                <Fld label="Sources (aggregate)"><Txt value={csvGet(cfg.sources)} placeholder="grand-prix-series, …"
                  onChange={(v) => set((n) => { n.series[key].sources = csvSet(v).length ? csvSet(v) : undefined; })} /></Fld>
              </div>
            </div>
          ))}
          <AddSeriesKey set={set} />
        </div>
      </Sec>)}
      {tab === 'worldcup' && <WorldCupEditor cfg={series[WC_KEY]} set={set} />}
    </>
  );
}

// World Cup league scoring: placing table, best-of, Final multiplier,
// fault cut-off. Stored under esnz.series['world-cup-series'].
function WorldCupEditor({ cfg, set }) {
  const edit = (fn) => set((n) => {
    n.series ||= {};
    n.series[WC_KEY] ||= structuredClone(WC_DEFAULTS);
    fn(n.series[WC_KEY]);
    n.series[WC_KEY].placesCounted = n.series[WC_KEY].table.length;
  });
  if (!cfg) {
    return (
      <Sec title="FEI World Cup NZ League" hint="Not set up in this draft yet. Start from the NZ League rules: 20/17/15/13/12 then one point less per place, best 3, Final x1.5.">
        <button onClick={() => edit(() => {})}
          className="rounded-md border border-line px-3 py-2 text-[13px] text-body hover:text-white bg-none cursor-pointer transition-colors">Set up World Cup scoring</button>
      </Sec>
    );
  }
  const table = cfg.table || [];
  const finalRule = (cfg.multipliers || [])[0] || { eventKinds: [], eventNameContains: ['final'], mult: 1 };
  const setFinal = (patch) => edit((c) => { c.multipliers = [{ ...finalRule, eventKinds: [], ...patch }]; });
  return (
    <>
      <Sec title="Placing points" hint="Points per placing, 1st to last scoring place. Places counted follows the length of this list.">
        <div className="flex flex-wrap gap-1.5 items-end">
          {table.map((v, i) => (
            <Fld key={i} label={`${i + 1}`}>
              <Num value={v} min={0} width={56} onChange={(nv) => edit((c) => { c.table[i] = nv ?? 0; })} />
            </Fld>
          ))}
          <RowBtn onClick={() => edit((c) => { c.table.push(0); })}>+ Place</RowBtn>
          {table.length > 1 && <RowBtn tone="danger" onClick={() => edit((c) => { c.table.pop(); })}>Remove last</RowBtn>}
        </div>
      </Sec>
      <Sec title="Standings" hint="The league ranks riders, so a rider's best rounds count across all their horses. Equal totals: more wins first, then more 2nd places, and so on.">
        <div className="flex flex-wrap gap-4 items-end">
          <Fld label="Best of (rounds)"><Num value={cfg.bestOf} min={1} width={64} onChange={(v) => edit((c) => { c.bestOf = v ?? 1; })} /></Fld>
          <Fld label="Final multiplier"><Num value={finalRule.mult} min={0.1} step={0.5} width={72} onChange={(v) => setFinal({ mult: v ?? 1 })} /></Fld>
          <Fld label="Final = event name contains"><Txt value={csvGet(finalRule.eventNameContains)} placeholder="final" width={180}
            onChange={(v) => setFinal({ eventNameContains: csvSet(v).length ? csvSet(v) : ['final'] })} /></Fld>
          <Fld label="No points at faults ≥ (empty = off)"><Num value={cfg.zeroFaultThreshold} min={1} width={72}
            onChange={(v) => edit((c) => { c.zeroFaultThreshold = v ?? null; })} /></Fld>
          <span className="pb-1"><Check value={cfg.byRider !== false} label="Rank per rider (all horses)"
            onChange={(v) => edit((c) => { c.byRider = v; })} /></span>
          <span className="pb-1"><Check value={!!cfg.moveUp} label="Riders below a second (not nominated) horse move up"
            onChange={(v) => edit((c) => { c.moveUp = v; })} /></span>
        </div>
      </Sec>
    </>
  );
}

function AddSeriesKey({ set }) {
  const [v, setV] = useState('');
  return (
    <div className="flex gap-2 items-end">
      <Fld label="New series key"><Txt value={v} placeholder="e.g. pro-am-series" width={220} onChange={setV} /></Fld>
      <button onClick={() => { const k = v.trim(); if (k) set((n) => { n.series ||= {}; n.series[k] ||= { bestOf: 12, scale: 'show_rating' }; }); setV(''); }}
        className="rounded-md border border-line px-3 py-2 text-[13px] text-body hover:text-white bg-none cursor-pointer transition-colors">+ Add series</button>
    </div>
  );
}

// Shared divisions editor (height bands) — used by both modes.
// Divisions are display/award bands; points always follow the series engine.
function DivisionsEditor({ draft, set }) {
  return (
    <Sec title="Divisions" hint="Height bands in cm (empty = open-ended). Colour shows on stars and tables.">
      <div className="flex flex-col gap-2">
        {(draft.divisions || []).map((d, i) => (
          <div key={d.key || i} className="flex flex-wrap items-center gap-2">
            <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: d.color || '#888' }} />
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#888888'}
              onChange={(e) => set((n) => { n.divisions[i].color = e.target.value; })}
              className="w-8 h-8 p-0.5 rounded-md border border-line bg-ink cursor-pointer" title="Division colour" />
            <Txt value={d.label} placeholder="Label" width={130}
              onChange={(v) => set((n) => { n.divisions[i].label = v; })} />
            <Num value={d.min} min={0} width={80} onChange={(v) => set((n) => { n.divisions[i].min = v; })} />
            <span className="text-faint text-[12px]">–</span>
            <Num value={d.max} min={0} width={80} onChange={(v) => set((n) => { n.divisions[i].max = v; })} />
            <span className="text-faint text-[12px]">cm</span>
            <span className="ml-auto"><RowBtn onClick={() => set((n) => { n.divisions.splice(i, 1); })} tone="danger">Remove</RowBtn></span>
          </div>
        ))}
        <button onClick={() => set((n) => { (n.divisions ||= []).push({ key: `div-${Date.now() % 100000}`, label: 'New division', min: null, max: null, color: '#A0A0A0' }); })}
          className="self-start text-[12px] text-body hover:text-white bg-none border border-line rounded-md px-2.5 py-1.5 cursor-pointer transition-colors">+ Add division</button>
      </div>
    </Sec>
  );
}

export default function AdminScoring() {
  const call = useAdminApi();
  const [rows, setRows] = useState([]);
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [tab, setTab] = useState('divisions');
  const [note, setNote] = useState('');
  const [names, setNames] = useState({});
  const [showAllOld, setShowAllOld] = useState(false);
  const [defaults, setDefaults] = useState(null);
  const [showDefaults, setShowDefaults] = useState(false);

  async function load(keepSel) {
    setLoading(true); setErr('');
    try {
      const list = await call('/admin/scoring/versions');
      // The list omits params. Load each version so every card can say what changed.
      const data = await Promise.all((list || []).map((v) => call(`/admin/scoring/versions/${v.id}`).then((full) => ({ ...v, ...full })).catch(() => v)));
      setRows(data);
      if (!keepSel && data.length) await select((data.find((v) => v.status === 'active') || data[0]).id, data);
      else if (!keepSel) setSel(null);
    } catch (e) { setErr(e.message); }
    setLoading(false);
  }
  // List rows omit params — always load the full version before editing.
  async function select(id, list) {
    setErr('');
    try {
      const full = await call(`/admin/scoring/versions/${id}`);
      setSel(full);
      setRows((prev) => {
        const base = list || prev;
        return base.map((r) => (r.id === id ? { ...r, ...full } : r));
      });
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(false); }, []);
  useEffect(() => {
    fetch(`${API}/scoring/defaults`).then((r) => r.json()).then((j) => setDefaults(j.data || null)).catch(() => {});
    fetch(`${API}/series`).then((r) => r.json())
      .then((j) => setNames(Object.fromEntries((j.data || []).map((x) => [x.series_key, x.series_name]))))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setDraft(sel ? JSON.parse(JSON.stringify(sel.params || {})) : null);
    setNote(sel?.label || '');
    setPreview(null);
  }, [sel?.id]);

  async function create() {
    if (!sel || busy) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      const created = await call('/admin/scoring/versions', {
        method: 'POST', body: JSON.stringify({ season: sel.season, label: `Copy of v${sel.version}`, cloneFrom: sel.id }),
      });
      setNotice(`Draft v${created.version} created. Edit it below, then test and put it live.`);
      await load(false);
      await select(created.id);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function cloneDefaults(targetSeason) {
    if (!defaults || busy) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      const created = await call('/admin/scoring/versions', {
        method: 'POST', body: JSON.stringify({ season: targetSeason, label: 'Built-in default rules', params: defaults }),
      });
      setNotice(`Draft v${created.version} created for ${targetSeason} from the default rules. Test it, then put it live.`);
      await load(false);
      await select(created.id);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function removeDraft() {
    if (!deleting || busy) return;
    setBusy(true); setErr('');
    try {
      await call(`/admin/scoring/versions/${deleting.id}`, { method: 'DELETE' });
      setDeleting(null);
      setNotice(`Draft v${deleting.version} deleted.`);
      await load(false);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function save() {
    if (!sel || sel.status !== 'draft' || !draft || busy) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      const updated = await call(`/admin/scoring/versions/${sel.id}`, { method: 'PUT', body: JSON.stringify({ params: draft, label: note.trim() }) });
      setSel(updated);
      setNotice('Draft saved.');
      await load(true);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function runPreview() {
    if (!sel || busy) return;
    setBusy(true); setErr('');
    try {
      setPreview(await call(`/admin/scoring/versions/${sel.id}/preview`, { method: 'POST' }));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function activate() {
    if (!sel || busy) return;
    setBusy(true); setErr('');
    try {
      await call(`/admin/scoring/versions/${sel.id}/activate`, { method: 'POST' });
      setConfirming(null);
      setNotice(`Version ${sel.version} is now live for ${sel.season}.`);
      await load(false);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  // Season by season: what each version changed from the one live before it.
  // Drafts are compared with the season's live version instead.
  const changesFor = (v) => {
    if (!v?.params) return [];
    if (v.status === 'draft') {
      const live = rows.find((r) => r.season === v.season && r.status === 'active');
      return live?.params ? rulesChanges(live.params, v.params, names) : [];
    }
    const prev = rows.filter((r) => r.season === v.season && r.status !== 'draft' && r.version < v.version)
      .sort((a, b) => b.version - a.version)[0];
    return rulesChanges(prev?.params || null, v.params, names);
  };
  const compareLabel = (v) => {
    if (v.status === 'draft') {
      const live = rows.find((r) => r.season === v.season && r.status === 'active');
      return live ? `Differences from live v${live.version}` : '';
    }
    const prev = rows.filter((r) => r.season === v.season && r.status !== 'draft' && r.version < v.version)
      .sort((a, b) => b.version - a.version)[0];
    return prev ? `What changed from v${prev.version}` : '';
  };
  // A draft made before the current live version went live is out of date.
  const isStale = (v) => {
    if (v.status !== 'draft') return false;
    const live = rows.find((r) => r.season === v.season && r.status === 'active');
    return !!(live?.activated_at && v.created_at && new Date(v.created_at) < new Date(live.activated_at));
  };
  const seasons = [...new Set(rows.map((v) => v.season))].sort().reverse();
  const liveRows = rows.filter((v) => v.status === 'active');
  const draftRows = rows.filter((v) => v.status === 'draft');
  const oldRows = rows.filter((v) => v.status === 'archived');
  const shownOld = showAllOld ? oldRows : oldRows.slice(0, OLD_SHOWN);
  const seasonsWithoutLive = seasons.filter((s) => !liveRows.some((v) => v.season === s));
  const fmtDate = nzDateTime;
  const selChanges = changesFor(sel);
  const versionCard = (v) => {
    const changes = changesFor(v);
    const first = changes[0] || v.label || 'No notes';
    return (
      <button key={v.id} onClick={() => select(v.id)} aria-current={sel?.id === v.id ? 'true' : undefined}
        className={`block w-full text-left rounded-md border p-3 mb-2 cursor-pointer transition-colors ${sel?.id === v.id ? 'border-gold/60 bg-goldbg/30' : 'border-line hover:border-faint bg-transparent'}`}>
        <div className="flex items-center gap-2">
          <b className={`text-[13px] whitespace-nowrap ${v.status === 'archived' ? 'text-muted' : ''}`}>Version {v.version}</b>
          {seasons.length > 1 && <span className="text-[12px] text-faint">{v.season}</span>}
          <span className="ml-auto flex items-center gap-1.5">
            {v.status === 'active' && <span className="inline-flex items-center rounded-md bg-greenbg px-2 py-0.5 text-[12px] font-medium text-moss">Live</span>}
            {v.status === 'draft' && <span className={stBadge('draft')}>{isStale(v) ? 'Out of date' : 'Draft'}</span>}
            {v.status === 'draft' && (
              <span role="button" tabIndex={0} title={`Delete draft v${v.version}`} aria-label={`Delete draft v${v.version}`}
                onClick={(e) => { e.stopPropagation(); setDeleting(v); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setDeleting(v); } }}
                className="w-6 h-6 inline-flex items-center justify-center rounded-md border border-line text-faint hover:text-blood hover:border-blood/60 cursor-pointer"><TrashIcon className="h-3 w-3" /></span>
            )}
          </span>
        </div>
        <div className="text-[12px] text-muted mt-1 line-clamp-2">
          {first}{changes.length > 1 ? ` +${changes.length - 1} more` : ''}
        </div>
        {v.status === 'active' && v.activated_at && <div className="text-[12px] text-faint mt-0.5">Live since {fmtDate(v.activated_at)}</div>}
      </button>
    );
  };
  const groupTitle = 'text-[12px] font-medium text-muted mt-4 mb-2 first:mt-0';
  const BTN_SECONDARY = 'rounded-md border border-line px-4 py-2 text-sm text-body hover:text-white hover:border-faint bg-none cursor-pointer disabled:opacity-60 transition-colors';
  return (
    <>
      <h1 className={H1}>Scoring</h1>
      <p className={SUB}>The rules that turn results into series points and divisions. The live version is what the public site uses. To change a rule, make an editable copy, test it on this season's results, then put it live. Older versions are kept so you can see what changed.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm">{notice}</p></section>}
      {/* Only seasons with no live version need a banner: they run on built-in defaults. */}
      {!loading && seasonsWithoutLive.map((s) => (
        <section key={s} className={CARD}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="inline-flex items-center rounded-md bg-card2 px-2 py-0.5 text-[12px] font-medium text-muted">No live version</span>
            <span className="text-[13px] text-muted">{s} runs on the built-in default rules.</span>
            <span className="ml-auto flex gap-2">
              <button onClick={() => setShowDefaults((x) => !x)} disabled={!defaults} className={BTN_SECONDARY}>
                {showDefaults ? 'Hide default rules' : 'Show default rules'}
              </button>
              <button onClick={() => cloneDefaults(s)} disabled={busy || !defaults} className={BTN_SECONDARY}>Copy defaults to a draft</button>
            </span>
          </div>
          {showDefaults && <RulesSummary p={defaults} />}
        </section>
      ))}
      <div className="grid gap-6 lg:grid-cols-[300px_1fr] items-start">
        <section className={CARD} style={{ marginBottom: 0 }}>
          <h2 className="text-[15px] font-semibold mb-3">Versions</h2>
          {!rows.length && !loading && <p className={EMPTY}>No versions yet.</p>}
          {loading && <AdminCardsSk n={2} />}
          {!loading && !!liveRows.length && <><p className={groupTitle}>Live now</p>{liveRows.map(versionCard)}</>}
          {!loading && !!draftRows.length && <><p className={groupTitle}>Drafts (not live)</p>{draftRows.map(versionCard)}</>}
          {!loading && !!oldRows.length && (
            <>
              <p className={groupTitle}>Earlier versions</p>
              {shownOld.map(versionCard)}
              {oldRows.length > OLD_SHOWN && (
                <button onClick={() => setShowAllOld((x) => !x)} className="text-[12px] text-muted hover:text-white bg-none border-0 cursor-pointer px-0 py-1">
                  {showAllOld ? 'Show fewer' : `Show ${oldRows.length - OLD_SHOWN} older`}
                </button>
              )}
            </>
          )}
        </section>
        <div className="min-w-0">
          {!sel ? (
            loading ? <AdminFormSk rows={3} /> : <section className={CARD}><p className={EMPTY}>Select a version.</p></section>
          ) : (
            <>
              <section className={CARD}>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <h2 className="text-[16px] font-semibold mr-auto">Version {sel.version} <span className="text-muted font-normal">· {sel.season} season</span></h2>
                  {sel.status === 'active'
                    ? <span className="inline-flex items-center rounded-md bg-greenbg px-2 py-0.5 text-[12px] font-medium text-moss">Live{sel.activated_at ? ` since ${fmtDate(sel.activated_at)}` : ''}</span>
                    : sel.status === 'draft' ? <span className={stBadge('draft')}>Draft, not live</span>
                    : <span className={stBadge('archived')}>No longer live</span>}
                </div>
                {sel.label && sel.status !== 'draft' && <p className="text-[13px] text-muted">Note: {sel.label}</p>}
                {sel.status === 'active' && <p className="text-[13px] text-muted mt-1">This is what the public site uses now. It is locked. To change a rule, make an editable copy.</p>}
                {sel.status === 'archived' && <p className="text-[13px] text-muted mt-1">This version is kept as history. You can copy it to bring its rules back.</p>}
                {isStale(sel) && <p className="text-[13px] text-gold mt-1">This draft was made before the current live version. Check the differences below before you use it, or delete it.</p>}
                {!!compareLabel(sel) && (
                  <div className="mt-4">
                    <h3 className="text-[13px] font-medium text-body mb-1.5">{compareLabel(sel)}</h3>
                    <ul className="list-disc pl-5 text-[13px] text-muted space-y-1">
                      {selChanges.map((c) => <li key={c}>{c}</li>)}
                    </ul>
                  </div>
                )}
                {sel.status !== 'draft' && (
                  <div className="flex flex-wrap gap-2 mt-5">
                    <button className={BTN_PRIMARY} disabled={busy} onClick={create}>Make an editable copy</button>
                    <button className={BTN_SECONDARY} disabled={busy} onClick={runPreview}>{busy ? 'Working…' : 'Test on this season\'s results'}</button>
                  </div>
                )}
              </section>
              {sel.status === 'draft' && (
                <section className={CARD}>
                  <h2 className="text-[15px] font-semibold mb-3">Edit this draft</h2>
                  <div className="mb-4 max-w-xl">
                    <FormField label="Note" optional hint="Say what this draft changes, so others know why it exists.">
                      <input className={FIELD} value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="e.g. New Grand Prix points" />
                    </FormField>
                  </div>
                  <div className="flex gap-1 bg-card2 border border-line rounded-md p-1 mb-3 overflow-x-auto">
                    {TABS.map(([k, lbl]) => (
                      <button key={k} onClick={() => setTab(k)}
                        className={`px-3.5 py-[7px] rounded-md text-[13px] whitespace-nowrap cursor-pointer border-0 ${tab === k ? 'bg-card text-white font-medium shadow-sm' : 'bg-transparent text-muted hover:text-white'}`}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <EsnzSections draft={draft} setDraft={setDraft} tab={TABS.some(([k]) => k === tab) ? tab : 'divisions'} />
                  <div className="flex flex-wrap gap-2 mt-4 sticky bottom-0 py-3 border-t border-line" style={{ backgroundColor: '#141414' }}>
                    <button className={BTN_PRIMARY} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</button>
                    <button className={BTN_SECONDARY} disabled={busy} onClick={runPreview}>Test on this season's results</button>
                    <button className={BTN_DANGER} disabled={busy} onClick={() => setConfirming(sel)}>Put live</button>
                  </div>
                </section>
              )}
              {preview && (
                <section className={CARD}>
                  {preview.mode === 'esnz' ? (
                    <>
                      <h2 className="text-[15px] font-semibold mb-1">Test result: series standings under these rules</h2>
                      <p className="text-muted text-[13px] mb-3">
                        {preview.rounds} rounds this season rescored, {preview.scoringRounds} of them in series classes. Nothing on the site changed.
                      </p>
                      {Object.keys(preview.tables || {}).length ? Object.entries(preview.tables).map(([key, t]) => (
                        <div key={key} className="mb-4">
                          <div className="text-[13px] font-semibold text-body mb-1.5">{seriesName(key, names)} <span className="text-faint font-normal">· {t.held} round{t.held === 1 ? '' : 's'} held, {t.counted ? `best ${t.counted}` : 'all'} count</span></div>
                          <div className={TABLEWRAP}>
                          <table className={TABLE}>
                            <thead><tr><th className={TH}>#</th><th className={TH}>Rider</th><th className={TH}>Horse</th><th className={`${TH} ${NUM}`}>Total</th><th className={`${TH} ${NUM}`}>Dropped</th></tr></thead>
                            <tbody>
                              {t.top.map((c, i) => (
                                <tr key={`${c.rider}-${c.horse}`}>
                                  <td className={`${TD} tabular-nums ${i === 0 ? 'text-gold font-semibold' : 'text-muted'}`}>{i + 1}</td>
                                  <td className={TD}>{c.rider}</td>
                                  <td className={TD}><b>{c.horse}</b></td>
                                  <td className={`${TD} ${NUM}`}><b className={i === 0 ? 'text-gold' : ''}>{c.total}</b></td>
                                  <td className={`${TD} ${NUM} text-muted`}>{c.dropped}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          </div>
                        </div>
                      )) : <p className={EMPTY}>No series points under these rules. Check which classes score and the series list.</p>}
                    </>
                  ) : (
                    <>
                      <h2 className="text-[15px] font-semibold mb-1">Test result: best ten under this version</h2>
                  <p className="text-muted text-[13px] mb-3">
                    {preview.rounds} season rounds scored
                    {!!preview.excludedSmallField && <> · {preview.excludedSmallField} excluded (field below minimum {preview.minField ?? 3})</>}
                    {!!preview.excludedMissingField && <> · {preview.excludedMissingField} excluded (no starters data)</>}
                    {!preview.excludedSmallField && !preview.excludedMissingField && <> · nothing excluded</>}.
                  </p>
                  {Object.keys(preview.tables || {}).length ? Object.entries(preview.tables).map(([div, leaders]) => (
                    <div key={div} className="mb-4">
                      <div className="text-[13px] font-semibold text-body mb-1.5">{div}</div>
                      <div className={TABLEWRAP}>
                      <table className={TABLE}>
                        <thead><tr><th className={TH}>#</th><th className={TH}>Horse</th><th className={`${TH} ${NUM}`}>Best-ten</th><th className={`${TH} ${NUM}`}>Counted</th></tr></thead>
                        <tbody>
                          {leaders.map((h, i) => (
                            <tr key={h.horse_id}>
                              <td className={`${TD} tabular-nums ${i === 0 ? 'text-gold font-semibold' : 'text-muted'}`}>{i + 1}</td>
                              <td className={TD}><b>{h.horse}</b></td>
                              <td className={`${TD} ${NUM}`}><b className={i === 0 ? 'text-gold' : ''}>{h.total}</b></td>
                              <td className={`${TD} ${NUM} text-muted`}>{h.counted} of 10</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      </div>
                    </div>
                   )) : <p className={EMPTY}>No eligible scores under these rules. Check the exclusion counts above.</p>}
                    </>
                  )}
                </section>
              )}
              <h2 className="font-display text-[18px] font-semibold tracking-tight mb-3 mt-2">{sel.status === 'draft' ? 'This draft in plain words' : 'Rules in this version'}</h2>
              <ScoringReadout params={sel.status === 'draft' ? draft : sel.params} names={names} />
            </>
          )}
        </div>
      </div>
      {deleting && (
        <ConfirmDialog
          title={`Delete draft v${deleting.version}?`}
          body={<>
            <p className="mb-2 text-body font-semibold">{deleting.season} · {deleting.label || 'unlabeled draft'}.</p>
            <p>Only drafts can be deleted. Live and earlier versions are history and stay.</p>
          </>}
          confirmLabel="Delete draft"
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={removeDraft}
        />
      )}
      {confirming && (
        <Modal title={`Put version ${confirming.version} live for ${confirming.season}?`}
          sub={(() => {
            const live = rows.find((v) => v.season === confirming.season && v.status === 'active' && v.id !== confirming.id);
            return live
              ? `Version ${live.version} stops being live and is kept as history. All series points for the season are recalculated with these rules.`
              : 'No version is live for this season yet, so this becomes the first. All series points for the season are recalculated with these rules.';
          })()}
          onClose={() => setConfirming(null)}
          footer={[
            <button key="c" onClick={() => setConfirming(null)} disabled={busy}
              className="rounded border border-line px-4 py-2 text-sm text-muted hover:text-white bg-none cursor-pointer">Cancel</button>,
            <button key="a" onClick={activate} disabled={busy}
              className={`${BTN_PRIMARY} disabled:opacity-60`}>{busy ? 'Putting live…' : 'Put live'}</button>,
          ]}>
          <p className="text-sm text-muted">Tip: run "Test on this season's results" first and check the standings.</p>
        </Modal>
      )}
    </>
  );
}
