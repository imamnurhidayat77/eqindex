'use client';
// Sponsors tab: this show's sponsors by level, and the organiser's logo
// library (kept across shows, like Equipe's sponsor logos). Level changes and
// adding or taking a sponsor off the show save at once.
import { useEffect, useState } from 'react';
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
const CHIP = 'inline-flex whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-semibold';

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
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{s.name}</span>
                  {s.brand?.claimed && <span className={`${CHIP} border-gold/60 text-gold`}>Brand profile</span>}
                </span>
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

const SEARCH_DELAY_MS = 200;

// Brands already on EQIndex (EQMedia sponsors and brands other organisers
// added), searched as the organiser types. Picking one brings its logo.
function BrandPicker({ base, onPick, onNew }) {
  const call = useAdminApi();
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return undefined; }
    let live = true;
    const t = setTimeout(async () => {
      try { const r = await call(`${base}/brands?q=${encodeURIComponent(q.trim())}`); if (live) setFound(r); }
      catch { if (live) setFound([]); }
    }, SEARCH_DELAY_MS);
    return () => { live = false; clearTimeout(t); };
  }, [q, base]);

  return (
    <div className="grid gap-3">
      <FormField label="Find the brand" hint="Brands already on EQIndex come with their logo, website and about line.">
        <input className={FIELD} value={q} maxLength={60} autoFocus onChange={(e) => setQ(e.target.value)} placeholder="Start typing the business name" aria-label="Find the brand" />
      </FormField>
      {found && (
        <ul className="grid gap-2" aria-live="polite">
          {!found.length && <li className="text-[13px] text-muted">No brand called that yet.</li>}
          {found.map((b) => (
            <li key={b.id}>
              <button type="button" disabled={b.in_library} onClick={() => onPick(b)}
                className="flex w-full items-center gap-3 border border-line p-2 text-left transition-colors duration-150 hover:border-white/40 disabled:cursor-default disabled:opacity-60 disabled:hover:border-line">
                <LogoTile s={b} size="h-10 w-20" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-white [overflow-wrap:anywhere]">{b.name}</span>
                  <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">{b.in_library ? 'Already in your logos' : b.website ? b.website.replace(/^https?:\/\//, '') : 'No website'}</span>
                </span>
                {b.claimed && <span className={`${CHIP} border-gold/60 text-gold`}>Runs its own profile</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[13px] text-muted">Not on EQIndex yet? <button type="button" className={ACTION} onClick={() => onNew(q.trim())}>Add a new brand</button></p>
    </div>
  );
}

// Ask someone at the brand to run its profile (name, logo, about) themselves.
function BrandInvite({ base, sponsor }) {
  const call = useAdminApi();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(sponsor.brand.invite_sent_to ? { ok: `Invite sent to ${sponsor.brand.invite_sent_to}. A new one replaces it.` } : {});
  async function send(e) {
    e.preventDefault();
    setBusy(true); setNote({});
    try {
      await call(`${base}/sponsors/${sponsor.id}/invite`, { method: 'POST', body: JSON.stringify({ email }) });
      setNote({ ok: `Invite sent to ${email.trim()}.` }); setEmail('');
    } catch (x) { setNote({ err: x.message }); }
    setBusy(false);
  }
  return (
    <form onSubmit={send} className="grid gap-2 border-t border-line pt-4">
      <p className="text-[13px] font-semibold text-white">Let {sponsor.name} run its own profile</p>
      <p className="text-[13px] text-muted">We email them a link. Once they accept, their name, logo and about line show the same on every show, and you no longer keep them up to date.</p>
      <div className="flex flex-wrap gap-2">
        <input className={`${FIELD} min-w-0 flex-1 basis-56`} type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} placeholder="name@brand.co.nz" aria-label={`Email of someone at ${sponsor.name}`} />
        <button type="submit" className={BTN} disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send invite'}</button>
      </div>
      <Note {...note} />
    </form>
  );
}

// New sponsor (added to this show too) or edit one: name, website, logo.
function SponsorDialog({ base, sponsor, onClose, onSaved }) {
  const call = useAdminApi();
  const [step, setStep] = useState(sponsor ? 'form' : 'pick'); // pick | form
  const [brand, setBrand] = useState(null); // picked brand, new sponsor only
  const locked = sponsor?.brand?.locked || (brand ? 'Name, website, about line and logo come from the brand.' : '');
  const [form, setForm] = useState({ name: sponsor?.name || '', link_url: sponsor?.link_url || '', deal_text: sponsor?.deal_text || '', contact: sponsor?.contact || '', about: sponsor?.about || '', season_deal: sponsor?.season_deal || '', tier: 'supporter' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const preview = file ? URL.createObjectURL(file) : logoSrc(brand ? brand.logo_url : sponsor?.logo_url);

  async function save(e) {
    e?.preventDefault();
    setBusy(true); setErr('');
    const fd = new FormData();
    if (!locked) { fd.set('name', form.name); fd.set('link_url', form.link_url); fd.set('about', form.about); }
    fd.set('deal_text', form.deal_text); fd.set('contact', form.contact); fd.set('season_deal', form.season_deal);
    if (brand) fd.set('brand_id', brand.id);
    if (!sponsor) fd.set('tier', form.tier);
    if (file && !locked) fd.set('logo', file);
    try {
      await call(sponsor ? `${base}/sponsors/${sponsor.id}` : `${base}/sponsors`, { method: sponsor ? 'PATCH' : 'POST', body: fd, headers: {} });
      await onSaved(sponsor ? `${form.name} saved.` : `${form.name} added to this show.`);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <Modal title={sponsor ? `Edit ${sponsor.name}` : 'Add sponsor'} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        {step === 'form' && <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : sponsor ? 'Save' : 'Add sponsor'}</button>}
      </>}>
      {step === 'pick' ? (
        <BrandPicker base={base} onPick={(b) => { setBrand(b); setForm((f) => ({ ...f, name: b.name, link_url: b.website || '', about: b.about || '' })); setStep('form'); }}
          onNew={(name) => { setForm((f) => ({ ...f, name })); setStep('form'); }} />
      ) : (
      <form onSubmit={save} className="grid gap-4">
        {locked ? (
          <div className="flex flex-col items-start gap-3 border border-line p-3 sm:flex-row sm:items-center sm:gap-4">
            <span className="flex h-14 w-32 shrink-0 items-center justify-center bg-white p-2 sm:h-16 sm:w-36">
              {preview ? <img src={preview} alt="" className="h-full w-full object-contain" /> : <span className="text-[11px] text-black/50">No logo</span>}
            </span>
            <span className="min-w-0 flex-1 self-stretch">
              <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{form.name}</span>
              <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">{form.link_url ? form.link_url.replace(/^https?:\/\//, '') : 'No website'}</span>
              {form.about && <span className="mt-0.5 block text-[12px] text-muted [overflow-wrap:anywhere]">{form.about}</span>}
              <span className="mt-1 block text-[12px] text-muted">{locked}</span>
              {brand && <button type="button" className={`${ACTION} mt-1`} onClick={() => { setBrand(null); setStep('pick'); }}>Pick another brand</button>}
            </span>
          </div>
        ) : (<>
        <FormField label="Sponsor name" required>
          <input className={FIELD} value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Business name" />
        </FormField>
        <FormField label="Website" optional>
          <input className={FIELD} value={form.link_url} maxLength={300} onChange={(e) => setForm({ ...form, link_url: e.target.value })} placeholder="example.co.nz" inputMode="url" />
        </FormField>
        <FormField label="About the business" optional hint="One or two lines the sponsor promotes itself with on EQMarket.">
          <textarea className={`${FIELD} h-auto py-2`} rows={2} value={form.about} maxLength={300} onChange={(e) => setForm({ ...form, about: e.target.value })} placeholder="Family-owned feed mill in Waikato since 1972" />
        </FormField>
        </>)}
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
        {!locked && <FormField label="Logo" optional hint="PNG with a clear background works best. JPEG or WebP also fine, up to 500 KB.">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-36 shrink-0 items-center justify-center bg-white p-2">
              {preview ? <img src={preview} alt="" className="h-full w-full object-contain" /> : <span className="text-[11px] text-black/50">No logo</span>}
            </span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className={FILE} onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
        </FormField>}
        <Note err={err} />
      </form>
      )}
      {sponsor?.brand && !sponsor.brand.claimed && <div className="mt-5"><BrandInvite base={base} sponsor={sponsor} /></div>}
    </Modal>
  );
}
