'use client';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import Modal from './Modal';
import { shortDate } from '../lib/season-timeline.mjs';

const fmt = (v) => (v === null || v === undefined ? '–' : Number(v).toFixed(2).replace(/\.00$/, ''));
const Chevron = ({ className = '' }) => (
  <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
);

// Hero rating panel on rider and horse profiles. Opens the breakdown:
// which rounds make up the rating (best N round scores).
export default function RatingBreakdown({ kind, id, rating, rank, eligible, roundsNeeded, minRounds, listName }) {
  const [open, setOpen] = useState(false);
  const shown = rating === null || !eligible ? '–' : rating.toFixed(1);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={rating === null}
        aria-label={rating === null ? 'No rating yet' : 'Open the rating breakdown'}
        className="group min-w-[168px] rounded-lg border border-line bg-ink/50 px-4 py-3 text-left enabled:cursor-pointer transition-[border-color,background-color] duration-150 ease-out enabled:hover:border-faint/50 enabled:hover:bg-white/[0.02] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white/10">
        <div className="text-[12px] font-medium text-muted">EQIndex rating</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-[26px] font-semibold leading-none tabular-nums text-gold">{shown}</span>
          {rank ? <span className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-body">#{rank}</span> : null}
        </div>
        {!!roundsNeeded && <div className="mt-1.5 text-[11px] text-faint">{roundsNeeded} more round{roundsNeeded === 1 ? '' : 's'} to be ranked</div>}
        {rating !== null && (
          <div className="mt-2 inline-flex items-center gap-1 text-[12px] text-muted transition-colors duration-150 group-hover:text-white">
            Rating breakdown <Chevron />
          </div>
        )}
      </button>
      {open && <RatingModal kind={kind} id={id} rank={rank} eligible={eligible} roundsNeeded={roundsNeeded} minRounds={minRounds} listName={listName} onClose={() => setOpen(false)} />}
    </>
  );
}

function RatingModal({ kind, id, rank, eligible, roundsNeeded, minRounds, listName, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/rankings/modelb/breakdown?${kind}_id=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!Array.isArray(j?.data?.rounds)) throw new Error('Bad response');
        setData(j.data);
      })
      .catch(() => setErr('Could not load the rating breakdown. Try again in a moment.'));
  }, [kind, id]);

  const counted = (data?.rounds || []).filter((r) => r.counted);
  const rest = (data?.rounds || []).filter((r) => !r.counted);
  const partner = kind === 'horse' ? 'rider' : 'horse';
  const bestN = data?.best_n ?? 12;

  return (
    <Modal wide onClose={onClose} title="Rating breakdown"
      sub={`The rating is the total of this ${kind}'s best ${bestN} round scores${minRounds ? ` from at least ${minRounds} rounds` : ''}.`}>
      <dl className="mb-5 grid grid-cols-3 divide-x divide-line rounded-lg border border-line">
        <Figure label={eligible === false ? 'Provisional' : 'Rating'} value={data ? <span className="text-gold">{Number(data.total).toFixed(1)}</span> : '–'} />
        <Figure label={`${listName} list`} value={rank ? `#${rank}` : <span className="text-[13px] font-normal text-faint">{roundsNeeded ? `${roundsNeeded} more round${roundsNeeded === 1 ? '' : 's'}` : 'Not ranked'}</span>} />
        <Figure label="Counted" value={data ? <>{counted.length}<span className="ml-1 text-[12px] font-normal text-faint">of {data.rounds.length}</span></> : '–'} />
      </dl>

      {err && <p className="py-2 text-[13px] text-blood">{err}</p>}
      {!data && !err && <p className="py-6 text-center text-[13px] text-faint">Loading rounds…</p>}
      {data && (
        <>
          <h3 className="mb-1 text-[13px] font-semibold text-white">Counted rounds</h3>
          <Rounds rows={counted} partner={partner} />
          <div className="mt-1 flex justify-between border-t border-line pt-3 text-[13px]">
            <span className="text-muted">Total of the best {counted.length}</span>
            <span className="font-semibold tabular-nums text-gold">{Number(data.total).toFixed(1)}</span>
          </div>
          {!!rest.length && (
            <details className="mt-5 rounded-lg border border-line">
              <summary className="cursor-pointer px-4 py-2.5 text-[13px] text-muted hover:text-white">Rounds not counted ({rest.length})</summary>
              <div className="px-4 pb-2"><Rounds rows={rest} partner={partner} muted /></div>
            </details>
          )}
        </>
      )}
    </Modal>
  );
}

function Figure({ label, value }) {
  return (
    <div className="min-w-0 px-3 py-3 sm:px-4">
      <dt className="truncate text-[12px] text-muted">{label}</dt>
      <dd className="mt-1 text-[18px] font-semibold tabular-nums text-white">{value}</dd>
    </div>
  );
}

const resultOf = (r) => (r.status && r.status !== 'finished'
  ? r.status.charAt(0).toUpperCase() + r.status.slice(1)
  : `${fmt(r.total_faults)} fault${Number(r.total_faults) === 1 ? '' : 's'}`);
const roundFacts = (r) => `${r.height_cm ? `${(r.height_cm / 100).toFixed(2)}m` : '–'} · ${r.finish_place ? `place ${r.finish_place}` : 'unplaced'} · ${resultOf(r)}`;

function Rounds({ rows, partner, muted = false }) {
  return (
    <ul className={`divide-y divide-line/60 ${muted ? 'text-faint' : ''}`}>
      {rows.map((r) => (
        <li key={r.round_id} className="flex items-start gap-3 py-2.5">
          <span className="min-w-0 flex-1">
            <span className={`block text-[13px] ${muted ? '' : 'text-body'}`}>{r.class_name}</span>
            <span className="block text-[12px] text-faint">{shortDate(r.class_date)} · {r.event_name} · {r[partner]}</span>
            <span className="block text-[12px] text-muted sm:hidden">{roundFacts(r)}</span>
          </span>
          <span className="hidden shrink-0 pt-0.5 text-right text-[12px] tabular-nums text-muted sm:block">{roundFacts(r)}</span>
          <span className={`w-14 shrink-0 text-right text-[14px] font-semibold tabular-nums ${muted ? '' : 'text-white'}`}>{Number(r.modelb).toFixed(1)}</span>
        </li>
      ))}
    </ul>
  );
}
