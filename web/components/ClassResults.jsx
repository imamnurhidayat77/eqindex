'use client';
import Link from 'next/link';
import { useId, useState } from 'react';
import { CARD, INP, LINK, NUM, TABLE, TABLEWRAP, TD, TH, badge, BADGE } from '../lib/tokens';
import { ordinal } from '../lib/eq';
import {
  classMeta, clearSummary, filterClasses, filterOptions, heightLabel,
  riderHorseMatches, sortClasses, tiedPlaces, winnersOf,
} from '../lib/class-list.mjs';
import { Pagination } from './list-controls';
import { EmptyState, TableEmpty } from './EmptyState';
import Dropdown from './Dropdown';
import Fern from './Fern';
import css from './ClassResults.module.css';

const fmt1 = (v) => (v === null || v === undefined ? '–' : Number(v).toFixed(1));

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

// "2nd", or "=2nd" when the placing is shared.
function PlaceText({ place, tied }) {
  return (
    <span title={tied ? `Tied ${ordinal(place)}` : undefined}>
      {tied && <span aria-hidden="true">=</span>}{ordinal(place)}
      {tied && <span className="sr-only"> (tied)</span>}
    </span>
  );
}

function placeCell(r, ties) {
  const tied = ties.has(r.finish_place);
  const place = <PlaceText place={r.finish_place} tied={tied} />;
  // A classified-but-not-finished round (e.g. retired in the jump-off but
  // officially 2nd) shows its placing plainly; the status lives in the
  // JO column / row tag instead of cluttering the placing.
  if (r.status && r.status !== 'finished' && r.finish_place) {
    return r.finish_place === 1 ? <span className={badge(BADGE.goldfill)}>{place}</span> : <span className="text-muted">{place}</span>;
  }
  if (r.status === 'eliminated') return <span className={badge(BADGE.red)}>E</span>;
  if (r.status === 'withdrawn') return <span className={badge(BADGE.gray)}>W</span>;
  if (r.status === 'retired') return <span className={badge(BADGE.gray)}>R</span>;
  if (r.status === 'disqualified') return <span className={badge(BADGE.red)}>DQ</span>;
  if (r.finish_place === 1) return <span className={badge(BADGE.goldfill)}>{place}</span>;
  return <span className="text-muted">{place}</span>;
}

const riderHref = (r) => `/riders/${r.rider_slug || r.rider_id}`;
const horseHref = (r) => `/horses/${r.horse_slug || r.horse_id}`;

// One placing: place, rider (main), horse (smaller). Each on its own line so
// nothing truncates on a phone.
function PlacingLine({ r, ties, gold }) {
  const tied = ties.has(r.finish_place);
  return (
    <li className="flex items-baseline gap-2.5 text-[14px] leading-snug">
      <span className={`w-10 shrink-0 tabular-nums ${gold && r.finish_place === 1 ? 'font-semibold text-gold' : 'text-muted'}`}>
        <PlaceText place={r.finish_place} tied={tied} />
      </span>
      <span className="min-w-0">
        <Link className="font-medium text-white hover:underline underline-offset-4" href={riderHref(r)}>{r.rider}</Link>
        <Fern kind="rider" id={r.rider_id} />
        <span className="text-[13px] text-muted"> · </span>
        <Link className="text-[13px] text-muted hover:text-white hover:underline underline-offset-4" href={horseHref(r)}>{r.horse}</Link>
        <Fern kind="horse" id={r.horse_id} />
      </span>
    </li>
  );
}

function ClassPanel({ g, ties, initialQuery }) {
  const [cq, setCq] = useState(initialQuery);
  const [cpage, setCpage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const s = cq.trim().toLowerCase();
  const filtered = s ? riderHorseMatches(g, s) : g.rounds;
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safe = Math.min(cpage, pages);
  const view = filtered.slice((safe - 1) * perPage, safe * perPage);
  const finished = g.rounds.filter((r) => r.status === 'finished');
  const clears = finished.filter((r) => r.clear_round).length;
  const clearRate = finished.length ? (100 * clears / finished.length) : 0;
  const avgF = finished.length
    ? finished.reduce((t, r) => t + Number(r.total_faults || 0), 0) / finished.length : 0;
  const bestTime = finished.map((r) => Number(r.time_seconds)).filter((t) => Number.isFinite(t));
  const podium = g.rounds.filter((r) => r.finish_place >= 1 && r.finish_place <= 3);
  const sec = secondOf(g);
  const L = sec && SECOND_LABELS[sec];
  return (
    <div className={`${css.panel} mt-4 md:pl-12`}>
      {podium.length > 0 && (
        <ol className="mb-4 space-y-1.5" aria-label="Top 3">
          {podium.map((r) => <PlacingLine key={r.id} r={r} ties={ties} gold />)}
        </ol>
      )}
      <div className={`m-cards m-rank ${TABLEWRAP}`}>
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
            {L
              ? <>
                  <th className={`${TH} ${NUM}`}>{L.first} faults</th><th className={TH}>{L.first} time</th>
                  <th className={`${TH} ${NUM}`}>{L.second} faults</th><th className={TH}>{L.second} time</th>
                  {L.total && <th className={`${TH} ${NUM}`} title={L.total}>Total</th>}
                </>
              : <><th className={`${TH} ${NUM}`}>Faults</th><th className={TH}>Time</th></>}
          </tr></thead>
          <tbody>
            {view.map((r) => {
              const dead = r.status !== 'finished';
              // Show real numbers whenever present (a retired rider still
              // has a first-round score); '–' only for genuinely missing.
              const f = (v) => (v === null || v === undefined ? '–' : fmt1(v));
              const t = (v) => (v === null || v === undefined ? '–' : `${v}s`);
              // Failed second round: no score, the note says why ("Phase II: retired").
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
                  <td className={TD}>{placeCell(r, ties)}</td>
                  <td className={TD}><Link className={LINK} href={riderHref(r)}>{r.rider}</Link><Fern kind="rider" id={r.rider_id} /></td>
                  <td className={TD}><Link className={LINK} href={horseHref(r)}>{r.horse}</Link><Fern kind="horse" id={r.horse_id} /></td>
                  {sec ? (
                    <>
                      <td className={`${TD} ${NUM} ${r1zero ? 'text-body font-medium' : 'text-muted'}`}>{f(firstFaults)}</td>
                      <td className={`${TD} text-muted`}>{t(r.time_seconds)}</td>
                      <td className={`${TD} ${NUM} ${Number(secFaults) === 0 && !secDead ? 'text-body font-medium' : 'text-muted'}`}>
                        {secDead ? <span className="text-faint">{secCode}</span> : f(secFaults)}
                      </td>
                      <td className={`${TD} text-muted`}>{secDead ? '–' : t(secTime)}</td>
                      {L.total && (
                        <td className={`${TD} ${NUM} ${Number(r.total_faults) === 0 && !dead ? 'text-body font-medium' : 'text-muted'}`}>{f(r.total_faults)}</td>
                      )}
                    </>
                  ) : (
                    <>
                      <td className={`${TD} ${NUM} ${r1zero ? 'text-body font-medium' : 'text-muted'}`}>{f(r.total_faults)}</td>
                      <td className={`${TD} text-muted`}>{t(r.time_seconds)}</td>
                    </>
                  )}
                </tr>
              );
            })}
            {!view.length && (
              <TableEmpty title="No rounds match this filter" hint="Try a different rider or horse name." />
            )}
          </tbody>
        </table>
        <Pagination page={safe} pages={pages} setPage={setCpage} perPage={perPage} setPerPage={setPerPage} total={filtered.length} />
      </div>
    </div>
  );
}

// Links, inputs and buttons inside a row keep their own click.
const OWN_CLICK = 'a,button,input,[role="listbox"],[role="option"]';

function ClassRow({ g, isOpen, toggle, query }) {
  const panelId = useId();
  const ties = tiedPlaces(g.rounds);
  const winners = winnersOf(g.rounds);
  // Search by rider/horse: show who matched without opening the class.
  const hits = riderHorseMatches(g, query).filter((r) => r.finish_place !== 1);
  const meta = classMeta(g);
  return (
    <section
      className="cursor-pointer px-4 py-4 transition-colors duration-150 hover:bg-card2/60 md:px-5"
      onClick={(e) => { if (!e.target.closest(OWN_CLICK)) toggle(); }}
    >
      <h3 className="m-0">
        <button
          type="button" onClick={toggle} aria-expanded={isOpen} aria-controls={panelId}
          className="flex w-full items-start gap-3 rounded-md border-0 bg-transparent p-0 text-left text-inherit cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-4 focus-visible:ring-offset-card"
        >
          <span className="hidden w-9 shrink-0 pt-px text-[12px] tabular-nums text-faint md:block">
            {g.class_number ? `#${g.class_number}` : ''}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-snug text-white">
              {g.class_number && <span className="mr-2 text-[12px] font-normal tabular-nums text-faint md:hidden">#{g.class_number}</span>}
              {g.name}
            </span>
            <span className="mt-0.5 block text-[12px] text-muted">
              {[meta, clearSummary(g.rounds)].filter(Boolean).join(' · ')}
            </span>
          </span>
          <svg className={`${css.chevron} mt-0.5 h-5 w-5 shrink-0 text-muted`} data-open={isOpen || undefined}
            viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M5 7.5l5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </h3>
      {!isOpen && (winners.length > 0 || hits.length > 0) && (
        <ol className="mt-2.5 space-y-1 md:pl-12">
          {winners.map((r) => <PlacingLine key={r.id} r={r} ties={ties} gold />)}
          {hits.slice(0, 3).map((r) => <PlacingLine key={r.id} r={r} ties={ties} />)}
          {hits.length > 3 && <li className="pl-[50px] text-[12px] text-muted">+{hits.length - 3} more matches</li>}
        </ol>
      )}
      <div id={panelId} onClick={(e) => e.stopPropagation()} className="cursor-auto">
        {isOpen && <ClassPanel g={g} ties={ties} initialQuery={query && riderHorseMatches(g, query).length ? query : ''} />}
      </div>
    </section>
  );
}

const ALL = '';

export default function ClassResults({ groups: rawGroups }) {
  const groups = sortClasses(rawGroups);
  const [open, setOpen] = useState(() => new Set());
  const [htab, setHtab] = useState('horse'); // horse | pony
  const [gq, setGq] = useState('');
  const [fh, setFh] = useState(ALL);
  const [ff, setFf] = useState(ALL);
  const [fc, setFc] = useState(ALL);
  const [gpage, setGpage] = useState(1);
  const [gper, setGper] = useState(10);
  const toggle = (id) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const refilter = (setter) => (v) => { setter(v); setGpage(1); };
  const pickTab = (k) => { setHtab(k); setOpen(new Set()); setGpage(1); };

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
  const opts = filterOptions(visible);
  const query = gq.trim().toLowerCase();
  const matched = filterClasses(visible, { q: query, height: fh, format: ff, category: fc });
  const filtering = Boolean(query || fh || ff || fc);
  const otherTab = activeTab === 'all' ? null : activeTab === 'pony' ? 'horse' : 'pony';
  const otherHits = otherTab && !matched.length
    ? filterClasses(groups.filter((g) => isPony(g) === (otherTab === 'pony')), { q: query, height: fh, format: ff, category: fc }).length : 0;
  const gpages = Math.max(1, Math.ceil(matched.length / gper));
  const gsafe = Math.min(gpage, gpages);
  const gview = matched.slice((gsafe - 1) * gper, gsafe * gper);
  const allOpen = gview.length > 0 && gview.every((g) => open.has(g.class_id));
  const expandAll = () => setOpen(allOpen ? new Set() : new Set(gview.map((g) => g.class_id)));
  const clearFilters = () => { setGq(''); setFh(ALL); setFf(ALL); setFc(ALL); setGpage(1); };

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
  const filters = [
    ['Height', fh, setFh, opts.heights.map((h) => ({ value: String(h), label: heightLabel(h) })), 'All heights'],
    ['Format', ff, setFf, opts.formats.map((x) => ({ value: x, label: x })), 'All formats'],
    ['Age / category', fc, setFc, opts.categories.map((x) => ({ value: x, label: x })), 'All categories'],
  ].filter(([, , , list]) => list.length > 1);
  return (
    <div className="space-y-3 mb-6">
      {showTabs && (
        <div className="inline-flex gap-1 bg-card border border-line rounded-lg p-1">
          {[['horse', `Horses (${groups.length - nPony})`], ['pony', `Ponies (${nPony})`]].map(([k, lbl]) => (
            <button key={k} type="button" onClick={() => pickTab(k)}
              className={`px-4 py-[7px] rounded-md text-[13px] whitespace-nowrap cursor-pointer border-0 ${activeTab === k ? 'bg-card2 text-white font-medium' : 'bg-transparent text-muted hover:text-white'}`}>
              {lbl}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search" value={gq} onChange={(e) => refilter(setGq)(e.target.value)}
          placeholder="Search class, rider or horse…"
          aria-label="Search classes, riders or horses"
          className={`${INP} w-full sm:w-[300px]`}
        />
        {filters.map(([label, value, setter, list, all]) => (
          <Dropdown key={label} ariaLabel={label} value={value} placeholder={all}
            options={[{ value: ALL, label: all }, ...list]}
            onSelect={(o) => refilter(setter)(o.value)} />
        ))}
        {filtering && (
          <button type="button" onClick={clearFilters}
            className="border-0 bg-transparent px-1 text-[13px] text-muted underline underline-offset-4 cursor-pointer hover:text-white">
            Clear
          </button>
        )}
        <span className="flex-1" />
        <span className="text-[12px] text-muted tabular-nums">
          {filtering ? `${matched.length} of ${visible.length} classes` : `${visible.length} classes`}
        </span>
        {gview.length > 0 && (
          <button type="button" onClick={expandAll}
            className={`${css.press} rounded-md border border-line bg-card px-3 py-1.5 text-[13px] text-white cursor-pointer hover:border-faint focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40`}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      {!matched.length && (
        <section className={CARD}>
          <EmptyState
            title="No classes match"
            hint={otherHits
              ? `${otherHits} match${otherHits === 1 ? '' : 'es'} in ${otherTab === 'pony' ? 'Ponies' : 'Horses'}.`
              : 'Try a different class, rider or horse, or clear the filters.'}
            action={otherHits ? (
              <button type="button" onClick={() => { setHtab(otherTab); setOpen(new Set()); setGpage(1); }}
                className={`${css.press} rounded-md border border-line bg-card px-3 py-1.5 text-[13px] text-white cursor-pointer hover:border-faint`}>
                Show {otherTab === 'pony' ? 'Ponies' : 'Horses'}
              </button>
            ) : null}
          />
        </section>
      )}
      {gview.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line bg-card divide-y divide-line">
          {gview.map((g) => (
            <ClassRow key={g.class_id} g={g} isOpen={open.has(g.class_id)}
              toggle={() => toggle(g.class_id)} query={query} />
          ))}
        </div>
      )}
      {matched.length > 0 && (
        <Pagination page={gsafe} pages={gpages} setPage={setGpage} perPage={gper} setPerPage={setGper} total={matched.length} />
      )}
    </div>
  );
}
