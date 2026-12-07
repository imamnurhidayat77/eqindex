'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CARD, INP, LINK, NUM, TABLE, TABLEWRAP, TD, TH, badge, BADGE } from '../lib/tokens';
import { ordinal } from '../lib/eq';
import { Pagination } from './list-controls';
import { EmptyState, TableEmpty } from './EmptyState';
import Fern from './Fern';
import Avatar from './Avatar';

const fmt1 = (v) => (v === null || v === undefined ? '–' : Number(v).toFixed(1));

// Series badge replaces the generic type badge wherever a series exists:
// "Open" tells nothing, "Young Rider" tells everything.
const SERIES_SHORT = {
  'pro-am-series': 'Pro Am', 'five-yo-series': '5YO', 'six-yo-series': '6YO',
  'seven-yo-series': '7YO', 'pony-grand-prix-series': 'Pony GP',
  'amateur-rider-series': 'Amateur',
};
const seriesLabel = (key) => SERIES_SHORT[key]
  || String(key || '').replace(/-series$/, '').split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

// Second round of a class: a jump-off (jumpoff_*, not in the total), Phase
// II of a two-phase class or Round 2 of a two-round class (round2_*, both
// added to the total). Equipe's captions decide; the class format records it.
const SECOND_LABELS = {
  jumpoff: { first: 'Round 1', second: 'Jump-off', total: null },
  phase2: { first: 'Phase I', second: 'Phase II', total: 'Phase I + Phase II penalties' },
  round2: { first: 'Round 1', second: 'Round 2', total: 'Round 1 + Round 2 penalties' },
};
const SECOND_NOTE_RE = /^(Round 2|Phase II|Jump-off): (.+)$/;
const CODES = { eliminated: 'E', retired: 'R', withdrawn: 'W', 'did not start': 'W', disqualified: 'DQ', suspended: 'DQ' };
const SECOND_NOTE_CODE = (notes) => {
  const m = String(notes || '').match(SECOND_NOTE_RE);
  return m ? (CODES[m[2].trim().toLowerCase()] || m[2].trim()) : null;
};
const present = (v) => v !== null && v !== undefined;
function secondOf(g) {
  const rs = g.rounds || [];
  if (rs.some((r) => present(r.jumpoff_faults) || present(r.jumpoff_time_seconds)) || g.format === 'Jump-off') {
    return rs.some((r) => present(r.jumpoff_faults) || present(r.jumpoff_time_seconds) || /^Jump-off: /.test(r.notes || '')) ? 'jumpoff' : null;
  }
  if (!rs.some((r) => present(r.round2_faults) || present(r.round2_time_seconds) || /^(Round 2|Phase II): /.test(r.notes || ''))) return null;
  return g.format === 'Two-phase' || rs.some((r) => /^Phase II: /.test(r.notes || '')) ? 'phase2' : 'round2';
}

function placeCell(r) {
  // A classified-but-not-finished round (e.g. retired in the jump-off but
  // officially 2nd) shows its placing plainly; the status lives in the
  // JO column / row tag instead of cluttering the placing.
  if (r.status && r.status !== 'finished' && r.finish_place) {
    if (r.finish_place === 1) return <span className={badge(BADGE.goldfill)}>{ordinal(r.finish_place)}</span>;
    return <span className="text-muted">{ordinal(r.finish_place)}</span>;
  }
  if (r.status === 'eliminated') return <span className={badge(BADGE.red)}>E</span>;
  if (r.status === 'withdrawn') return <span className={badge(BADGE.gray)}>W</span>;
  if (r.status === 'retired') return <span className={badge(BADGE.gray)}>R</span>;
  if (r.status === 'disqualified') return <span className={badge(BADGE.red)}>DQ</span>;
  if (r.finish_place === 1) return <span className={badge(BADGE.goldfill)}>{ordinal(r.finish_place)}</span>;
  return <span className="text-muted">{ordinal(r.finish_place)}</span>;
}

// Top 3 under a closed class, so placings show without opening it.
const PODIUM_DOT = { 1: 'bg-gold text-ink', 2: 'bg-[#B9BEC2] text-ink', 3: 'bg-[#B88160] text-ink' };
function Podium({ rounds }) {
  const top = rounds.filter((r) => r.finish_place >= 1 && r.finish_place <= 3)
    .sort((a, b) => a.finish_place - b.finish_place);
  if (!top.length) return null;
  return (
    <ol className="mt-2 flex flex-wrap gap-x-6 gap-y-1.5 pl-7 text-[13px]">
      {top.map((r) => (
        <li key={r.id} className="flex min-w-0 items-center gap-2">
          <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${PODIUM_DOT[r.finish_place]}`}>{r.finish_place}</span>
          <Avatar name={r.horse} kind="horse" size="xs" />
          <span className="min-w-0 truncate"><span className="font-medium text-white">{r.horse}</span><span className="text-muted"> · {r.rider}</span></span>
        </li>
      ))}
    </ol>
  );
}

export default function ClassResults({ groups }) {
  // All classes start closed; the Horse/Pony tabs default to Horses.
  const [open, setOpen] = useState(null);
  const [cq, setCq] = useState('');
  const [cpage, setCpage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [htab, setHtab] = useState('horse'); // horse | pony
  const selectClass = (id) => { setOpen(id); setCq(''); setCpage(1); };
  const pickTab = (k) => {
    setHtab(k);
    setOpen(null);
    setCq(''); setCpage(1); setGpage(1);
  };
  // Follow the expanded class into view (skip initial mount).
  const openRef = useRef(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (open && openRef.current) openRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [open ]);
  const isPony = (g) => /pony/i.test(g.name || '');
  const nPony = groups.filter(isPony).length;
  const showTabs = nPony > 0 && nPony < groups.length;
  const hasHorse = groups.length - nPony > 0;
  // Default to Horses; fall back to whatever exists (pony-only / horse-only events).
  const activeTab = !showTabs ? 'all'
    : htab === 'pony' && nPony > 0 ? 'pony'
    : hasHorse ? 'horse' : 'pony';
  const visible = activeTab === 'all' ? groups
    : activeTab === 'pony' ? groups.filter(isPony) : groups.filter((g) => !isPony(g));
  // Top-level class finder: jump straight to a class instead of opening each card.
  const [gq, setGq] = useState('');
  const [gpage, setGpage] = useState(1);
  const [gper, setGper] = useState(10);
  const gs = gq.trim().toLowerCase();
  const matched = gs
    ? visible.filter((g) => `${g.class_number || ''} ${g.name || ''} ${g.height_cm || ''}`.toLowerCase().includes(gs))
    : visible;
  const gpages = Math.max(1, Math.ceil(matched.length / gper));
  const gsafe = Math.min(gpage, gpages);
  const gview = matched.slice((gsafe - 1) * gper, gsafe * gper);
  if (!groups.length) {
    return (
      <section className={CARD}>
        <EmptyState
          title="No class results recorded"
          hint="Results appear here once the organiser's file is imported and reviewed."
        />
      </section>
    );
  }
  return (
    <div className="space-y-3 mb-6">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={gq} onChange={(e) => { setGq(e.target.value); setGpage(1); }}
          placeholder="Search classes… (name, number, height)"
          aria-label="Search classes"
          className={`${INP} w-full max-w-[280px]`}
        />
        {gs && <span className="text-[12px] text-muted">{matched.length} of {visible.length} classes</span>}
      </div>
      {showTabs && (
        <div className="inline-flex gap-1 bg-card border border-line rounded-lg p-1">
          {[['horse', `Horses (${groups.length - nPony})`], ['pony', `Ponies (${nPony})`]].map(([k, lbl]) => (
            <button key={k} onClick={() => pickTab(k)}
              className={`px-4 py-[7px] rounded-md text-[13px] whitespace-nowrap cursor-pointer border-0 ${activeTab === k ? 'bg-card2 text-white font-medium' : 'bg-transparent text-muted hover:text-white'}`}>
              {lbl}
            </button>
          ))}
        </div>
      )}
      {!matched.length && gs && (
        <section className={CARD}>
          <EmptyState
            title="No classes match"
            hint="Try a different class name, number or height."
          />
        </section>
      )}
      {gview.length > 0 && (
      <div className="overflow-hidden rounded-xl border border-line bg-card divide-y divide-line">
      {gview.map((g) => {
        const isOpen = open === g.class_id;
        return (
          <section key={g.class_id} ref={isOpen ? openRef : null} className="scroll-mt-20 px-4 py-3.5 md:px-5">
            <button onClick={() => selectClass(isOpen ? null : g.class_id)}
              className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 text-left bg-none border-0 p-0 cursor-pointer">
              <span className={`text-muted text-xs w-4 inline-block transition-transform duration-150 motion-reduce:transition-none ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true">▸</span>
              {g.class_number && <span className="text-[11px] text-faint font-semibold">#{g.class_number}</span>}
              <span className="font-semibold text-[14px] text-white">{g.name}</span>
              {g.height_cm && <span className={badge(BADGE.gray)}>{(Number(g.height_cm) / 100).toFixed(2)}m</span>}
              {g.format && <span className={badge(BADGE.gray)}>{g.format}</span>}
              {g.series_key
                ? <span className={badge(BADGE.gray)} title={`Series: ${g.series_key}`}>{seriesLabel(g.series_key)}</span>
                : g.class_type && g.class_type !== 'Standard' && (
                  <span className={badge(BADGE.gray)}>{g.class_type}</span>
                )}
              {(g.surface || g.arena_type) && (
                <span className="text-[11px] text-muted">{[g.arena_type, g.surface].filter(Boolean).join(' · ')}</span>
              )}
              <span className="flex-1" />
              <span className="text-[12px] text-muted">{g.rounds.length} rounds · {g.clears} clear</span>
            </button>
            {!isOpen && <Podium rounds={g.rounds} />}
            {isOpen && (() => {
              const s = cq.trim().toLowerCase();
              const filtered = s
                ? g.rounds.filter((r) => `${r.rider || ''} ${r.horse || ''}`.toLowerCase().includes(s))
                : g.rounds;
              const pages = Math.max(1, Math.ceil(filtered.length / perPage));
              const safe = Math.min(cpage, pages);
              const view = filtered.slice((safe - 1) * perPage, safe * perPage);
              const finished = g.rounds.filter((r) => r.status === 'finished');
              const clears = finished.filter((r) => r.clear_round).length;
              const clearRate = finished.length ? (100 * clears / finished.length) : 0;
              const avgF = finished.length
                ? finished.reduce((t, r) => t + Number(r.total_faults || 0), 0) / finished.length : 0;
              const bestTime = finished
                .map((r) => Number(r.time_seconds)).filter((t) => Number.isFinite(t));
              return (
              <div className={`${TABLEWRAP} mt-3`}>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                {[
                  ['Rounds', String(g.rounds.length)],
                  ['Clear rate', `${clearRate.toFixed(0)}% (${clears}/${finished.length})`],
                  ['Avg faults', avgF.toFixed(2)],
                  ['Best time', bestTime.length ? `${Math.min(...bestTime)}s` : '–'],
                ].map(([l, v]) => (
                    <div key={l} className="rounded-lg border border-line px-3 py-2">
                    <div className="text-[12px] text-muted">{l}</div>
                    <div className="text-[15px] font-semibold text-white">{v}</div>
                  </div>
                ))}
              </div>
              <div className="mb-2">
                <input
                  value={cq} onChange={(e) => { setCq(e.target.value); setCpage(1); }} placeholder="Filter by rider or horse…"
                  aria-label="Filter rounds by rider or horse"
                  className={`${INP} w-full max-w-[280px]`}
                />
              </div>
              <table className={TABLE}>
                <thead><tr>
                  <th className={TH}>Place</th><th className={TH}>Rider</th><th className={TH}>Horse</th>
                  {(() => {
                    g._second = secondOf(g);
                    const L = g._second && SECOND_LABELS[g._second];
                    return L
                      ? <>
                          <th className={`${TH} ${NUM}`}>{L.first} faults</th><th className={TH}>{L.first} time</th>
                          <th className={`${TH} ${NUM}`}>{L.second} faults</th><th className={TH}>{L.second} time</th>
                          {L.total && <th className={`${TH} ${NUM}`} title={L.total}>Total</th>}
                        </>
                      : <><th className={`${TH} ${NUM}`}>Faults</th><th className={TH}>Time</th></>;
                  })()}
                </tr></thead>
                <tbody>
                  {view.map((r) => {
                    const dead = r.status !== 'finished';
                    // Show real numbers whenever present (a retired rider still
                    // has a first-round score); '–' only for genuinely missing.
                    const f = (v) => (v === null || v === undefined ? '–' : fmt1(v));
                    const t = (v) => (v === null || v === undefined ? '–' : `${v}s`);
                    // Failed second round: no score, the note says why ("Phase II: retired").
                    const sec = g._second;
                    const secFaults = sec === 'jumpoff' ? r.jumpoff_faults : r.round2_faults;
                    const secTime = sec === 'jumpoff' ? r.jumpoff_time_seconds : r.round2_time_seconds;
                    const noteCode = SECOND_NOTE_CODE(r.notes);
                    const secDead = (dead || noteCode) && r.time_seconds !== null && r.time_seconds !== undefined
                      && (secFaults === null || secFaults === undefined) && (secTime === null || secTime === undefined);
                    const secCode = noteCode || { eliminated: 'E', retired: 'R', withdrawn: 'W', disqualified: 'DQ' }[r.status];
                    const firstFaults = r.jump_faults === null || r.jump_faults === undefined
                      ? (sec === 'jumpoff' ? r.total_faults : null)
                      : Number(r.jump_faults) + Number(r.time_faults || 0);
                    const r1zero = Number(firstFaults) === 0 && !dead;
                    return (
                      <tr key={r.id} title={r.notes || undefined}>
                        <td className={TD}>{placeCell(r)}</td>
                        <td className={TD}><Link className={LINK} href={`/riders/${r.rider_slug || r.rider_id}`}>{r.rider}</Link><Fern kind="rider" id={r.rider_id} /></td>
                        <td className={TD}><Link className={LINK} href={`/horses/${r.horse_slug || r.horse_id}`}>{r.horse}</Link><Fern kind="horse" id={r.horse_id} /></td>
                        {sec ? (
                          <>
                            <td className={`${TD} ${NUM} ${r1zero ? 'text-body font-medium' : 'text-muted'}`}>{f(firstFaults)}</td>
                            <td className={`${TD} text-muted`}>{t(r.time_seconds)}</td>
                            <td className={`${TD} ${NUM} ${Number(secFaults) === 0 && !secDead ? 'text-body font-medium' : 'text-muted'}`}>
                              {secDead ? <span className="text-faint">{secCode}</span> : f(secFaults)}
                            </td>
                            <td className={`${TD} text-muted`}>{secDead ? '–' : t(secTime)}</td>
                            {SECOND_LABELS[sec].total && (
                              <td className={`${TD} ${NUM} ${Number(r.total_faults) === 0 && !dead ? 'text-body font-medium' : 'text-muted'}`}>{f(r.total_faults)}</td>
                            )}
                          </>
                        ) : (
                          <>
                            <td className={`${TD} ${NUM} ${r1zero ? 'text-body font-medium' : 'text-muted'}`}>
                              {f(r.total_faults)}
                            </td>
                            <td className={`${TD} text-muted`}>{t(r.time_seconds)}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                  {!view.length && (
                    <TableEmpty
                      title="No rounds match this filter"
                      hint="Try a different rider or horse name."
                    />
                  )}
                </tbody>
              </table>
              <Pagination page={safe} pages={pages} setPage={setCpage} perPage={perPage} setPerPage={setPerPage} total={filtered.length} />
              </div>
              );
            })()}
          </section>
        );
      })}
      </div>
      )}
      {matched.length > 0 && (
        <Pagination page={gsafe} pages={gpages} setPage={setGpage} perPage={gper} setPerPage={setGper} total={matched.length} />
      )}
    </div>
  );
}
