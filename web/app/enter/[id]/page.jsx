'use client';
// Public entry form for one show: pick classes, rider, horse, email, then
// pay with Stripe Checkout. The API prices the entry (fees never come from
// here); on payment the rider joins each class's start list.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../../lib/api';
import { BTN_PRIMARY, CARD, H1, H2 } from '../../../lib/tokens';
import { FIELD, FormField } from '../../../components/AdminForm';
import Combobox from '../../../components/Combobox';
import { fmtDay, fmtRange } from '../../../lib/dates';
import { money } from '../../../lib/live.mjs';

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
  const [form, setForm] = useState({ rider_name: '', horse_name: '', email: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/events/${id}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setLoadErr(e.message));
  }, [id]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const days = useMemo(() => {
    const out = [];
    for (const c of data?.classes || []) {
      const last = out[out.length - 1];
      if (last && last.date === c.class_date) last.rows.push(c); else out.push({ date: c.class_date, rows: [c] });
    }
    return out;
  }, [data]);
  const total = (data?.classes || []).filter((c) => picked.has(c.id)).reduce((s, c) => s + c.entry_fee_cents, 0);

  function toggle(cid) {
    setPicked((p) => { const n = new Set(p); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });
  }

  async function submit(e) {
    e.preventDefault();
    if (!picked.size) { setErr('Pick at least one class'); return; }
    setBusy(true); setErr('');
    try {
      const r = await fetch(`${API}/entries`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_id: id, class_ids: [...picked], ...form }),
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
  return (
    <main className="max-w-3xl mx-auto px-4 md:px-7 py-8">
      <Link href="/enter" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← All shows</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{data.event.name}</h1>
      <p className="mb-6 text-[14px] text-muted">{fmtRange(data.event.date_start, data.event.date_end)}{data.event.venue ? ` · ${data.event.venue}` : ''}</p>
      <form onSubmit={submit} noValidate>
        <section className={CARD}>
          <h2 className={`${H2} mb-1`}>1. Classes</h2>
          <p className="mb-3 text-[13px] text-muted">Fee per horse. Start times are a guide and move on the day.</p>
          {!anyOpen && <p className="text-[14px] text-muted">Entries for this show are closed.</p>}
          {days.map((d) => (
            <fieldset key={d.date} className="mb-3 last:mb-0">
              <legend className="mb-1 text-[13px] font-semibold text-muted">{fmtDay(d.date)}</legend>
              <ul className="divide-y divide-rowline">
                {d.rows.map((c) => (
                  <li key={c.id}>
                    <label className={`flex min-h-12 items-center gap-3 py-2.5 ${c.open ? 'cursor-pointer' : 'opacity-50'}`}>
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#FFD700]" disabled={!c.open} checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold [overflow-wrap:anywhere]">{c.name}</span>
                        <span className="block text-[13px] text-muted">
                          {c.starts_at ? `Starts ${c.starts_at}` : 'Time to come'}{c.ring ? ` · ${c.ring}` : ''} · {c.entered} entered{c.open ? '' : ' · closed'}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">{money(c.entry_fee_cents)}</span>
                    </label>
                  </li>
                ))}
              </ul>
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
