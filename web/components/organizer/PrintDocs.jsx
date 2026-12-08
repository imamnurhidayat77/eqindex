'use client';
// Show office printouts (Equipe-style): start lists, score sheets for the
// judges' box, and result lists. One class per page, A4, black on white.
// The browser prints them or saves them as PDF.
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { BTN_PRIMARY } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { FORMAT_OPTIONS, SECOND_ROUND, faultsText, timeText } from '../../lib/live.mjs';
import { programme, showDays } from '../../lib/organizer.mjs';
import { useShell } from './Shell';
import { shellShow } from './ShowWorkspace';
import { Note } from './bits';

const DOCS = [
  ['start', 'Start lists'],
  ['sheets', 'Score sheets'],
  ['results', 'Results'],
];
const CHIP = 'h-9 border px-3 text-[13px] cursor-pointer transition-colors duration-150 ease-out';
const chipTone = (on) => (on ? 'border-white bg-card2 text-white' : 'border-line text-muted hover:text-white');
// Print only: white paper, no app chrome, one class per page.
const PRINT_CSS = `@media print {
  @page { size: A4; margin: 14mm; }
  html, body { background: #fff !important; color: #000 !important; }
  .print-sheet { break-after: page; box-shadow: none !important; margin: 0 !important; padding: 0 !important; }
  .print-sheet:last-child { break-after: auto; }
}`;

export default function PrintDocs() {
  const { id } = useParams();
  const search = useSearchParams();
  const call = useAdminApi();
  const live = useLiveConsole();
  const { setShow } = useShell();
  const [view, setView] = useState(null);
  const [details, setDetails] = useState({});
  const [err, setErr] = useState('');
  const [doc, setDoc] = useState(DOCS.some(([k]) => k === search.get('doc')) ? search.get('doc') : 'start');
  const [day, setDay] = useState(search.get('day') || 'all');
  const onlyClass = search.get('class');

  useEffect(() => {
    call(`${live.api}/shows/${id}`).then(setView).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => {
    if (!view) return undefined;
    setShow(shellShow(view, id));
    return () => setShow(null);
  }, [view, id, setShow]);

  const classes = useMemo(() => {
    if (!view) return [];
    const all = programme(view.classes).flatMap((d) => d.rings.flatMap((r) => r.classes));
    return all.filter((c) => (onlyClass ? c.id === onlyClass : (day === 'all' || c.class_date === day) && (c.starters > 0 || c.scratched > 0)));
  }, [view, day, onlyClass]);

  // Rows per class, fetched once each.
  useEffect(() => {
    for (const c of classes) {
      if (details[c.id]) continue;
      call(`${live.api}/classes/${c.id}`).then((d) => setDetails((m) => ({ ...m, [c.id]: d }))).catch((e) => setErr(e.message));
    }
  }, [classes.map((c) => c.id).join(',')]);

  if (!view) return err ? <Note err={err} /> : <p className="text-[13px] text-muted">Loading…</p>;
  const days = showDays(view.show.date_start, view.show.date_end);
  const shown = classes.filter((c) => (doc === 'results' ? c.scored > 0 : doc === 'sheets' ? c.starters > 0 : true));
  const ready = shown.every((c) => details[c.id]);

  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="print:hidden">
        <Link href={`/organizer/shows/${id}?tab=run`} className="text-[13px] text-muted no-underline hover:text-white">← {view.show.name}</Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-[30px] font-medium leading-tight text-white [letter-spacing:-0.03em]">Print</h1>
          <button type="button" className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} disabled={!ready || !shown.length} onClick={() => window.print()}>
            {ready ? 'Print or save as PDF' : 'Preparing…'}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Document">
          {DOCS.map(([k, label]) => <button key={k} type="button" aria-pressed={doc === k} className={`${CHIP} ${chipTone(doc === k)}`} onClick={() => setDoc(k)}>{label}</button>)}
        </div>
        {!onlyClass && days.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Day">
            {['all', ...days].map((d) => <button key={d} type="button" aria-pressed={day === d} className={`${CHIP} ${chipTone(day === d)}`} onClick={() => setDay(d)}>{d === 'all' ? 'Every day' : fmtDay(d)}</button>)}
          </div>
        )}
        <p className="mt-3 text-[13px] text-muted">
          {shown.length} {shown.length === 1 ? 'class' : 'classes'}, one per page. {doc === 'results' ? 'Only classes with scores.' : 'Only classes with riders.'}
        </p>
        <Note err={err} />
      </div>
      <div className="mt-6 space-y-6 print:mt-0 print:space-y-0">
        {shown.map((c) => details[c.id] && <Sheet key={c.id} doc={doc} show={view.show} d={details[c.id]} />)}
      </div>
    </>
  );
}

function Sheet({ doc, show, d }) {
  const c = d.class;
  const rows = [...d.rows].sort((a, b) => a.start_order - b.start_order);
  const second = SECOND_ROUND[c.format];
  const format = FORMAT_OPTIONS.find((f) => f.value === c.format)?.label;
  const title = { start: 'Start list', sheets: 'Score sheet', results: c.status === 'official' ? 'Results' : 'Provisional results' }[doc];
  return (
    <article className="print-sheet mx-auto max-w-[794px] bg-white p-10 text-[12px] leading-snug text-black shadow-[0_2px_12px_rgba(0,0,0,0.4)]">
      <header className="mb-4 flex items-start justify-between gap-4 border-b-2 border-black pb-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.08em]">{show.name}</p>
          <h2 className="mt-1 text-[20px] font-bold leading-tight">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</h2>
          <p className="mt-1">
            {fmtDay(c.class_date)}{c.ring ? ` · ${c.ring}` : ''}{c.starts_at ? ` · starts ${c.starts_at}` : ''}
            {c.height_cm ? ` · ${c.height_cm}cm` : ''}{format ? ` · ${format}` : ''}
          </p>
          {d.setup?.sponsor_name && <p className="mt-1 italic">Presented by {d.setup.sponsor_name}</p>}
        </div>
        <p className="shrink-0 text-right text-[14px] font-bold uppercase">{title}</p>
      </header>
      {doc === 'start' && <StartTable rows={rows} />}
      {doc === 'sheets' && <SheetTable rows={rows} second={second} />}
      {doc === 'results' && <ResultTable rows={d.rows} second={second} />}
      <footer className="mt-4 flex justify-between border-t border-black/40 pt-2 text-[10px]">
        <span>EQEvents · printed {new Date().toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', dateStyle: 'medium', timeStyle: 'short' })}</span>
        {doc === 'sheets' && <span>Judge: ______________________ Signed: ______________</span>}
      </footer>
    </article>
  );
}

const TH = 'border-b border-black px-1.5 py-1 text-left font-semibold';
const TD = 'border-b border-black/25 px-1.5 py-1.5 align-top';

function StartTable({ rows }) {
  return (
    <table className="w-full border-collapse">
      <thead><tr><th className={`${TH} w-10`}>No.</th><th className={`${TH} w-14`}>Time</th><th className={TH}>Rider</th><th className={TH}>Horse</th><th className={`${TH} w-20`}>Note</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.entry_id} className={r.state === 'scratched' ? 'text-black/50 line-through' : ''}>
            <td className={`${TD} tabular-nums`}>{r.start_order}</td>
            <td className={`${TD} tabular-nums`}>{r.state === 'scratched' ? '' : r.est_time || ''}</td>
            <td className={TD}>{r.rider_name}</td>
            <td className={TD}>{r.horse_name}</td>
            <td className={TD}>{r.state === 'scratched' ? 'Scratched' : r.hc ? 'HC' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Blank boxes for the judges to write in, one row per rider still in.
function SheetTable({ rows, second }) {
  const box = `${TD} border-l border-black/25 h-9`;
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={`${TH} w-10`}>No.</th><th className={TH}>Rider / Horse</th>
          <th className={`${TH} w-16 border-l border-black/25`}>Faults</th><th className={`${TH} w-20`}>Time</th>
          {second && <><th className={`${TH} w-16 border-l border-black/25`}>{second}</th><th className={`${TH} w-20`}>Time</th></>}
          <th className={`${TH} w-24 border-l border-black/25`}>Note</th>
        </tr>
      </thead>
      <tbody>
        {rows.filter((r) => r.state !== 'scratched').map((r) => (
          <tr key={r.entry_id}>
            <td className={`${TD} tabular-nums`}>{r.start_order}</td>
            <td className={TD}><b className="font-semibold">{r.rider_name}</b><br />{r.horse_name}{r.hc ? ' (HC)' : ''}</td>
            <td className={box} /><td className={box} />
            {second && <><td className={box} /><td className={box} /></>}
            <td className={box} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ResultTable({ rows, second }) {
  const placed = rows.filter((r) => r.state !== 'scratched' && (r.r1 || r.r2));
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={`${TH} w-12`}>Place</th><th className={TH}>Rider</th><th className={TH}>Horse</th>
          <th className={`${TH} w-14 text-right`}>Faults</th><th className={`${TH} w-16 text-right`}>Time</th>
          {second && <><th className={`${TH} w-14 text-right`}>{second}</th><th className={`${TH} w-16 text-right`}>Time</th></>}
        </tr>
      </thead>
      <tbody>
        {placed.map((r) => (
          <tr key={r.entry_id}>
            <td className={`${TD} tabular-nums font-semibold`}>{r.hc ? 'HC' : r.place ?? ''}</td>
            <td className={TD}>{r.rider_name}</td>
            <td className={TD}>{r.horse_name}</td>
            <td className={`${TD} text-right tabular-nums`}>{faultsText(r.r1)}</td>
            <td className={`${TD} text-right tabular-nums`}>{timeText(r.r1)}</td>
            {second && <><td className={`${TD} text-right tabular-nums`}>{faultsText(r.r2)}</td><td className={`${TD} text-right tabular-nums`}>{timeText(r.r2)}</td></>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
