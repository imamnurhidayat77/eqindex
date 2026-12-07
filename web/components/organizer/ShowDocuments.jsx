'use client';
// Build > Files: documents riders open from the entry page (prize list,
// schedule, map, rules), like Equipe's show files. Drop files or pick them;
// each uploads at once, with its own row showing progress or the error.
import { useRef, useState } from 'react';
import { API } from '../../lib/api';
import { BTN, CARD } from '../../lib/admin-tokens';
import { FIELD } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { useConfirm } from '../useConfirm';
import { docKind, fileSize } from '../../lib/documents.mjs';
import { Note } from './bits';

const ACTION = 'text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer';
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx';

export default function ShowDocuments({ showId, docs, reload, canManage }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState([]); // rows still uploading: { key, name, err }
  const [editing, setEditing] = useState(null); // { id, title }
  const [msg, setMsg] = useState({});
  const [confirm, confirmDialog] = useConfirm();
  const base = `${live.api}/shows/${showId}/documents`;

  async function send(files) {
    const picked = [...files];
    if (!picked.length) return;
    const rows = picked.map((f) => ({ key: `${f.name}${f.size}${Math.random()}`, name: f.name, err: '' }));
    setSending((s) => [...s, ...rows]); setMsg({});
    await Promise.all(picked.map(async (f, i) => {
      const fd = new FormData();
      fd.set('file', f);
      try {
        await call(base, { method: 'POST', body: fd, headers: {} });
        setSending((s) => s.filter((r) => r.key !== rows[i].key));
      } catch (e) { setSending((s) => s.map((r) => (r.key === rows[i].key ? { ...r, err: e.message } : r))); }
    }));
    await reload();
  }
  async function rename(e) {
    e.preventDefault();
    const { id, title } = editing;
    setEditing(null);
    try { await call(`${base}/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }); await reload(); } catch (x) { setMsg({ err: x.message }); }
  }
  async function remove(d) {
    if (!(await confirm({ title: `Remove ${d.title}?`, body: 'Riders can no longer open it. Upload it again if you change your mind.', confirmLabel: 'Remove file' }))) return;
    try { await call(`${base}/${d.id}`, { method: 'DELETE' }); await reload(); setMsg({ ok: `${d.title} removed.` }); } catch (x) { setMsg({ err: x.message }); }
  }

  if (!docs) return <div className={CARD}><p className="text-[13px] text-muted">Loading files…</p></div>;
  return (
    <div className={CARD} id="files">
      <h3 className="text-[16px] font-semibold text-white">Files</h3>
      <p className="mt-1 max-w-2xl text-[13px] text-muted">Prize list, schedule, map, rules. Riders open them from the entry page. PDF, image, Word or Excel, up to 4 MB each.</p>
      {canManage && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}
          className={`mt-4 flex flex-col items-center gap-2 border border-dashed px-4 py-6 text-center transition-colors duration-150 ${over ? 'border-white bg-card2' : 'border-line'}`}>
          <p className="text-[14px] text-body">Drop files here</p>
          <button type="button" className={BTN} onClick={() => input.current?.click()}>Choose files</button>
          <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Choose files to upload" tabIndex={-1}
            onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
        </div>
      )}
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {!docs.length && !sending.length && <li className="py-4 text-[14px] text-muted">No files yet.</li>}
        {docs.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className="flex h-9 w-12 shrink-0 items-center justify-center border border-line text-[11px] font-semibold tracking-wide text-muted">{docKind(d.mime)}</span>
            {editing?.id === d.id ? (
              <form onSubmit={rename} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <input className={`${FIELD} h-9 min-w-[10rem] flex-1`} value={editing.title} maxLength={120} autoFocus aria-label="File title"
                  onChange={(e) => setEditing({ id: d.id, title: e.target.value })} />
                <button className={BTN} disabled={!editing.title.trim()}>Save</button>
                <button type="button" className={ACTION} onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  <a href={`${API}/show-documents/${d.id}`} target="_blank" rel="noreferrer" className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere] hover:underline">{d.title}</a>
                  <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">{d.filename} · {fileSize(d.size_bytes)}</span>
                </span>
                {canManage && (
                  <>
                    <button type="button" className={ACTION} onClick={() => setEditing({ id: d.id, title: d.title })}>Rename</button>
                    <button type="button" className={`${ACTION} hover:text-blood`} onClick={() => remove(d)}>Remove</button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
        {sending.map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-3">
            <span className="flex h-9 w-12 shrink-0 items-center justify-center border border-line text-[11px] text-faint">…</span>
            <span className="min-w-0 flex-1 text-[14px] [overflow-wrap:anywhere]">
              <span className="block text-body">{r.name}</span>
              {r.err ? <span role="alert" className="block text-[13px] text-blood">{r.err}</span> : <span className="block text-[12px] text-muted">Uploading…</span>}
            </span>
            {r.err && <button type="button" className={ACTION} onClick={() => setSending((s) => s.filter((x) => x.key !== r.key))}>Dismiss</button>}
          </li>
        ))}
      </ul>
      {confirmDialog}
      <div className="mt-3"><Note {...msg} /></div>
    </div>
  );
}
