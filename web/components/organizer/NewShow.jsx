'use client';
// Start a show (ESNZ spec 6.1 steps 1 and 2): from scratch or as a copy of a
// past show (classes, fees, extras and show info come along with the dates
// moved; never entries, payments, start lists, results or team), then the
// basics. The show is a draft until it is published from its workspace.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY } from '../../lib/admin-tokens';
import { FIELD, FormField } from '../AdminForm';
import { H1 } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import { fmtRange } from '../../lib/dates';
import { Note } from './bits';

const EMPTY = { name: '', venue: '', region: '', date_start: '', date_end: '', contact_name: '', contact_phone: '' };
const DAY_MS = 86400000;
// A copy runs as many days as the show it copies, unless a last day is set.
function sameLength(start, source) {
  if (!start || !source) return start;
  const days = Math.round((Date.parse(source.date_end) - Date.parse(source.date_start)) / DAY_MS);
  return new Date(Date.parse(`${start}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
const OPTION = 'cursor-pointer border p-5 text-left transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';

export default function NewShow() {
  const call = useAdminApi();
  const live = useLiveConsole();
  const router = useRouter();
  const [mode, setMode] = useState('scratch');
  const [mine, setMine] = useState([]);
  const [from, setFrom] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    // Only shows you run (no team role) can be copied.
    call(`${live.api}/shows`).then((s) => setMine(s.filter((x) => !x.roles?.length))).catch(() => setMine([]));
  }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function pickSource(o) {
    const s = mine.find((x) => x.id === o.value);
    setFrom(s);
    // Same show next year: keep the name and venue, the organiser sets new dates.
    setForm((f) => ({ ...f, name: f.name || s.name.replace(/\b(19|20)\d{2}\b/, (y) => String(Number(y) + 1)), venue: f.venue || s.venue || '' }));
  }

  async function create(e) {
    e.preventDefault();
    if (mode === 'clone' && !from) { setErr('Pick the show to copy'); return; }
    setBusy(true); setErr('');
    try {
      const body = { ...form, date_end: form.date_end || sameLength(form.date_start, mode === 'clone' ? from : null), clone_from: mode === 'clone' ? from.id : undefined };
      const { id } = await call(`${live.api}/shows`, { method: 'POST', body: JSON.stringify(body) });
      router.push(`/organizer/shows/${id}?tab=build`);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  const ready = Boolean(form.name.trim() && form.venue.trim() && form.date_start && (mode === 'scratch' || from));
  const lastDay = form.date_end || sameLength(form.date_start, mode === 'clone' ? from : null);

  return (
    <>
      <p className="eyebrow">New show</p>
      <h1 className={`mt-3 ${H1} text-white`}>Start a show</h1>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">It stays a draft only you can see until you publish it. You can change everything later.</p>

      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <form onSubmit={create} className="min-w-0 border border-line bg-card">
          <section className="border-b border-line p-5 md:p-7">
            <StepHead n={1} title="Starting point" text="Begin with an empty show, or copy one you ran before." />
            <fieldset className="mt-5 grid gap-3 md:grid-cols-2">
              <legend className="sr-only">How to start</legend>
              <Option on={mode === 'scratch'} onPick={() => setMode('scratch')} title="Start from scratch" text="An empty show. You add the classes in the next step." />
              <Option on={mode === 'clone'} onPick={() => setMode('clone')} disabled={!mine.length} title="Copy a past show"
                text={mine.length ? 'Classes, fees, extras and show info come across with the dates moved. Entries and results do not.' : 'Available once you have run a show here.'} />
            </fieldset>
            {mode === 'clone' && (
              <div className="mt-5 max-w-xl">
                <FormField label="Show to copy" required>
                  <Dropdown block searchable variant="input" value={from?.id || ''} placeholder="Pick one of your shows" ariaLabel="Show to copy"
                    options={mine.map((s) => ({ value: s.id, label: `${s.name} · ${fmtRange(s.date_start, s.date_end)} · ${s.classes} classes` }))}
                    onSelect={pickSource} />
                </FormField>
              </div>
            )}
          </section>

          <section className="p-5 md:p-7">
            <StepHead n={2} title="Show details" text="What riders see on the show page." />
            <div className="mt-6 grid gap-x-5 gap-y-5 md:grid-cols-2">
              <FormField label="Show name" required wide>
                <input className={`${FIELD} h-10`} value={form.name} onChange={set('name')} maxLength={160} placeholder="Takapoto Summer Show 2027" required />
              </FormField>
              <FormField label="Venue" required>
                <input className={`${FIELD} h-10`} value={form.venue} onChange={set('venue')} maxLength={160} placeholder="Takapoto Estate" required />
              </FormField>
              <FormField label="Region" optional>
                <input className={`${FIELD} h-10`} value={form.region} onChange={set('region')} maxLength={60} placeholder="Waikato" />
              </FormField>
              <FormField label="First day" required>
                <input type="date" className={`${FIELD} ${DATE}`} value={form.date_start} onChange={set('date_start')} required />
              </FormField>
              <FormField label="Last day" optional hint={mode === 'clone' ? 'Leave empty to run as many days as the copied show.' : 'Leave empty for a one-day show.'}>
                <input type="date" className={`${FIELD} ${DATE}`} value={form.date_end} min={form.date_start || undefined} onChange={set('date_end')} />
              </FormField>
              <FormField label="Contact name" optional hint="Shown to riders on the show page.">
                <input className={`${FIELD} h-10`} value={form.contact_name} onChange={set('contact_name')} maxLength={120} placeholder="Show secretary" />
              </FormField>
              <FormField label="Contact phone" optional>
                <input className={`${FIELD} h-10`} value={form.contact_phone} onChange={set('contact_phone')} maxLength={40} inputMode="tel" placeholder="021 555 1234" />
              </FormField>
            </div>
          </section>

          <div className="flex flex-col-reverse gap-3 border-t border-line bg-ink/40 px-5 py-4 sm:flex-row sm:items-center md:px-7">
            <p className="text-[13px] text-muted sm:mr-auto">Saved as a draft. Nobody else sees it yet.</p>
            <Note err={err} />
            <div className="flex gap-2">
              <Link href="/organizer" className={`${BTN} h-10 px-4 text-[14px] no-underline`}>Cancel</Link>
              <button className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} disabled={busy}>{busy ? 'Creating…' : mode === 'clone' ? 'Create the copy' : 'Create draft'}</button>
            </div>
          </div>
        </form>

        <aside className="border border-line bg-card p-5 md:p-6 xl:sticky xl:top-24" aria-label="Summary">
          <p className="eyebrow">Summary</p>
          <p className={`mt-3 text-[18px] font-semibold leading-snug [overflow-wrap:anywhere] ${form.name.trim() ? 'text-white' : 'text-faint'}`}>{form.name.trim() || 'Untitled show'}</p>
          <dl className="mt-4 space-y-2.5 text-[13px]">
            <Row label="Dates" value={form.date_start ? fmtRange(form.date_start, lastDay) : null} />
            <Row label="Venue" value={[form.venue.trim(), form.region.trim()].filter(Boolean).join(', ') || null} />
            <Row label="Start" value={mode === 'clone' ? (from ? `Copy of ${from.name}` : 'Copy, pick a show') : 'From scratch'} />
          </dl>
          <div className="mt-6 border-t border-line pt-5">
            <p className="eyebrow">After this</p>
            <ol className="mt-3 space-y-2.5">
              {NEXT_STEPS.map((t, i) => (
                <li key={t} className="flex gap-3 text-[13px] text-muted">
                  <span aria-hidden="true" className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[11px] tabular-nums text-faint">{i + 3}</span>
                  {t}
                </li>
              ))}
            </ol>
          </div>
          <p className={`mt-6 text-[12px] ${ready ? 'text-moss' : 'text-faint'}`}>{ready ? 'Ready to create.' : 'Fill in the name, venue and first day.'}</p>
        </aside>
      </div>
    </>
  );
}

const NEXT_STEPS = ['Programme: classes, rings and fees', 'Entries: window, extras and contact', 'Team: scorer and verifier', 'Preview and publish'];
// Dark calendar icon on native date inputs.
const DATE = 'h-10 [color-scheme:dark]';

function StepHead({ n, title, text }) {
  return (
    <div className="flex gap-4">
      <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white text-[13px] font-semibold tabular-nums text-white">{n}</span>
      <div>
        <h2 className="text-[17px] font-semibold leading-7 text-white">{title}</h2>
        <p className="mt-0.5 text-[13px] text-muted">{text}</p>
      </div>
    </div>
  );
}

function Option({ on, onPick, disabled = false, title, text }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} disabled={disabled}
      className={`${OPTION} flex gap-3 ${on ? 'border-white bg-card2' : 'border-line bg-transparent hover:border-faint/60'} disabled:cursor-not-allowed disabled:hover:border-line`}>
      <span aria-hidden="true" className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? 'border-white' : 'border-faint/60'}`}>
        {on && <span className="h-2 w-2 rounded-full bg-white" />}
      </span>
      <span>
        <span className={`block text-[15px] font-semibold ${disabled ? 'text-muted' : 'text-white'}`}>{title}</span>
        <span className="mt-1 block text-[13px] leading-relaxed text-muted">{text}</span>
      </span>
    </button>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex gap-3">
      <dt className="w-14 shrink-0 text-faint">{label}</dt>
      <dd className={`min-w-0 [overflow-wrap:anywhere] ${value ? 'text-body' : 'text-faint'}`}>{value || 'Not set'}</dd>
    </div>
  );
}
