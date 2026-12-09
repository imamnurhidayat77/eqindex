'use client';
// Sponsors tab: this show's sponsors by level, and the organiser's logo
// library (kept across shows, like Equipe's sponsor logos). Level changes and
// adding or taking a sponsor off the show save at once.
import { useState } from 'react';
import { FIELD, FILE, FormField } from '../AdminForm';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import Modal, { BTN_OUTLINE, ConfirmDialog } from '../Modal';
import { useConfirm } from '../useConfirm';
import { TIERS, logoSrc, orderSponsors } from '../../lib/sponsors.mjs';
import { Note } from './bits';

const TIER_OPTIONS = TIERS.map(([value, label]) => ({ value, label }));
const ACTION = 'text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer';

function LogoTile({ s, size = 'h-12 w-28' }) {
  const src = logoSrc(s.logo_url);
  return (
    <span className={`flex ${size} shrink-0 items-center justify-center bg-white p-1.5`}>
      {src ? <img src={src} alt="" className="h-full w-full object-contain" /> : <span className="text-[11px] text-black/50">No logo</span>}
    </span>
  );
}

export default function ShowSponsors({ showId, data, reload, canManage }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [editing, setEditing] = useState(null); // {} = new, sponsor = edit
  const [removing, setRemoving] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const [msg, setMsg] = useState({});
  const [listNow, setListNow] = useState(null);
  const base = `${live.api}/shows/${showId}`;
  if (!data) return <div className={CARD}><p className="text-[13px] text-muted">Loading sponsors…</p></div>;

  const byId = new Map(data.library.map((s) => [s.id, s]));
  const list = listNow ?? data.show;
  const onShow = new Set(list.map((x) => x.sponsor_id));
  const spare = data.library.filter((s) => !onShow.has(s.id));

  // Flips at once, saves behind; back to the saved list if it fails.
  async function saveList(next) {
    const ordered = orderSponsors(next);
    setListNow(ordered); setMsg({});
    try {
      await call(`${base}/sponsor-list`, { method: 'PUT', body: JSON.stringify({ list: ordered.map(({ sponsor_id, tier }) => ({ sponsor_id, tier })) }) });
      await reload();
    } catch (e) { setMsg({ err: e.message }); }
    setListNow(null);
  }
  async function remove() {
    const s = removing; setRemoving(null); setMsg({ ok: `Removing ${s.name}…` });
    try { await call(`${base}/sponsors/${s.id}`, { method: 'DELETE' }); await reload(); setMsg({ ok: `${s.name} removed from your logos.` }); }
    catch (e) { setMsg({ err: e.message }); }
  }

  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold text-white">Sponsors</h3>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">Shown on the entry page, the live page and the results. Class sponsors are picked per class in the programme. Your logos stay saved for your next show.</p>
        </div>
        {canManage && <button type="button" className={BTN} onClick={() => setEditing({})}>Add sponsor</button>}
      </div>
      <ul className="mt-5 divide-y divide-line border-y border-line">
        {!list.length && <li className="py-4 text-[14px] text-muted">No sponsors on this show yet.</li>}
        {list.map((x) => {
          const s = byId.get(x.sponsor_id);
          if (!s) return null;
          return (
            <li key={x.sponsor_id} className="flex flex-wrap items-center gap-4 py-3">
              <LogoTile s={s} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{s.name}</span>
                <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">{s.link_url ? s.link_url.replace(/^https?:\/\//, '') : 'No website'}</span>
                {s.deal_text && <span className="mt-0.5 block text-[12px] text-moss [overflow-wrap:anywhere]">Deal: {s.deal_text}</span>}
              </span>
              {canManage ? (
                <>
                  <span className="w-44"><Dropdown block variant="input" value={x.tier} options={TIER_OPTIONS} ariaLabel={`Level for ${s.name}`}
                    onSelect={(o) => saveList(list.map((y) => (y.sponsor_id === x.sponsor_id ? { ...y, tier: o.value } : y)))} /></span>
                  <button type="button" className={ACTION} onClick={() => setEditing(s)}>Edit</button>
                  <button type="button" className={ACTION} onClick={async () => { if (await confirm({ title: `Take ${s.name} off this show?`, body: 'Their logo stays in your library and you can add it back.', confirmLabel: 'Take off show' })) saveList(list.filter((y) => y.sponsor_id !== x.sponsor_id)); }}>Take off show</button>
                </>
              ) : <span className="text-[13px] text-muted">{TIERS.find(([k]) => k === x.tier)?.[1]}</span>}
            </li>
          );
        })}
      </ul>
      {canManage && spare.length > 0 && (
        <>
          <p className="eyebrow mt-6">Your other logos</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {spare.map((s) => (
              <li key={s.id} className="flex items-center gap-3 border border-line p-3">
                <LogoTile s={s} size="h-10 w-20" />
                <span className="min-w-0 flex-1 text-[14px] text-body [overflow-wrap:anywhere]">{s.name}</span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <button type="button" className={ACTION} onClick={() => saveList([...list, { sponsor_id: s.id, tier: 'supporter' }])}>Add to show</button>
                  <span className="flex gap-2">
                    <button type="button" className={ACTION} onClick={() => setEditing(s)}>Edit</button>
                    <button type="button" className={`${ACTION} hover:text-blood`} onClick={() => setRemoving(s)}>Delete</button>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {confirmDialog}
      <div className="mt-3"><Note {...msg} /></div>
      {editing && <SponsorDialog base={base} sponsor={editing.id ? editing : null} onClose={() => setEditing(null)}
        onSaved={async (text) => { setEditing(null); await reload(); setMsg({ ok: text }); }} />}
      {removing && (
        <ConfirmDialog title={`Delete ${removing.name}?`} body="It leaves your logo library. Past shows keep it on their results."
          confirmLabel="Delete logo" onCancel={() => setRemoving(null)} onConfirm={remove} />
      )}
    </div>
  );
}

// New sponsor (added to this show too) or edit one: name, website, logo.
function SponsorDialog({ base, sponsor, onClose, onSaved }) {
  const call = useAdminApi();
  const [form, setForm] = useState({ name: sponsor?.name || '', link_url: sponsor?.link_url || '', deal_text: sponsor?.deal_text || '', contact: sponsor?.contact || '', about: sponsor?.about || '', season_deal: sponsor?.season_deal || '', tier: 'supporter' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const preview = file ? URL.createObjectURL(file) : logoSrc(sponsor?.logo_url);

  async function save(e) {
    e?.preventDefault();
    setBusy(true); setErr('');
    const fd = new FormData();
    fd.set('name', form.name); fd.set('link_url', form.link_url);
    fd.set('deal_text', form.deal_text); fd.set('contact', form.contact);
    fd.set('about', form.about); fd.set('season_deal', form.season_deal);
    if (!sponsor) fd.set('tier', form.tier);
    if (file) fd.set('logo', file);
    try {
      await call(sponsor ? `${base}/sponsors/${sponsor.id}` : `${base}/sponsors`, { method: sponsor ? 'PATCH' : 'POST', body: fd, headers: {} });
      await onSaved(sponsor ? `${form.name} saved.` : `${form.name} added to this show.`);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <Modal title={sponsor ? `Edit ${sponsor.name}` : 'Add sponsor'} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : sponsor ? 'Save' : 'Add sponsor'}</button>
      </>}>
      <form onSubmit={save} className="grid gap-4">
        <FormField label="Sponsor name" required>
          <input className={FIELD} value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Business name" />
        </FormField>
        <FormField label="Website" optional>
          <input className={FIELD} value={form.link_url} maxLength={300} onChange={(e) => setForm({ ...form, link_url: e.target.value })} placeholder="example.co.nz" inputMode="url" />
        </FormField>
        <FormField label="About the business" optional hint="One or two lines the sponsor promotes itself with on EQMarket.">
          <textarea className={`${FIELD} h-auto py-2`} rows={2} value={form.about} maxLength={300} onChange={(e) => setForm({ ...form, about: e.target.value })} placeholder="Family-owned feed mill in Waikato since 1972" />
        </FormField>
        <FormField label="Season deal" optional hint="An offer that runs all season. Shown on EQMarket even between shows.">
          <input className={FIELD} value={form.season_deal} maxLength={300} onChange={(e) => setForm({ ...form, season_deal: e.target.value })} placeholder="15% off all season for EQEvents riders" />
        </FormField>
        <FormField label="Show deal" optional hint="An offer for riders and visitors at the shows it sponsors. Shown on the show's sponsor page and EQMarket.">
          <input className={FIELD} value={form.deal_text} maxLength={300} onChange={(e) => setForm({ ...form, deal_text: e.target.value })} placeholder="10% off feed for riders at this show" />
        </FormField>
        <FormField label="Contact" optional hint="Public. Who riders talk to about the deal.">
          <input className={FIELD} value={form.contact} maxLength={160} onChange={(e) => setForm({ ...form, contact: e.target.value })} placeholder="Sam, 021 555 0123, sam@example.co.nz" />
        </FormField>
        {!sponsor && (
          <FormField label="Level">
            <Dropdown block variant="input" value={form.tier} options={TIER_OPTIONS} ariaLabel="Level" onSelect={(o) => setForm({ ...form, tier: o.value })} />
          </FormField>
        )}
        <FormField label="Logo" optional hint="PNG with a clear background works best. JPEG or WebP also fine, up to 500 KB.">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-36 shrink-0 items-center justify-center bg-white p-2">
              {preview ? <img src={preview} alt="" className="h-full w-full object-contain" /> : <span className="text-[11px] text-black/50">No logo</span>}
            </span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className={FILE} onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
        </FormField>
        <Note err={err} />
      </form>
    </Modal>
  );
}
