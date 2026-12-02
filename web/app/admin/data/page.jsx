'use client';
import { useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, H1, H2, SUB, BTN, BTN_PRIMARY, BTN_DANGER } from '../../../lib/admin-tokens';
import { FIELD, FormField, FormNotice } from '../../../components/AdminForm';
import { ConfirmDialog } from '../../../components/Modal';
import { useConfirm } from '../../../components/useConfirm';

// The API refuses /admin/wipe in production (prod and dev share one database).
const WIPE_ENABLED = process.env.NODE_ENV !== 'production';

export default function AdminData() {
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [askConfirm, confirmDialog] = useConfirm();
  const [askMaintenance, setAskMaintenance] = useState(false);
  function download() {
    window.location.href = `${API}/admin/export`;
  }
  async function maintenance() {
    setAskMaintenance(false);
    setErr(''); setMsg(''); setBusy(true);
    try {
      const res = await fetch(`${API}/admin/maintenance/run`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks: ['retention', 'nudges'] }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      const r = j.data?.retention || {}, n = j.data?.nudges || {};
      setMsg(`Maintenance done: ${r.cleaned ?? 0} stale drafts cleaned, ${n.nudged ?? 0} checkout reminders sent.`);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  async function wipe() {
    setErr(''); setMsg('');
    if (confirm !== 'WIPE COMPETITION DATA') { setErr('Type the exact phrase to confirm.'); return; }
    if (!(await askConfirm({ title: 'Delete ALL competition data?', body: 'Events, classes and results are removed. Horses, riders and users stay. Export first if you may need it back.', confirmLabel: 'Wipe competition data' }))) return;
    setBusy(true);
    try {
      const res = await fetch(`${API}/admin/export`.replace('/export', '/wipe'), {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      setMsg(`Wiped: ${Object.entries(j.deleted).map(([k, v]) => `${k} ${v}`).join(', ')}. Export first if you need it back.`);
      setConfirm('');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <>
      <h1 className={H1}>Data tools</h1>
      <p className={SUB}>Backup before you touch anything destructive.</p>
      <FormNotice tone="error">{err}</FormNotice>
      <FormNotice tone="success">{msg}</FormNotice>
      <section className={CARD}>
        <h2 className={H2}>Full backup (JSON)</h2>
        <p className="text-muted text-sm mt-1 mb-3">Every table, password hashes stripped. The download only works while you are logged in as admin.</p>
        <button className={BTN_PRIMARY} onClick={download}>Download backup</button>
      </section>
      <section className={CARD}>
        <h2 className={H2}>Maintenance: retention & reminders</h2>
        <p className="text-muted text-sm mt-1 mb-3">Deletes storage files of unpublished drafts older than 90 days (published work never touched) and sends one checkout reminder per stale pending order. For automation, schedule Cloud Scheduler against <code>/admin/maintenance/run</code> with header <code>x-maintenance-secret</code> = MAINTENANCE_SECRET.</p>
        <button className={BTN} disabled={busy} onClick={() => setAskMaintenance(true)}>{busy ? 'Running…' : 'Run maintenance now'}</button>
      </section>
      {WIPE_ENABLED && <section className={`${CARD} !border-blood/40`}>
        <h2 className={`${H2} text-blood`}>Danger zone: wipe competition data</h2>
        <p className="text-muted text-sm mt-1 mb-4">Deletes rounds, classes, events, series standings, raw results and weather cache. Horses, riders and users stay. Type <code>WIPE COMPETITION DATA</code> to arm.</p>
        <FormField label="Confirmation phrase" className="max-w-[320px]">
          <input className={FIELD} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="WIPE COMPETITION DATA" autoComplete="off" spellCheck={false} />
        </FormField>
        <div className="mt-3">
          <button className={BTN_DANGER} disabled={busy} onClick={wipe}>{busy ? 'Wiping…' : 'Wipe competition data'}</button>
        </div>
      </section>}
      {askMaintenance && (
        <ConfirmDialog
          title="Run maintenance now?"
          body={<p>Draft files older than 90 days are deleted for good, and every buyer with a stale pending order gets a reminder email. These emails go to real buyers.</p>}
          confirmLabel="Run maintenance"
          onCancel={() => setAskMaintenance(false)}
          onConfirm={maintenance}
        />
      )}
      {confirmDialog}
    </>
  );
}
