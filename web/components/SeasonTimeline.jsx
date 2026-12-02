'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  monthKey, monthLabel, shortDate, isPremier, isJumpOff, resultOf,
  placeLabel, heightLabel, monthGroups, hasSeveralPartners, heightTrend,
} from '../lib/season-timeline.mjs';

// Season timeline: one column per round, oldest left, newest right.
// Each column reads top to bottom: date, placing, result, height.
// Colour is only used for the result (gold star = clear). Event type is a
// small blue bar under the date, so it never competes with the result.
// A thin line above the heights shows whether the horse is stepping up.
// Hover, focus or tap a column to see the show, class and partner below.

// Columns stretch to fill the card, between these widths (px). Past the
// minimum the rounds scroll sideways (phones).
const COL_MIN = 60;
const COL_MAX = 96;
const ROWS = { month: 26, date: 26, place: 34, result: 44, trend: 22, height: 24, partner: 24 };
const STAR_PATH = 'M12 2l2.29 6.84 7.22 0.07-5.8 4.3 2.17 6.88L12 15.9l-5.88 4.19 2.17-6.88-5.8-4.3 7.22-0.07z';

function Star({ double, size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="overflow-visible">
      <path d={STAR_PATH} fill="#FFD700" stroke="#8a6d00" strokeWidth="0.8" strokeLinejoin="round" />
      {double && (
        <text x="12" y="12.6" textAnchor="middle" dominantBaseline="central" fontSize="9.5" fontWeight="800" fill="#0A0A0A">2</text>
      )}
    </svg>
  );
}

function ResultMark({ result, jumpOff }) {
  // Jump-off classes get a thin outer ring, whatever the result.
  const ring = jumpOff ? 'ring-1 ring-muted/70 ring-offset-2 ring-offset-card rounded-full' : '';
  if (result.kind === 'clear' || result.kind === 'double') {
    return <span className={`inline-flex ${ring}`}><Star double={result.kind === 'double'} /></span>;
  }
  if (result.kind === 'none') return <span className="text-faint">–</span>;
  const faults = result.kind === 'faults';
  return (
    <span
      className={`inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-full px-1 text-[12px] font-semibold tabular-nums ${
        faults ? 'border border-[#3A3A3A] bg-[#2A2A2A] text-body' : 'border border-line bg-ink text-faint'
      } ${ring}`}
    >
      {result.code}
    </span>
  );
}

function KeyItem({ children, label }) {
  return <span className="flex items-center gap-1.5">{children}{label}</span>;
}

export default function SeasonTimeline({ history, limit = 20, partnerKey = 'rider', partnerTitle = 'Rider' }) {
  const months = useMemo(() => {
    const keys = new Set((history || []).map((r) => monthKey(r.class_date)).filter(Boolean));
    return [...keys].sort().reverse();
  }, [history]);
  const [month, setMonth] = useState('');
  const rounds = useMemo(() => {
    const list = month
      ? (history || []).filter((r) => monthKey(r.class_date) === month)
      : (history || []).slice(0, limit);
    return [...list].reverse();
  }, [history, month, limit]);
  const [active, setActive] = useState(null);
  const scroller = useRef(null);
  const [trackWidth, setTrackWidth] = useState(0);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) => setTrackWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [rounds.length > 0]);

  // Start on the newest round: select it and scroll it into view.
  useEffect(() => {
    setActive(rounds.length ? rounds.length - 1 : null);
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [rounds]);

  if (!(history || []).length) {
    return <p className="text-faint text-[13px] py-4">No rounds recorded yet.</p>;
  }

  const groups = monthGroups(rounds);
  const showPartner = hasSeveralPartners(rounds, partnerKey);
  const trend = heightTrend(rounds);
  const colWidth = Math.min(COL_MAX, Math.max(COL_MIN, Math.floor(trackWidth / Math.max(rounds.length, 1))));
  // The height trend gets its own thin band right above the height values,
  // so the line never runs through the numbers or symbols.
  const trendTop = ROWS.month + ROWS.date + ROWS.place + ROWS.result;
  const linePad = 4;
  const points = trend.map((y, i) => (y === null ? null : {
    x: i * colWidth + colWidth / 2,
    y: linePad + y * (ROWS.trend - linePad * 2),
  }));
  const segments = [];
  points.forEach((p) => {
    if (!p) { segments.push([]); return; }
    if (!segments.length) segments.push([]);
    segments[segments.length - 1].push(`${p.x},${p.y}`);
  });
  const current = active !== null ? rounds[active] : null;

  const labelCell = (text, height) => (
    <div className="flex items-center pr-3 text-[12px] text-muted whitespace-nowrap" style={{ height }}>{text}</div>
  );

  return (
    <>
      {months.length > 0 && (
        <div className="mb-3 flex items-center gap-2">
          <label htmlFor="tl-month" className="text-[13px] font-medium text-muted">Month</label>
          <select
            id="tl-month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded border border-line bg-ink px-2.5 py-1.5 text-[13px] text-white focus:border-gold/60 focus:outline-none"
          >
            <option value="">Last {limit} rounds</option>
            {months.map((k) => <option key={k} value={k}>{monthLabel(k)}</option>)}
          </select>
        </div>
      )}

      {!rounds.length ? (
        <p className="text-faint text-[13px] py-4">No rounds in this month.</p>
      ) : (
        <>
          <div className="flex">
            {/* Row labels stay put while the rounds scroll. */}
            <div className="shrink-0 border-r border-line/60" aria-hidden="true">
              <div style={{ height: ROWS.month }} />
              {labelCell('Date', ROWS.date)}
              {labelCell('Place', ROWS.place)}
              {labelCell('Result', ROWS.result)}
              <div style={{ height: ROWS.trend }} />
              {labelCell('Height', ROWS.height)}
              {showPartner && labelCell(partnerTitle, ROWS.partner)}
            </div>

            <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
              <div className="relative" style={{ width: rounds.length * colWidth }}>
                {/* Month headers */}
                <div className="flex" style={{ height: ROWS.month }}>
                  {groups.map((g) => (
                    <div
                      key={`${g.key}-${g.start}`}
                      className={`flex items-center text-[12px] font-semibold text-white ${g.start > 0 ? 'border-l border-line' : ''}`}
                      style={{ width: g.count * colWidth }}
                    >
                      {/* Sticky so the month name stays visible while scrolling sideways. */}
                      <span className="sticky left-0 px-2">{g.label}</span>
                    </div>
                  ))}
                </div>

                {/* Height trend band */}
                <svg
                  className="pointer-events-none absolute left-0"
                  style={{ top: trendTop }}
                  width={rounds.length * colWidth}
                  height={ROWS.trend}
                  aria-hidden="true"
                >
                  {segments.filter((s) => s.length > 1).map((s, i) => (
                    <polyline key={i} points={s.join(' ')} fill="none" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1.5" strokeLinejoin="round" />
                  ))}
                  {points.map((p, i) => p && <circle key={i} cx={p.x} cy={p.y} r="2" fill="#FFFFFF" fillOpacity="0.45" />)}
                </svg>

                <div className="relative flex" role="group" aria-label="Rounds, oldest to newest">
                  {rounds.map((r, i) => {
                    const result = resultOf(r);
                    const firstOfMonth = groups.some((g) => g.start === i && i > 0);
                    const selected = active === i;
                    return (
                      <button
                        key={r.id || i}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`${shortDate(r.class_date)}, ${r.event_name || 'event'}, place ${placeLabel(r)}, ${result.label}, ${heightLabel(r)} metres`}
                        onMouseEnter={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        onClick={() => setActive(i)}
                        className={`flex shrink-0 flex-col items-center rounded-md text-center transition-colors duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-gold/60 ${
                          selected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                        } ${firstOfMonth ? 'border-l border-line rounded-l-none' : ''}`}
                        style={{ width: colWidth }}
                      >
                        <span className="flex flex-col items-center justify-center text-[11px] text-faint tabular-nums" style={{ height: ROWS.date }}>
                          {shortDate(r.class_date)}
                          <span className={`mt-0.5 h-[2px] w-3 rounded-full ${isPremier(r) ? 'bg-sky' : 'bg-transparent'}`} />
                        </span>
                        <span className="flex items-center text-[18px] font-semibold leading-none tabular-nums text-white" style={{ height: ROWS.place }}>
                          {placeLabel(r)}
                        </span>
                        <span className="flex items-center" style={{ height: ROWS.result }}>
                          <ResultMark result={result} jumpOff={isJumpOff(r)} />
                        </span>
                        <span aria-hidden="true" style={{ height: ROWS.trend }} />
                        <span className="flex items-center text-[12px] font-medium tabular-nums text-muted" style={{ height: ROWS.height }}>
                          {heightLabel(r)}
                        </span>
                        {showPartner && (
                          <span className="flex items-center text-[11px] text-faint truncate max-w-full px-1" style={{ height: ROWS.partner }}>
                            {String(r[partnerKey] || '–').split(/\s+/)[0]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Details of the selected round */}
          <div className="mt-3 min-h-[52px] rounded-md border border-line/60 bg-ink/40 px-3 py-2.5 text-[13px]" aria-live="polite">
            {current && (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold text-white">{current.event_name || 'Unknown show'}</span>
                  <span className="text-faint tabular-nums">{shortDate(current.class_date)}</span>
                  {isPremier(current) && <span className="text-[11px] font-medium text-sky">{current.event_tier}</span>}
                </div>
                <div className="mt-0.5 text-muted">
                  {[current.class_name, current[partnerKey] && `${partnerTitle}: ${current[partnerKey]}`,
                    `Place ${placeLabel(current)}`, resultOf(current).label,
                    current.height_cm && `${heightLabel(current)}m`, isJumpOff(current) && 'Jump-off class']
                    .filter(Boolean).join(' · ')}
                </div>
              </>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-muted">
            <KeyItem label="Clear"><Star size={16} /></KeyItem>
            <KeyItem label="Double clear"><Star size={16} double /></KeyItem>
            <KeyItem label="Faults">
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-[#3A3A3A] bg-[#2A2A2A] px-1 text-[10px] font-semibold text-body">4</span>
            </KeyItem>
            <KeyItem label="Retired / Eliminated">
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-line bg-ink px-1 text-[10px] font-semibold text-faint">R</span>
            </KeyItem>
            <KeyItem label="Jump-off class">
              <span className="inline-block h-3 w-3 rounded-full ring-1 ring-muted/70 ring-offset-2 ring-offset-card" />
            </KeyItem>
            <KeyItem label="Premier event or Grand Prix"><span className="inline-block h-[2px] w-3 rounded-full bg-sky" /></KeyItem>
            <KeyItem label="Height trend">
              <svg width="18" height="10" aria-hidden="true"><polyline points="1,8 9,5 17,2" fill="none" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.5" /></svg>
            </KeyItem>
          </div>
        </>
      )}
    </>
  );
}
