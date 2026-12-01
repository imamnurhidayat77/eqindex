'use client';
// EQIndex rating (Model B) — single live config. No versions, no drafts:
// edit the weights, Save, live immediately. Every save is snapshotted as
// a new active version behind the scenes (audit trail, rollback via Scoring).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CARD, H1, SUB, BTN, BTN_PRIMARY, LINK } from '../../../lib/admin-tokens';
import { ConfirmDialog } from '../../../components/Modal';
import { useAdminApi } from '../../../components/useAdminApi';
import { AdminFormSk } from '../../../components/Skeletons';
import ModelBEditor, { SampleRound } from '../../../components/ModelBEditor';
import { effectiveModelb, modelbProblems } from '../../../lib/modelb.mjs';

export default function AdminRating() {
  const call = useAdminApi();
  const [meta, setMeta] = useState(null);
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [asking, setAsking] = useState(false);
  const dirty = !!(meta && draft) && JSON.stringify(draft) !== JSON.stringify(meta.params || {});
  const problems = modelbProblems(effectiveModelb(draft));
  const problemCount = Object.keys(problems).length;

  async function load() {
    setErr('');
    try {
      const v = await call('/admin/rating/active');
      setMeta(v);
      setDraft(v.params ? JSON.parse(JSON.stringify(v.params)) : {});
    } catch (e) { setErr(e.message); setMeta(null); }
  }
  useEffect(() => { load(); }, []);

  async function save() {
    setAsking(false);
    if (!draft) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      // Table rows are stored low to high, whatever order they were typed in.
      const modelb = draft.modelb ? { ...draft.modelb, heightBase: [...draft.modelb.heightBase].sort((a, b) => a[0] - b[0]) } : {};
      const v = await call('/admin/rating/active', { method: 'PUT', body: JSON.stringify({ modelb }) });
      setMeta(v);
      setDraft(v.params ? JSON.parse(JSON.stringify(v.params)) : {});
      setSavedAt(new Date());
      setNotice(`Live as v${v.version} — rating views use these weights immediately.`);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  return (
    <>
      <h1 className={H1}>Rating</h1>
      <p className={SUB}>How every horse and rider rating on the site is worked out{meta ? ` (${meta.season}, version ${meta.version})` : ''}. Each round gets points for its fence height, then those points go up or down for faults, placing, class size, difficulty, event and format. Saving puts the changes live for every visitor. Every save is kept, so you can roll back under <Link className={LINK} href="/admin/scoring">Scoring</Link>.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm">{notice}</p></section>}
      {draft ? (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <ModelBEditor draft={draft} setDraft={setDraft} errors={problems} />
            <div className="sticky bottom-0 z-10 -mx-1 mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card px-4 py-3">
              <button className={BTN_PRIMARY} disabled={busy || !dirty || problemCount > 0} onClick={() => setAsking(true)}>{busy ? 'Saving…' : 'Save and go live'}</button>
              {dirty && !busy && <button className={BTN} onClick={() => setDraft(JSON.parse(JSON.stringify(meta.params || {})))}>Discard changes</button>}
              <span className={`text-[13px] ${problemCount ? 'text-blood' : 'text-muted'}`} role="status">
                {problemCount ? `Fix ${problemCount} highlighted field${problemCount === 1 ? '' : 's'} before saving.`
                  : dirty ? 'Unsaved changes.'
                  : savedAt ? `Saved ${savedAt.toLocaleTimeString()}.` : 'No unsaved changes.'}
              </span>
            </div>
          </div>
          <aside className="xl:sticky xl:top-20">
            <SampleRound draft={draft} hasErrors={problemCount > 0} />
          </aside>
        </div>
      ) : !err && (
        <AdminFormSk rows={4} />
      )}
      {asking && (
        <ConfirmDialog
          title="Put these weights live?"
          body={<p>Every horse and rider rating on the public site is recalculated with the new weights right away. The current version stays in Scoring if you need to roll back.</p>}
          confirmLabel="Save and go live"
          danger={false}
          onCancel={() => setAsking(false)}
          onConfirm={save}
        />
      )}
    </>
  );
}
