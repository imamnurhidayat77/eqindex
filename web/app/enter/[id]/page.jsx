'use client';
// Public entry form for one show: pick classes, rider, horse, email, then
// pay with Stripe Checkout. The API prices the entry (fees never come from
// here); on payment the rider joins each class's start list.
import Link from 'next/link';
import ShowNotices from '../../../components/ShowNotices';
import SponsorStrip from '../../../components/SponsorStrip';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../../lib/api';
import { useAuth } from '../../../components/auth';
import { BTN, BTN_PRIMARY, CARD, H1, H2 } from '../../../lib/tokens';
import { FIELD, FormField } from '../../../components/AdminForm';
import Combobox from '../../../components/Combobox';
import { fmtDay, fmtRange } from '../../../lib/dates';
import { docKind, fileSize } from '../../../lib/documents.mjs';
import { cardFee, classFee, dayArenas, entryTotal, money, nzDateTime, placesText, refundLines } from '../../../lib/live.mjs';

const LOOKUP_DELAY_MS = 200;
const MAX_RIDERS = 10; // same as the API's cart limit
const newEntry = () => ({ key: Math.random().toString(36).slice(2), rider_name: '', horse_name: '', picked: new Set(), hc: new Set(), extras: new Set() });
const flipIn = (set, key) => { const n = new Set(set); if (n.has(key)) n.delete(key); else n.add(key); return n; };

// Name box that suggests riders or horses EQIndex already knows, so results
// land on one profile. A name that is not there is typed in as it is.
function NameField({ type, value, onChange, label, saved = [] }) {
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
    <>
      <Combobox value={value} onChange={onChange} options={options} allowCreate createLabel={type === 'horse' ? 'New horse:' : 'New rider:'}
        ariaLabel={label} maxLength={120} inputClassName="!h-11 !text-[16px]" />
      {saved.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Your saved ${type}s`}>
          {saved.map((x) => (
            <button key={x.id} type="button" onClick={() => onChange(x.name)} aria-pressed={value === x.name}
              className={`h-8 max-w-full cursor-pointer truncate border px-2.5 text-[13px] transition-colors duration-150 ${value === x.name ? 'border-white bg-white text-black' : 'border-line text-muted hover:text-white'}`}>{x.name}</button>
          ))}
        </div>
      )}
    </>
  );
}

export default function EnterShow() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const { user } = useAuth();
  const [saved, setSaved] = useState({ riders: [], horses: [] }); // this account's saved riders and horses
  const [entries, setEntries] = useState(() => [newEntry()]); // one per rider/horse, paid together
  const [active, setActive] = useState(0); // the entry whose classes are open
  const [form, setForm] = useState({ email: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [payPick, setPayPick] = useState(null); // 'card' | 'bank', until the rider chooses
  useEffect(() => {
    fetch(`${API}/entries/events/${id}`, { cache: 'no-store', credentials: 'include' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setLoadErr(e.message));
  }, [id]);
  useEffect(() => {
    if (!user) return;
    setForm((f) => (f.email ? f : { ...f, email: user.email || '' }));
    fetch(`${API}/me/entrants`, { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j?.data && setSaved(j.data)).catch(() => {});
  }, [user]);
  const patch = (i, change) => setEntries((list) => list.map((e, n) => (n === i ? { ...e, ...(typeof change === 'function' ? change(e) : change) } : e)));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const days = useMemo(() => dayArenas(data?.classes || []), [data]);
  const extras = data?.extras || [];
  const late = data?.window === 'late';
  const lateFee = late ? data?.settings?.late_fee_cents || 0 : 0;
  const sums = entries.map((e) => entryTotal({ classes: data?.classes || [], picked: e.picked, hc: e.hc, extras, pickedExtras: e.extras, settings: data?.settings, late }));
  const total = sums.reduce((n, x) => n + x.total, 0);
  const classCount = entries.reduce((n, e) => n + e.picked.size, 0);
  // Card or bank transfer: card adds the show's card fee, bank is free of it.
  const canCard = !!data?.pay?.card, canBank = !!data?.pay?.bank;
  const pay = payPick && ((payPick === 'card' && canCard) || (payPick === 'bank' && canBank)) ? payPick : canCard ? 'card' : 'bank';
  const cardExtra = total > 0 && pay === 'card' ? cardFee(total, data?.settings) : 0;
  const payNothing = total > 0 && !canCard && !canBank;

  async function submit(e) {
    e.preventDefault();
    const missing = entries.findIndex((x) => !x.picked.size);
    if (missing >= 0) { setActive(missing); setErr(entries.length > 1 ? `Pick at least one class for entry ${missing + 1}` : 'Pick at least one class'); return; }
    if (payNothing) { setErr('This show cannot take payments online yet. Contact the organiser.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${API}/entries`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({
          event_id: id, ...form, pay,
          entries: entries.map((x) => ({ rider_name: x.rider_name, horse_name: x.horse_name, class_ids: [...x.picked], hc_class_ids: [...x.hc].filter((c) => x.picked.has(c)), extra_ids: [...x.extras] })),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Your entry could not be saved. Try again.');
      window.location.assign(j.data.url);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  if (loadErr) {
    return <div className="pb-4"><section className={CARD}><p className="text-[14px] text-muted">{loadErr}. <Link className="underline" href="/enter">See all shows</Link></p></section></div>;
  }
  if (!data) return <div className="pb-4"><p className="text-[13px] text-muted">Loading…</p></div>;
  const anyOpen = data.classes.some((c) => c.open);
  const { settings, window: entryWindow } = data;
  const policy = refundLines({ closes_at: settings?.closes_at, before_pct: settings?.refund_before_pct, after_pct: settings?.refund_after_pct, note: settings?.refund_note },
    settings?.office_fee_cents || 0);
  return (
    <div className="pb-4">
      <Link href="/enter" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← All shows</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{data.event.name}</h1>
      <p className="mb-3 text-[14px] text-muted">{fmtRange(data.event.date_start, data.event.date_end)}{data.event.venue ? ` · ${data.event.venue}` : ''}
        {data.classes.length > 0 && <> · <Link href={`/enter/${id}/schedule`} className="text-body underline decoration-line underline-offset-4 hover:decoration-white">Schedule</Link></>}</p>
      {data.preview && (
        <p role="status" className="mb-4 border border-ember/60 px-3 py-2 text-[13px] text-ember">Preview: this show is not published yet. Only you and your show team can see this page.</p>
      )}
      <ShowNotices notices={data.notices} />
      <p role="status" className={`mb-6 inline-block rounded-md border px-3 py-1.5 text-[13px] ${entryWindow === 'open' ? 'border-moss/40 text-moss' : entryWindow === 'late' ? 'border-ember/60 text-ember' : 'border-line text-muted'}`}>
        {entryWindow === 'soon' && `Entries open ${nzDateTime(settings.opens_at)}`}
        {entryWindow === 'closed' && 'Entries are closed'}
        {entryWindow === 'late' && `Entries closed ${nzDateTime(settings.closes_at)}. Late entries are taken${lateFee ? `, plus ${money(lateFee)} per class` : ''}.`}
        {entryWindow === 'open' && (settings?.closes_at ? `Entries open until ${nzDateTime(settings.closes_at)}` : 'Entries open')}
      </p>
      <form onSubmit={submit} noValidate className="grid items-start gap-x-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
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
        {data.documents?.length > 0 && (
          <section className={CARD}>
            <h2 className={`${H2} mb-2`}>Show files</h2>
            <ul className="divide-y divide-rowline">
              {data.documents.map((d) => (
                <li key={d.id}>
                  <a href={`${API}/show-documents/${d.id}`} target="_blank" rel="noreferrer"
                    className="flex min-h-12 items-center gap-3 py-2.5 no-underline transition-colors duration-150 hover:text-white">
                    <span className="flex h-9 w-12 shrink-0 items-center justify-center border border-line text-[11px] font-semibold tracking-wide text-muted">{docKind(d.mime)}</span>
                    <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{d.title}</span>
                    <span className="shrink-0 text-[13px] text-muted">{fileSize(d.size_bytes)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <SponsorStrip sponsors={data.sponsors} className={`${CARD}`} />
        {!anyOpen && <section className={CARD}><p className="text-[14px] text-muted">Entries for this show are closed.</p></section>}
        {anyOpen && (
          <section className={CARD}>
            <h2 className={`${H2} mb-1`}>1. Riders and horses</h2>
            <p className="mb-4 text-[13px] text-muted">
              Add each rider and horse you are entering, with their classes. You pay once for all of them.
              {!user && <> <Link className="underline decoration-line underline-offset-4" href="/login">Sign in</Link> to keep your riders and horses for next time.</>}
            </p>
            {entries.map((en, i) => {
              const isActive = active === i;
              const mine = sums[i];
              const who = en.rider_name.trim() && en.horse_name.trim() ? `${en.rider_name.trim()} on ${en.horse_name.trim()}` : `Entry ${i + 1}`;
              return (
                <div key={en.key} className="mb-4 border border-line p-4 last:mb-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-[14px] font-semibold [overflow-wrap:anywhere]">{entries.length > 1 ? `${i + 1}. ${who}` : who}</h3>
                    {entries.length > 1 && (
                      <button type="button" className="shrink-0 cursor-pointer text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white"
                        onClick={() => { setEntries((l) => l.filter((_, n) => n !== i)); setActive((a) => Math.max(0, a >= i ? a - 1 : a)); }}>Remove</button>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Rider name" required hint="Pick your name if it shows, so your results stay on one profile.">
                      <NameField type="rider" label={`Rider name ${i + 1}`} value={en.rider_name} saved={saved.riders} onChange={(v) => patch(i, { rider_name: v })} />
                    </FormField>
                    <FormField label="Horse name" required hint="Not in the list? Type the full registered name.">
                      <NameField type="horse" label={`Horse name ${i + 1}`} value={en.horse_name} saved={saved.horses} onChange={(v) => patch(i, { horse_name: v })} />
                    </FormField>
                  </div>
                  {!isActive ? (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-[14px]">
                      <span className="text-muted">{en.picked.size ? `${en.picked.size} ${en.picked.size === 1 ? 'class' : 'classes'} · ${money(mine.total)}` : 'No classes picked yet'}</span>
                      <button type="button" className={BTN} onClick={() => setActive(i)}>{en.picked.size ? 'Change classes' : 'Pick classes'}</button>
                    </div>
                  ) : (
                    <div className="mt-4 border-t border-line pt-3">
                      <h4 className="mb-1 text-[14px] font-semibold">Classes</h4>
                      <p className="mb-3 text-[13px] text-muted">Fee per horse. Start times are a guide and move on the day. A class closes when its places are taken. HC means you ride and get your score, but take no placing.</p>
                      {days.map((d) => (
                        <fieldset key={d.date} className="mb-4 last:mb-0">
                          <legend className="mb-1 text-[14px] font-semibold">{fmtDay(d.date)}</legend>
                          {d.arenas.map((a) => (
                            <div key={a.ring || '-'} className="mb-2 last:mb-0">
                              {a.ring && <h5 className="mt-2 text-[12px] font-semibold uppercase tracking-wide text-faint [overflow-wrap:anywhere]">{a.ring}</h5>}
                              <ul className="divide-y divide-rowline">
                                {a.rows.map((c) => {
                                  const can = c.open;
                                  const why = !c.open ? (c.places_left === 0 ? 'full' : 'closed') : placesText(c.places_left);
                                  const isHc = en.hc.has(c.id);
                                  return (
                                    <li key={c.id}>
                                      <label className={`flex min-h-12 items-center gap-3 py-2.5 ${can ? 'cursor-pointer' : 'opacity-50'}`}>
                                        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#FFD700]" disabled={!can} checked={en.picked.has(c.id)} onChange={() => patch(i, (e) => ({ picked: flipIn(e.picked, c.id) }))} />
                                        {c.class_no != null && <span className="w-7 shrink-0 text-right tabular-nums text-muted">{c.class_no}</span>}
                                        <span className="min-w-0 flex-1">
                                          <span className="block font-semibold [overflow-wrap:anywhere]">{c.short_name || c.name}</span>
                                          {c.sponsor_name && <span className="block text-[12px] text-muted">presented by {c.sponsor_name}</span>}
                                          <span className="block text-[13px] text-muted">
                                            {c.article ? `Art. ${c.article} · ` : ''}{c.starts_at ? `Starts ${c.starts_at}` : 'Time to come'} · {c.entered} entered{why ? ` · ${why}` : ''}{c.hc_allowed ? ' · HC possible' : ''}
                                          </span>
                                        </span>
                                        <span className="shrink-0 tabular-nums">{money(classFee(c, { hc: isHc && en.picked.has(c.id) }))}</span>
                                      </label>
                                      {c.hc_allowed && en.picked.has(c.id) && (
                                        <div role="radiogroup" aria-label={`How you ride ${c.name}`} className="mb-3 ml-8 inline-flex border border-line text-[13px]">
                                          {[[false, 'Compete'], [true, 'HC (not placed)']].map(([v, label]) => (
                                            <button key={label} type="button" role="radio" aria-checked={isHc === v} onClick={() => { if (isHc !== v) patch(i, (e) => ({ hc: flipIn(e.hc, c.id) })); }}
                                              className={`h-9 whitespace-nowrap px-3 transition-colors duration-150 ${isHc === v ? 'bg-white text-black' : 'text-muted hover:text-white'}`}>{label}</button>
                                          ))}
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ))}
                        </fieldset>
                      ))}
                      {extras.length > 0 && (
                        <>
                          <h4 className="mb-1 mt-5 text-[14px] font-semibold">Extras</h4>
                          <p className="mb-2 text-[13px] text-muted">For this horse. Required items are added for you.</p>
                          <ul className="divide-y divide-rowline">
                            {extras.map((x) => (
                              <li key={x.id}>
                                <label className={`flex min-h-12 items-center gap-3 py-2.5 ${x.required ? '' : 'cursor-pointer'}`}>
                                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#FFD700]" disabled={x.required}
                                    checked={x.required || en.extras.has(x.id)} onChange={() => patch(i, (e) => ({ extras: flipIn(e.extras, x.id) }))} />
                                  <span className="min-w-0 flex-1">
                                    <span className="block font-semibold [overflow-wrap:anywhere]">{x.name}{x.required && <span className="ml-2 text-[12px] font-normal text-muted">required</span>}</span>
                                    {x.note && <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{x.note}</span>}
                                  </span>
                                  <span className="shrink-0 tabular-nums">{money(x.price_cents)}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {entries.length < MAX_RIDERS && (
              <button type="button" className={`${BTN} mt-4`} onClick={() => { setEntries((l) => [...l, newEntry()]); setActive(entries.length); }}>+ Add another rider or horse</button>
            )}
          </section>
        )}
        {anyOpen && (
          <section className={CARD}>
            <h2 className={`${H2} mb-4`}>2. Your contact details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Email" required hint="For your payment receipt and start times.">
                <input type="email" className={`${FIELD} h-11 text-[16px]`} value={form.email} onChange={set('email')} maxLength={200} autoComplete="email" inputMode="email" required />
              </FormField>
              <FormField label="Mobile" optional hint="For the organiser on the day.">
                <input type="tel" className={`${FIELD} h-11 text-[16px]`} value={form.phone} onChange={set('phone')} maxLength={40} autoComplete="tel" />
              </FormField>
            </div>
          </section>
        )}
        </div>
        <aside className="min-w-0 lg:sticky lg:top-24">
        {anyOpen && classCount > 0 && (
          <section className={CARD}>
            <h2 className={`${H2} mb-2`}>Summary</h2>
            <dl className="text-[14px]">
              {(entries.length === 1 ? [
                [`${classCount} ${classCount === 1 ? 'class' : 'classes'}`, sums[0].classes],
                sums[0].late > 0 && [`Late entry fee × ${classCount}`, sums[0].late],
                sums[0].extras > 0 && ['Extras', sums[0].extras],
                sums[0].office > 0 && ['Office fee', sums[0].office],
              ] : entries.map((e, i) => sums[i].total > 0 && [`${e.rider_name.trim() || `Entry ${i + 1}`} · ${e.horse_name.trim() || 'horse'} (${e.picked.size} ${e.picked.size === 1 ? 'class' : 'classes'})`, sums[i].total]))
                .concat([cardExtra > 0 && ['Card fee', cardExtra]]).filter(Boolean).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="min-w-0 text-muted [overflow-wrap:anywhere]">{k}</dt><dd className="shrink-0 tabular-nums">{money(v)}</dd></div>
                ))}
              <div className="mt-1 flex justify-between gap-3 border-t border-line pt-2.5 font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(total + cardExtra)}</dd></div>
            </dl>
          </section>
        )}
        {anyOpen && classCount > 0 && total > 0 && (
          <section className={CARD}>
            <h2 className={`${H2} mb-2`}>How do you want to pay?</h2>
            {payNothing && <p className="text-[14px] text-muted">This show cannot take payments online yet. Contact the organiser{settings?.contact_email ? ` at ${settings.contact_email}` : ''}.</p>}
            <div className="grid gap-2" role="radiogroup" aria-label="Payment method">
              {[
                canCard && ['card', 'Card', cardFee(total, settings) > 0 ? `Pay now. Adds a card fee of ${money(cardFee(total, settings))}.` : 'Pay now, no extra fee.'],
                canBank && ['bank', 'Bank transfer', `No extra fee. You get the account details next and your places are held for ${settings?.bank_hold_days || 3} days.`],
              ].filter(Boolean).map(([key, label, text]) => (
                <label key={key} className={`flex cursor-pointer gap-3 rounded border p-3 text-[14px] ${pay === key ? 'border-white' : 'border-line'}`}>
                  <input type="radio" name="pay" className="mt-1 accent-white" checked={pay === key} onChange={() => setPayPick(key)} />
                  <span><b className="block text-body">{label}</b><span className="text-muted">{text}</span></span>
                </label>
              ))}
            </div>
          </section>
        )}
        {anyOpen && (
          <div className="sticky bottom-0 -mx-4 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:rounded-xl md:border md:bg-card md:px-5">
            {err && <p role="alert" className="mb-2 text-[14px] text-blood">{err}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 lg:flex-col lg:items-stretch">
              <p className="text-[14px] lg:flex lg:justify-between">
                <span className="text-muted">{entries.length > 1 ? `${entries.length} riders · ` : ''}{classCount} {classCount === 1 ? 'class' : 'classes'}<span className="lg:hidden"> · </span></span>
                <b className="tabular-nums">{money(total + cardExtra)}</b>
              </p>
              <button className={`${BTN_PRIMARY} h-11 whitespace-nowrap px-5 text-[15px] max-sm:w-full lg:w-full`} disabled={busy || !classCount || payNothing}>
                {busy ? 'One moment…' : !total ? 'Enter' : pay === 'bank' ? 'Enter and pay by bank transfer' : 'Pay and enter'}
              </button>
            </div>
          </div>
        )}
        {anyOpen && (
          <section className={`${CARD} mt-6`}>
            <h2 className={`${H2} mb-2`}>Scratching and refunds</h2>
            <ul className="list-disc space-y-1 pl-5 text-[14px] text-muted [overflow-wrap:anywhere]">
              {policy.map((t) => <li key={t}>{t}</li>)}
              {settings?.change_fee_cents > 0 && <li>Changes after entries close cost {money(settings.change_fee_cents)} each.</li>}
            </ul>
            {settings?.contact_email && <p className="mt-2 text-[13px] text-faint">To scratch, email {settings.contact_email} with your entry number.</p>}
          </section>
        )}
        </aside>
      </form>
    </div>
  );
}
