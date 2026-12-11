'use client';
// Rider side of the Sponsor Exchange: open a claimed EQIndex rider profile to
// sponsors (API PUT /api/sponsor-exchange/profiles/:riderId). Only riders the
// member has an approved claim on are listed. The first time on, our team
// checks the pitch; later changes go live at once.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../components/auth';
import Switch from '../../../components/Switch';
import { BTN_PRIMARY, H1, INP, LINK, SUB } from '../../../lib/tokens';
import { eqxCall } from '../../../lib/eqx-api';
import { hrefFor } from '../../../lib/products';
import { LEVELS, NETWORKS, OFFERS, PITCH_MAX, SEEKING } from '../../../lib/sponsor-exchange.mjs';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';
const FIELD = 'flex min-w-0 flex-col gap-1 text-[12px] text-muted';
const STATE = {
  pending: ['Waiting for our check', 'border-line text-muted'],
  live: ['Live on EQMarket', 'border-moss/40 text-moss'],
  paused: ['Switched off', 'border-line text-faint'],
  rejected: ['Needs a change', 'border-blood/40 text-blood'],
};

const draftOf = (p) => ({
  pitch: p?.pitch || '', region: p?.region || '', target_level: p?.target_level || '', offers: p?.offers || [], seeking: p?.seeking || 'mix',
  socials: NETWORKS.map(([n]) => { const s = p?.socials?.find((x) => x.network === n); return { network: n, url: s?.url || '', followers: s?.followers ?? '' }; }),
  is_junior: !!p?.is_junior, guardian_email: p?.guardian_email || '',
});
const bodyOf = (f, open) => ({ ...f, open, target_level: f.target_level || null, socials: f.socials.filter((s) => s.url.trim()) });

function RiderProfile({ r, onSaved }) {
  const p = r.profile;
  const [f, setF] = useState(() => draftOf(p));
  const [open, setOpen] = useState(p ? p.status !== 'paused' : true);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggleOffer = (k) => setF((x) => ({ ...x, offers: x.offers.includes(k) ? x.offers.filter((o) => o !== k) : [...x.offers, k] }));
  const setSocial = (i, k, v) => setF((x) => ({ ...x, socials: x.socials.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));

  async function put(body) {
    const res = await eqxCall(`/api/sponsor-exchange/profiles/${r.id}`, { method: 'PUT', body });
    onSaved(r.id, res.status);
    return res.status;
  }
  // Existing profile: the switch saves at once (optimistic, undone on error).
  async function flip() {
    const next = !open;
    if (!p) { setOpen(next); return; }
    setOpen(next); setErr(''); setOk(''); setBusy('switch');
    try {
      const status = await put(bodyOf(draftOf(p), next));
      setOk(status === 'pending' ? 'Sent to our team for a first check.' : next ? 'Your profile is live again.' : 'Switched off. Brands no longer see you.');
    } catch (e) { setOpen(!next); setErr(e.message); }
    setBusy('');
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    if (!f.pitch.trim()) { setErr('Write a short pitch'); return; }
    if (f.is_junior && !f.guardian_email.trim()) { setErr('Add a parent or guardian email'); return; }
    setBusy('save'); setErr(''); setOk('');
    try {
      const status = await put(bodyOf(f, open));
      setOk(status === 'pending' ? 'Saved. Our team checks new profiles, usually within a day.' : status === 'live' ? 'Saved. Your changes are live.' : 'Saved. Switch it on when you are ready.');
    } catch (e2) { setErr(e2.message); }
    setBusy('');
  }
  const [label, tone] = p ? STATE[p.status] : ['Not set up yet', 'border-line text-faint'];
  const left = PITCH_MAX - f.pitch.length;
  return (
    <section className={`${PANEL} mb-6`}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold text-white [overflow-wrap:anywhere]">{r.name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
            {p && <Link href={`/market/riders/${p.id}`} className={LINK}>See my profile</Link>}
          </p>
        </div>
        <label className="flex items-center gap-3 text-[14px] text-body">
          Open to sponsors
          <Switch on={open} onFlip={flip} label={`Open ${r.name} to sponsors`} disabled={busy === 'switch'} />
        </label>
      </header>
      {p?.status === 'rejected' && p.reject_reason && <p role="alert" className="mb-4 rounded-lg border border-blood/40 bg-redbg px-4 py-3 text-sm text-blood">Our team asked for a change: {p.reject_reason}</p>}
      <form onSubmit={save} noValidate className="flex flex-col gap-5">
        <label className={FIELD}>Your pitch
          <textarea className={INP} rows={5} maxLength={PITCH_MAX} value={f.pitch} onChange={set('pitch')}
            placeholder="Who you are, your horses and goals this season, and why a brand should back you." />
          <span className={`self-end tabular-nums ${left < 40 ? 'text-gold' : 'text-faint'}`}>{left} left</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={FIELD}>Region
            <input className={INP} maxLength={60} value={f.region} onChange={set('region')} placeholder="e.g. Waikato" autoComplete="address-level1" />
          </label>
          <label className={FIELD}>Level you ride
            <select className={INP} value={f.target_level} onChange={set('target_level')}>
              <option value="">Choose</option>
              {LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
        <fieldset>
          <legend className="mb-2 text-[12px] text-muted">What you offer a sponsor</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {OFFERS.map(([k, l]) => (
              <label key={k} className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-md border border-line bg-ink px-3 text-[14px] text-body">
                <input type="checkbox" className="h-4 w-4 accent-gold" checked={f.offers.includes(k)} onChange={() => toggleOffer(k)} />{l}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-[12px] text-muted">What you are looking for</legend>
          <div className="flex flex-wrap gap-2">
            {SEEKING.map(([k, l]) => (
              <label key={k} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-md border border-line bg-ink px-3 text-[14px] text-body">
                <input type="radio" name={`seeking-${r.id}`} className="h-4 w-4" checked={f.seeking === k} onChange={() => setF((x) => ({ ...x, seeking: k }))} />{l}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-[12px] text-muted">Social media (follower counts show as self-reported)</legend>
          <div className="flex flex-col gap-2">
            {f.socials.map((s, i) => (
              <div key={s.network} className="grid grid-cols-[minmax(0,1fr)_110px] gap-2 sm:grid-cols-[100px_minmax(0,1fr)_130px] sm:items-center">
                <span className="col-span-2 text-[13px] text-body sm:col-span-1">{NETWORKS[i][1]}</span>
                <input className={INP} type="url" inputMode="url" value={s.url} onChange={(e) => setSocial(i, 'url', e.target.value)} placeholder={`https://${s.network}.com/you`} aria-label={`${NETWORKS[i][1]} link`} />
                <input className={INP} type="number" inputMode="numeric" min="0" value={s.followers} onChange={(e) => setSocial(i, 'followers', e.target.value)} placeholder="Followers" aria-label={`${NETWORKS[i][1]} followers`} />
              </div>
            ))}
          </div>
        </fieldset>
        <fieldset className="rounded-lg border border-line p-4">
          <label className="flex cursor-pointer items-center gap-2.5 text-[14px] text-body">
            <input type="checkbox" className="h-4 w-4" checked={f.is_junior} onChange={(e) => setF((x) => ({ ...x, is_junior: e.target.checked }))} />
            This rider is under 18
          </label>
          {f.is_junior && (
            <label className={`${FIELD} mt-3`}>Parent or guardian email (brand messages go here, the rider is copied)
              <input className={INP} type="email" inputMode="email" autoComplete="email" value={f.guardian_email} onChange={set('guardian_email')} />
            </label>
          )}
          <p className="mt-2 text-[12px] text-faint">Brands never see an email address or date of birth.</p>
        </fieldset>
        {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
        {ok && <p role="status" className="text-[13px] text-moss">{ok}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={BTN_PRIMARY} disabled={!!busy}>{busy === 'save' ? 'Saving…' : p ? 'Save changes' : open ? 'Send for review' : 'Save'}</button>
        </div>
      </form>
    </section>
  );
}

export default function SponsorProfilePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent('/market/sponsor-profile')}`);
  }, [loading, user]);
  useEffect(() => {
    if (!user) return;
    eqxCall('/api/sponsor-exchange/me').then(setMe).catch((e) => setErr(e.message));
  }, [user?.id]);
  const saved = (riderId, status) => setMe((m) => ({ ...m, riders: m.riders.map((r) => (r.id === riderId ? { ...r, profile: { ...(r.profile || {}), status } } : r)) }));
  // A first save creates the profile: reload so the page has its id.
  const onSaved = (riderId, status) => {
    const had = me.riders.find((r) => r.id === riderId)?.profile;
    if (had) saved(riderId, status); else eqxCall('/api/sponsor-exchange/me').then(setMe).catch(() => saved(riderId, status));
  };

  return (
    <div className="mx-auto max-w-[860px]">
      <h1 className={H1}>My sponsor profile</h1>
      <p className={SUB}>Open your EQIndex rider profile to sponsors. Brands see your pitch and a results card built from your show results, and message you by email through EQ. Deals are agreed between you and the brand.</p>
      {err && <p role="alert" className="mb-4 text-sm text-blood">{err}</p>}
      {!me ? <div className={`${PANEL} h-96 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : !me.riders.length ? (
          <section className={`${PANEL} text-center`}>
            <p className="text-[15px] font-semibold text-white">Claim your rider profile first</p>
            <p className="mx-auto mt-1 max-w-lg text-sm text-muted">Only the rider (or a parent of a junior rider) can open a profile to sponsors. Find your profile on EQIndex and press Claim. Our team approves claims, usually within a day.</p>
            <a href={hrefFor('/riders')} className={`${BTN_PRIMARY} mt-4 inline-flex no-underline`}>Find my rider profile</a>
          </section>
        ) : me.riders.map((r) => <RiderProfile key={r.id} r={r} onSaved={onSaved} />)}
    </div>
  );
}
