'use client';
// Public entry form for one show: pick classes, rider, horse, email, then
// pay with Stripe Checkout. The API prices the entry (fees never come from
// here); on payment the rider joins each class's start list.
import Link from 'next/link';
import ShowNotices from '../../../components/ShowNotices';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../../lib/api';
import { BTN_PRIMARY, CARD, H1, H2 } from '../../../lib/tokens';
import { FIELD, FormField } from '../../../components/AdminForm';
import Combobox from '../../../components/Combobox';
import { fmtDay, fmtRange } from '../../../lib/dates';
import { dayArenas, heightLimit, money, nzDateTime, placesText } from '../../../lib/live.mjs';

const LOOKUP_DELAY_MS = 200;

// Name box that suggests riders or horses EQIndex already knows, so results
// land on one profile. A name that is not there is typed in as it is.
function NameField({ type, value, onChange, label }) {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) { setOptions([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/entries/lookup?type=${type}&q=${encodeURIComponent(q)}`, { cache: 'no-store' });
        if (r.ok) setOptions(((await r.json()).data || []).map((x) => ({ value: x.name, label: x.name, meta: x.meta || undefined })));
      } catch { /* keep the last list */ }
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [type, value]);
  return (
    <Combobox value={value} onChange={onChange} options={options} allowCreate createLabel={type === 'horse' ? 'New horse:' : 'New rider:'}
      ariaLabel={label} maxLength={120} inputClassName="!h-11 !text-[16px]" />
  );
}

export default function EnterShow() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [pickedExtras, setPickedExtras] = useState(() => new Set());
  const [form, setForm] = useState({ rider_name: '', horse_name: '', email: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/events/${id}`, { cache: 'no-store', credentials: 'include' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setLoadErr(e.message));
  }, [id]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const days = useMemo(() => dayArenas(data?.classes || []), [data]);
  const extras = data?.extras || [];
  // A casual start (or any extra with a height limit) rules out higher classes.
  const maxHeight = heightLimit(extras, pickedExtras);
  const tooHigh = (c) => maxHeight != null && c.height_cm > maxHeight;
  const chosenClasses = (data?.classes || []).filter((c) => picked.has(c.id));
  const chosenExtras = extras.filter((x) => x.required || pickedExtras.has(x.id));
  const total = chosenClasses.reduce((s, c) => s + c.entry_fee_cents, 0) + (picked.size ? chosenExtras.reduce((s, x) => s + x.price_cents, 0) : 0);

  const flip = (set) => (key) => set((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const toggle = flip(setPicked);
  function toggleExtra(x) {
    const next = new Set(pickedExtras);
    if (next.has(x.id)) next.delete(x.id); else next.add(x.id);
    setPickedExtras(next);
    // Drop classes the new height limit rules out, so the total stays honest.
    const limit = heightLimit(extras, next);
    if (limit != null) setPicked((p) => new Set([...p].filter((cid) => !(data.classes.find((c) => c.id === cid)?.height_cm > limit))));
  }

  async function submit(e) {
    e.preventDefault();
    if (!picked.size) { setErr('Pick at least one class'); return; }
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${API}/entries`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_id: id, class_ids: [...picked], extra_ids: [...pickedExtras], ...form }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Your entry could not be saved. Try again.');
      window.location.assign(j.data.url);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  if (loadErr) {
    return <main className="max-w-3xl mx-auto px-4 md:px-7 py-8"><section className={CARD}><p className="text-[14px] text-muted">{loadErr}. <Link className="underline" href="/enter">See all shows</Link></p></section></main>;
  }
  if (!data) return <main className="max-w-3xl mx-auto px-4 md:px-7 py-8"><p className="text-[13px] text-muted">Loading…</p></main>;
  const anyOpen = data.classes.some((c) => c.open);
  const { settings, window: entryWindow } = data;
  return (
    <main className="max-w-3xl mx-auto px-4 md:px-7 py-8">
      <Link href="/enter" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← All shows</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{data.event.name}</h1>
      <p className="mb-3 text-[14px] text-muted">{fmtRange(data.event.date_start, data.event.date_end)}{data.event.venue ? ` · ${data.event.venue}` : ''}</p>
      {data.preview && (
        <p role="status" className="mb-4 border border-ember/60 px-3 py-2 text-[13px] text-ember">Preview: this show is not published yet. Only you and your show team can see this page.</p>
      )}
      <ShowNotices notices={data.notices} />
      <p role="status" className={`mb-6 inline-block rounded-md border px-3 py-1.5 text-[13px] ${entryWindow === 'open' ? 'border-moss/40 text-moss' : 'border-line text-muted'}`}>
        {entryWindow === 'soon' && `Entries open ${nzDateTime(settings.opens_at)}`}
        {entryWindow === 'closed' && 'Entries are closed'}
        {entryWindow === 'open' && (settings?.closes_at ? `Entries open until ${nzDateTime(settings.closes_at)}` : 'Entries open')}
      </p>
      {(settings?.info || settings?.contact_email || data.event.description || data.event.contact_phone) && (
        <section className={CARD}>
          <h2 className={`${H2} mb-1`}>From the organiser</h2>
          {data.event.description && <p className="mb-2 whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{data.event.description}</p>}
          {settings?.info && <p className="whitespace-pre-line text-[14px] text-muted [overflow-wrap:anywhere]">{settings.info}</p>}
          {(settings?.contact_email || data.event.contact_phone) && (
            <p className="mt-2 text-[14px]">
              <span className="text-muted">Questions: </span>{data.event.contact_name ? `${data.event.contact_name}, ` : ''}
              {settings?.contact_email && <a className="underline decoration-line underline-offset-4 [overflow-wrap:anywhere]" href={`mailto:${settings.contact_email}`}>{settings.contact_email}</a>}
              {settings?.contact_email && data.event.contact_phone ? ' · ' : ''}
              {data.event.contact_phone && <a className="underline decoration-line underline-offset-4" href={`tel:${data.event.contact_phone.replace(/\s/g, '')}`}>{data.event.contact_phone}</a>}
            </p>
          )}
        </section>
      )}
      <form onSubmit={submit} noValidate>
        <section className={CARD}>
          <h2 className={`${H2} mb-1`}>1. Classes</h2>
          <p className="mb-3 text-[13px] text-muted">Fee per horse. Start times are a guide and move on the day. A class closes when its places are taken.</p>
          {!anyOpen && <p className="text-[14px] text-muted">Entries for this show are closed.</p>}
          {days.map((d) => (
            <fieldset key={d.date} className="mb-4 last:mb-0">
              <legend className="mb-1 text-[14px] font-semibold">{fmtDay(d.date)}</legend>
              {d.arenas.map((a) => (
                <div key={a.ring || '-'} className="mb-2 last:mb-0">
                  {a.ring && <h3 className="mt-2 text-[12px] font-semibold uppercase tracking-wide text-faint [overflow-wrap:anywhere]">{a.ring}</h3>}
                  <ul className="divide-y divide-rowline">
                    {a.rows.map((c) => {
                      const can = c.open && !tooHigh(c);
                      const why = !c.open ? (c.places_left === 0 ? 'full' : 'closed') : tooHigh(c) ? `not with a casual start (max ${maxHeight}cm)` : placesText(c.places_left);
                      return (
                        <li key={c.id}>
                          <label className={`flex min-h-12 items-center gap-3 py-2.5 ${can ? 'cursor-pointer' : 'opacity-50'}`}>
                            <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#FFD700]" disabled={!can} checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                            {c.class_no != null && <span className="w-7 shrink-0 text-right tabular-nums text-muted">{c.class_no}</span>}
                            <span className="min-w-0 flex-1">
                              <span className="block font-semibold [overflow-wrap:anywhere]">{c.name}</span>
                              <span className="block text-[13px] text-muted">
                                {c.starts_at ? `Starts ${c.starts_at}` : 'Time to come'} · {c.entered} entered{why ? ` · ${why}` : ''}
                              </span>
                            </span>
                            <span className="shrink-0 tabular-nums">{money(c.entry_fee_cents)}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </fieldset>
          ))}
        </section>
        {anyOpen && (
          <section className={CARD}>
            <h2 className={`${H2} mb-4`}>2. Rider and horse</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Rider name" required hint="Pick your name if it shows, so your results stay on one profile.">
                <NameField type="rider" label="Rider name" value={form.rider_name} onChange={(v) => setForm((f) => ({ ...f, rider_name: v }))} />
              </FormField>
              <FormField label="Horse name" required hint="Not in the list? Type the full registered name.">
                <NameField type="horse" label="Horse name" value={form.horse_name} onChange={(v) => setForm((f) => ({ ...f, horse_name: v }))} />
              </FormField>
              <FormField label="Email" required hint="For your payment receipt.">
                <input type="email" className={`${FIELD} h-11 text-[16px]`} value={form.email} onChange={set('email')} maxLength={200} autoComplete="email" inputMode="email" required />
              </FormField>
              <FormField label="Mobile" optional hint="For the organiser on the day.">
                <input type="tel" className={`${FIELD} h-11 text-[16px]`} value={form.phone} onChange={set('phone')} maxLength={40} autoComplete="tel" />
              </FormField>
            </div>
            <p className="mt-4 text-[12px] text-faint">One horse per entry. Entering a second horse? Send this form again for it.</p>
          </section>
        )}
        {anyOpen && extras.length > 0 && (
          <section className={CARD}>
            <h2 className={`${H2} mb-1`}>3. Extras</h2>
            <p className="mb-3 text-[13px] text-muted">For this horse. Required items are added for you.</p>
            <ul className="divide-y divide-rowline">
              {extras.map((x) => (
                <li key={x.id}>
                  <label className={`flex min-h-12 items-center gap-3 py-2.5 ${x.required ? '' : 'cursor-pointer'}`}>
                    <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#FFD700]" disabled={x.required}
                      checked={x.required || pickedExtras.has(x.id)} onChange={() => toggleExtra(x)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold [overflow-wrap:anywhere]">{x.name}{x.required && <span className="ml-2 text-[12px] font-normal text-muted">required</span>}</span>
                      {(x.note || x.max_height_cm != null) && (
                        <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
                          {[x.note, x.max_height_cm != null && `Classes up to ${x.max_height_cm}cm only`].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">{money(x.price_cents)}</span>
                  </label>
                </li>
              ))}
            </ul>
            {settings?.change_fee_cents > 0 && (
              <p className="mt-3 text-[12px] text-faint">Changes after entries close cost {money(settings.change_fee_cents)} each{settings.contact_email ? `, ask ${settings.contact_email}` : ''}.</p>
            )}
          </section>
        )}
        {anyOpen && (
          <div className="sticky bottom-0 -mx-4 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:rounded-xl md:border md:bg-card md:px-5">
            {err && <p role="alert" className="mb-2 text-[14px] text-blood">{err}</p>}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14px]">
                <span className="text-muted">{picked.size} {picked.size === 1 ? 'class' : 'classes'} · </span>
                <b className="tabular-nums">{money(total)}</b>
              </p>
              <button className={`${BTN_PRIMARY} h-11 px-5 text-[15px]`} disabled={busy || !picked.size}>
                {busy ? 'One moment…' : total ? 'Pay and enter' : 'Enter'}
              </button>
            </div>
          </div>
        )}
      </form>
    </main>
  );
}
