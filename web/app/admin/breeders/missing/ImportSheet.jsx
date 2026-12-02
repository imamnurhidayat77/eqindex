'use client';
import { useMemo, useState } from 'react';
import Modal, { BTN_OUTLINE } from '../../../../components/Modal';
import { FILE } from '../../../../components/AdminForm';
import Switch from '../../../../components/Switch';
import { useAdminApi } from '../../../../components/useAdminApi';
import { BTN_PRIMARY, BADGE, badge } from '../../../../lib/admin-tokens';
import { readSheetFile } from '../../../../lib/sheet-rows';

// Columns of the horses export sheet (api/scripts/import-breeders.mjs uses the same).
const SHEET_ID = 'Horse ID (do not edit)';
const SHEET_BREEDER = 'Breeder';
const MINI_TH = 'sticky top-0 bg-card text-left text-[12px] text-muted font-medium px-2 py-2 border-b border-line';
const MINI_TD = 'px-2 py-1.5 border-b border-rowline align-top';

const n = (x, one, many = `${one}s`) => `${x.toLocaleString('en-NZ')} ${x === 1 ? one : many}`;

function downloadCsv(rows, name) {
  const cols = ['id', 'horse', 'old_breeder', 'new_breeder'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = [cols.join(','), ...rows.map((r) => cols.map((k) => q(r[k])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Admin > Missing breeders > Import sheet: read a filled-in horses
// export in the browser, preview what changes, apply, and undo if needed.
export default function ImportSheet({ onClose, onImported }) {
  const call = useAdminApi();
  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState(null); // { changes, problems, sheet_rows, with_breeder }
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null); // { updated, skipped, applied, undone }

  const fills = useMemo(() => (plan?.changes || []).filter((c) => !c.old_breeder), [plan]);
  const replaces = useMemo(() => (plan?.changes || []).filter((c) => c.old_breeder), [plan]);
  const chosen = replace ? plan?.changes || [] : fills;
  const newNames = new Set(chosen.filter((c) => c.new_to_master).map((c) => c.new_breeder.toLowerCase())).size;

  async function pick(e) {
    const f = e.target.files?.[0];
    setFile(f || null); setPlan(null); setErr(''); setReplace(false);
    if (!f) return;
    setBusy('read');
    try {
      const sheet = await readSheetFile(f, SHEET_ID);
      if (sheet.length && !(SHEET_BREEDER in sheet[0])) throw new Error(`The sheet has no "${SHEET_BREEDER}" column.`);
      const rows = sheet.map((r) => ({ id: r[SHEET_ID], breeder: r[SHEET_BREEDER] }));
      setPlan(await call('/admin/breeders/import/preview', { method: 'POST', body: JSON.stringify({ rows }) }));
    } catch (e2) { setErr(e2.message); }
    setBusy('');
  }

  async function write(changes, undo) {
    setBusy(undo ? 'undo' : 'apply'); setErr('');
    try {
      const out = await call('/admin/breeders/import', { method: 'POST', body: JSON.stringify({ changes, undo }) });
      const names = new Map(changes.map((c) => [c.id, c.horse]));
      const applied = out.applied.map((a) => ({ ...a, horse: names.get(a.id) || '' }));
      setResult(undo ? { ...result, undone: out.updated } : { ...out, applied });
      onImported();
    } catch (e2) { setErr(e2.message); }
    setBusy('');
  }

  const undoChanges = () => result.applied.map((a) => ({ id: a.id, horse: a.horse, old_breeder: a.new_breeder, new_breeder: a.old_breeder }));

  if (result) {
    const done = result.undone !== undefined;
    return (
      <Modal title={done ? 'Import undone' : 'Breeders imported'} onClose={onClose}
        footer={[
          !done && result.updated > 0 && <button key="csv" type="button" className={BTN_OUTLINE}
            onClick={() => downloadCsv(result.applied, `breeders-import-${new Date().toISOString().slice(0, 10)}.csv`)}>Download changes</button>,
          !done && result.updated > 0 && <button key="undo" type="button" className={BTN_OUTLINE} disabled={!!busy}
            onClick={() => write(undoChanges(), true)}>{busy === 'undo' ? 'Undoing…' : 'Undo import'}</button>,
          <button key="ok" type="button" className={BTN_PRIMARY} onClick={onClose} data-autofocus>Done</button>,
        ].filter(Boolean)}>
        <p className="text-sm text-body leading-relaxed" role="status">
          {done
            ? `${n(result.undone, 'horse')} put back to the breeder they had before.`
            : `${n(result.updated, 'horse')} updated.`}
          {!done && result.skipped > 0 && ` ${n(result.skipped, 'horse')} left alone because their breeder changed after the preview.`}
        </p>
        {done && <p className="mt-2 text-[13px] text-muted leading-relaxed">Names the import added stay in Breeders. Delete them there if they are no longer needed.</p>}
        {!done && result.updated > 0 && <p className="mt-2 text-[13px] text-muted leading-relaxed">You can undo while this window is open. Download the changes if you want a record.</p>}
        {err && <p className="mt-3 text-blood text-[13px]" role="alert">{err}</p>}
      </Modal>
    );
  }

  return (
    <Modal wide title="Import breeders from a sheet" onClose={busy ? () => {} : onClose}
      sub={`A filled-in horses export, as .xlsx or CSV. Horses are matched by the "${SHEET_ID}" column. Empty Breeder cells are skipped, so an import never clears a breeder.`}
      footer={[
        <button key="cancel" type="button" className={BTN_OUTLINE} onClick={onClose} disabled={!!busy}>Cancel</button>,
        <button key="go" type="button" className={`${BTN_PRIMARY} disabled:opacity-60`} disabled={!!busy || !chosen.length}
          onClick={() => write(chosen.map(({ id, horse, old_breeder, new_breeder }) => ({ id, horse, old_breeder, new_breeder })), false)}>
          {busy === 'apply' ? 'Importing…' : chosen.length ? `Import ${n(chosen.length, 'breeder')}` : 'Import'}
        </button>,
      ]}>
      <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className={FILE} onChange={pick} disabled={!!busy} aria-label="Breeder sheet" />
      {busy === 'read' && <p className="mt-4 text-sm text-muted" role="status">Reading {file?.name}…</p>}
      {err && <p className="mt-4 text-blood text-[13px]" role="alert">{err}</p>}

      {plan && (
        <div className="mt-5">
          <p className="text-sm text-body leading-relaxed">
            {n(plan.sheet_rows, 'row')} in the sheet, {plan.with_breeder.toLocaleString('en-NZ')} with a breeder.{' '}
            {plan.changes.length
              ? <>{n(fills.length, 'horse')} without a breeder will get one{replaces.length ? <>, {n(replaces.length, 'horse')} already {replaces.length === 1 ? 'has' : 'have'} a different one</> : null}.</>
              : 'Every breeder in the sheet is already in EQIndex. Nothing to import.'}
          </p>
          {replaces.length > 0 && (
            <div className="mt-3 flex items-center gap-3 rounded-md border border-line px-3 py-2.5">
              <Switch on={replace} onFlip={() => setReplace((v) => !v)} label="Also replace breeders that are already filled in" size="sm" />
              <span className="text-[13px] text-body">Also replace the {n(replaces.length, 'breeder')} that {replaces.length === 1 ? 'is' : 'are'} already filled in</span>
            </div>
          )}
          {chosen.length > 0 && (
            <>
              <p className="mt-4 mb-2 text-[13px] text-muted">
                {newNames ? `${n(newNames, 'new name')} will be added to Breeders (marked new). ` : ''}Other names match the Breeders list and keep its spelling.
              </p>
              <div className="max-h-[340px] overflow-auto rounded-md border border-line">
                <table className="w-full border-collapse text-[13px]">
                  <thead><tr><th className={MINI_TH}>Horse</th><th className={MINI_TH}>Now</th><th className={MINI_TH}>From the sheet</th></tr></thead>
                  <tbody>
                    {chosen.map((c) => (
                      <tr key={c.id}>
                        <td className={`${MINI_TD} font-medium break-words`}>{c.horse}</td>
                        <td className={`${MINI_TD} text-muted break-words`}>{c.old_breeder || '—'}</td>
                        <td className={`${MINI_TD} break-words`}>
                          {c.new_breeder}{c.new_to_master && <span className={`ml-2 ${badge(BADGE.gold)}`}>new</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {plan.problems.length > 0 && (
            <details className="mt-4 text-[13px]">
              <summary className="cursor-pointer text-muted hover:text-body">{n(plan.problems.length, 'row')} skipped</summary>
              <ul className="mt-2 max-h-40 overflow-auto list-disc pl-5 text-faint space-y-0.5">
                {plan.problems.map((p, i) => <li key={i} className="break-words">{p}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </Modal>
  );
}
