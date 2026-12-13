'use client';
// Account page: the sponsor brands this member runs (migration 169). The
// name, website, about line and logo set here show the same on every show
// that lists the brand and on EQMarket. Invites from organisers to take a
// brand over wait here for the member whose verified email they were sent to.
// Hidden when the member has neither.
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { BTN, BTN_PRIMARY, CARD, H2 } from '../lib/tokens';
import { FIELD } from './AdminForm';
import { fmtDay } from '../lib/dates';
import { logoSrc } from '../lib/sponsors.mjs';

const PANEL = 'mt-3 rounded-lg border border-line bg-black/20 px-4 py-3';
const LABEL = 'mb-1 block text-[13px] font-semibold text-white';

function Invite({ inv, verified, api, onChange }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function act(what) {
    if (busy) return;
    setBusy(what); setErr('');
    try { await api(`/me/brand-invites/${inv.id}/${what}`, { method: 'POST' }); await onChange(); }
    catch (e) { setErr(e.message); setBusy(''); }
  }
  return (
    <div className={`${PANEL} border-gold/40`} role="status">
      <p className="text-[13px] text-body">
        <span className="font-semibold text-white">{inv.invited_by || 'An organiser'} invites you to run {inv.brand}&apos;s profile</span>
        {inv.show ? <> (sponsor of {inv.show})</> : null}. Open until {fmtDay(inv.expires_at)}.
      </p>
      {!verified && <p className="mt-1 text-[13px] text-ember">Confirm your email address first: use the link we emailed you when you signed up.</p>}
      {err && <p role="alert" className="mt-1 text-[13px] text-blood">{err}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY} disabled={!!busy || !verified} onClick={() => act('accept')}>{busy === 'accept' ? 'Accepting…' : 'Accept'}</button>
        <button type="button" className={`${BTN} cursor-pointer disabled:opacity-50`} disabled={!!busy} onClick={() => act('decline')}>{busy === 'decline' ? 'Declining…' : 'Decline'}</button>
      </div>
    </div>
  );
}

function BrandForm({ b, onSaved }) {
  const [form, setForm] = useState({ name: b.name, link_url: b.website || '', about: b.about || '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({});
  const preview = file ? URL.createObjectURL(file) : logoSrc(b.logo_url);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    setBusy(true); setNote({});
    const fd = new FormData();
    fd.set('name', form.name); fd.set('link_url', form.link_url); fd.set('about', form.about);
    if (file) fd.set('logo', file);
    try {
      const r = await fetch(`${API}/me/brands/${b.id}`, { method: 'PATCH', credentials: 'include', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That did not work, try again');
      setFile(null); setNote({ ok: 'Saved. Every show listing your brand shows the change.' });
      await onSaved();
    } catch (x) { setNote({ err: x.message }); }
    setBusy(false);
  }
  return (
    <form onSubmit={save} className={`${PANEL} grid gap-4 sm:grid-cols-[9rem_1fr]`}>
      <div>
        <span className="flex h-20 w-36 items-center justify-center bg-white p-2">
          {preview ? <img src={preview} alt={`${b.name} logo`} className="h-full w-full object-contain" /> : <span className="text-[11px] text-black/50">No logo</span>}
        </span>
        <label className="mt-2 block text-[13px] text-muted">
          <span className="sr-only">New logo for {b.name}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="w-full text-[12px] file:mr-2 file:cursor-pointer file:border file:border-line file:bg-transparent file:px-2 file:py-1 file:text-white" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </label>
      </div>
      <div className="grid min-w-0 gap-3">
        <label className="block"><span className={LABEL}>Brand name</span><input className={FIELD} value={form.name} maxLength={120} required onChange={set('name')} /></label>
        <label className="block"><span className={LABEL}>Website</span><input className={FIELD} value={form.link_url} maxLength={300} inputMode="url" placeholder="example.co.nz" onChange={set('link_url')} /></label>
        <label className="block"><span className={LABEL}>About the business</span><textarea className={`${FIELD} h-auto py-2`} rows={2} value={form.about} maxLength={300} onChange={set('about')} placeholder="One or two lines riders see on EQMarket" /></label>
        <p className="text-[12px] text-faint">On {b.logos} organiser {b.logos === 1 ? 'list' : 'lists'} · {b.shows} {b.shows === 1 ? 'show' : 'shows'}{b.official ? ' · EQMedia sponsor' : ''}</p>
        {note.err && <p role="alert" className="text-[13px] text-blood">{note.err}</p>}
        {note.ok && <p role="status" className="text-[13px] text-moss">{note.ok}</p>}
        <div><button type="submit" className={BTN_PRIMARY} disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : 'Save brand'}</button></div>
      </div>
    </form>
  );
}

export default function MyBrands({ api }) {
  const [data, setData] = useState(null);
  const load = async () => setData(await api('/me/brands').catch(() => null));
  useEffect(() => { load(); }, []);
  if (!data || (!data.brands.length && !data.invites.length)) return null;
  return (
    <section className={`${CARD} mb-8`}>
      <h2 className={H2}>Your brand</h2>
      <p className="mt-1 text-[14px] text-muted">The brand you sponsor shows with. Change it here once and every show that lists it follows.</p>
      {data.invites.map((inv) => <Invite key={inv.id} inv={inv} verified={data.email_verified} api={api} onChange={load} />)}
      {data.brands.map((b) => <BrandForm key={b.id} b={b} onSaved={load} />)}
    </section>
  );
}
