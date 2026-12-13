'use client';
// Sponsor brands (migration 169): one brand record for EQMedia sponsors and
// the organisers' show sponsors. Admins link an organiser's sponsor logo to
// its brand (or make a brand from it) and fold duplicate brands into one.
// A merged brand's logos, briefs and account move to the brand it joins.
import { useEffect, useState } from 'react';
import { CARD, H1, H2, SUB } from '../../../lib/admin-tokens';
import { FIELD } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { useConfirm } from '../../../components/useConfirm';
import Dropdown from '../../../components/Dropdown';
import { logoSrc } from '../../../lib/sponsors.mjs';

const SEARCH_DELAY_MS = 250;
const CHIP = 'inline-flex whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-semibold';
const ACTION = 'text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer disabled:cursor-default disabled:opacity-60';
const ROW = 'flex flex-wrap items-center gap-x-4 gap-y-2 py-3';

function Logo({ url }) {
  const src = logoSrc(url);
  return (
    <span className="flex h-10 w-20 shrink-0 items-center justify-center bg-white p-1">
      {src ? <img src={src} alt="" className="h-full w-full object-contain" /> : <span className="text-[10px] text-black/50">No logo</span>}
    </span>
  );
}

export default function AdminBrands() {
  const call = useAdminApi();
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const [confirm, confirmDialog] = useConfirm();
  async function load(query = q) {
    try { setData(await call(`/admin/brands?q=${encodeURIComponent(query.trim())}`)); }
    catch (e) { setMsg({ err: /401|403/.test(e.message) ? 'Admin login required.' : e.message }); setData({ brands: [], unlinked: [] }); }
  }
  useEffect(() => { const t = setTimeout(() => load(q), SEARCH_DELAY_MS); return () => clearTimeout(t); }, [q]);

  async function act(key, path, body, ok) {
    setBusy(key); setMsg({});
    try { await call(path, { method: 'POST', body: JSON.stringify(body) }); setMsg({ ok }); await load(); }
    catch (e) { setMsg({ err: e.message }); }
    setBusy('');
  }
  const brands = data?.brands || [];
  const brandName = (id) => brands.find((b) => b.id === id)?.name;
  const brandOptions = (except) => brands.filter((b) => b.id !== except).map((b) => ({ value: b.id, label: b.name }));

  async function merge(from, intoId) {
    const into = brands.find((b) => b.id === intoId);
    if (!into || !(await confirm({ title: `Merge ${from.name} into ${into.name}?`, body: `${from.logos} organiser logos and any briefs move to ${into.name} and take its name. ${from.name} is switched off. An admin can link logos back one by one.`, confirmLabel: 'Merge brands' }))) return;
    await act(from.id, '/admin/brands/merge', { from: from.id, into: into.id }, `${from.name} merged into ${into.name}.`);
  }

  return (
    <>
      <h1 className={H1}>Sponsor brands</h1>
      <p className={SUB}>One record per brand, used by EQMedia and by every show that lists it. Link organisers&apos; sponsor logos to their brand and merge duplicates. A brand that runs its own profile changes its name and logo for every show at once.</p>
      <label className="mb-5 block max-w-md">
        <span className="sr-only">Search brands and logos</span>
        <input className={FIELD} value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" />
      </label>
      {msg.err && <p role="alert" className="mb-4 text-[14px] text-blood">{msg.err}</p>}
      {msg.ok && <p role="status" className="mb-4 text-[14px] text-moss">{msg.ok}</p>}

      <section className={CARD}>
        <h2 className={H2}>Logos not linked to a brand</h2>
        <p className="mb-2 text-[13px] text-muted">Sponsors organisers added before brands, or that matched no brand by name.</p>
        {!data ? <p className="text-[13px] text-muted">Loading…</p> : (
          <ul className="divide-y divide-line border-y border-line">
            {!data.unlinked.length && <li className="py-4 text-[14px] text-muted">Every logo is linked to a brand.</li>}
            {data.unlinked.map((s) => (
              <li key={s.id} className={ROW}>
                <Logo url={s.logo_url} />
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{s.name}</span>
                  <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">{s.owner || 'No organiser'}</span>
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {s.same_name_brand && (
                    <button type="button" className={ACTION} disabled={!!busy} onClick={() => act(s.id, '/admin/brands/link', { show_sponsor_id: s.id, brand_id: s.same_name_brand }, `${s.name} linked.`)}>
                      Link to {brandName(s.same_name_brand) || 'same-name brand'}
                    </button>
                  )}
                  <span className="w-52"><Dropdown block searchable variant="input" value="" placeholder="Link to a brand…" options={brandOptions()} ariaLabel={`Link ${s.name} to a brand`}
                    onSelect={(o) => o.value && act(s.id, '/admin/brands/link', { show_sponsor_id: s.id, brand_id: o.value }, `${s.name} linked to ${brandName(o.value)}.`)} /></span>
                  <button type="button" className={ACTION} disabled={!!busy} onClick={() => act(s.id, '/admin/brands/link', { show_sponsor_id: s.id }, `${s.name} is now a brand.`)}>
                    {busy === s.id ? 'Saving…' : 'Make it a brand'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={CARD}>
        <h2 className={H2}>Brands</h2>
        <p className="mb-2 text-[13px] text-muted">EQMedia sponsors and brands organisers added. Merge a duplicate into the brand that should stay.</p>
        {!data ? <p className="text-[13px] text-muted">Loading…</p> : (
          <ul className="divide-y divide-line border-y border-line">
            {!brands.length && <li className="py-4 text-[14px] text-muted">No brands match.</li>}
            {brands.map((b) => (
              <li key={b.id} className={ROW}>
                <Logo url={b.logo_url} />
                <span className="min-w-0 flex-1 basis-48">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{b.name}</span>
                    {b.official && <span className={`${CHIP} border-gold/60 text-gold`}>EQMedia sponsor</span>}
                    {b.claimed && <span className={`${CHIP} border-moss/60 text-moss`}>Runs its own profile</span>}
                  </span>
                  <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">
                    {b.logos} organiser {b.logos === 1 ? 'logo' : 'logos'} · {b.shows} {b.shows === 1 ? 'show' : 'shows'}
                    {b.account_email ? ` · ${b.account_email}` : b.invite_sent_to ? ` · invite sent to ${b.invite_sent_to}` : ''}
                  </span>
                </span>
                {!b.official && brands.length > 1 && (
                  <span className="w-52"><Dropdown block searchable variant="input" value="" placeholder="Merge into…" options={brandOptions(b.id)} ariaLabel={`Merge ${b.name} into another brand`}
                    onSelect={(o) => o.value && merge(b, o.value)} /></span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {confirmDialog}
    </>
  );
}
