'use client';
// Start a show (ESNZ spec 6.1 steps 1 and 2): from scratch or as a copy of a
// past show (classes, fees, extras and show info come along with the dates
// moved; never entries, payments, start lists, results or team), then the
// basics. The show is a draft until it is published from its workspace.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { FIELD, FormField } from '../AdminForm';
import { H1 } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import { fmtRange } from '../../lib/dates';
import { Note, SECTION_TITLE } from './bits';

const EMPTY = { name: '', venue: '', region: '', date_start: '', date_end: '', contact_name: '', contact_phone: '' };
const DAY_MS = 86400000;
// A copy runs as many days as the show it copies, unless a last day is set.
function sameLength(start, source) {
  if (!start || !source) return start;
  const days = Math.round((Date.parse(source.date_end) - Date.parse(source.date_start)) / DAY_MS);
  return new Date(Date.parse(`${start}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
const OPTION = 'flex-1 cursor-pointer border p-5 text-left transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';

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

  return (
    <>
      <Link href="/organizer" className="text-[13px] text-muted no-underline hover:text-white">← Your shows</Link>
      <p className="eyebrow mt-8">New show · Step 1 of 2</p>
      <h1 className={`mt-4 ${H1} text-white`}>Start a show.</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">It stays a draft only you can see until you publish it. You can change everything later.</p>

      <form onSubmit={create} className="mt-10 max-w-3xl">
        <fieldset className="flex flex-col gap-3 sm:flex-row">
          <legend className="sr-only">How to start</legend>
          <button type="button" aria-pressed={mode === 'scratch'} onClick={() => setMode('scratch')}
            className={`${OPTION} ${mode === 'scratch' ? 'border-white bg-card' : 'border-line bg-transparent hover:border-faint/60'}`}>
            <span className="block text-[15px] font-semibold text-white">Start from scratch</span>
            <span className="mt-1 block text-[13px] text-muted">An empty show. Add the classes yourself.</span>
          </button>
          <button type="button" aria-pressed={mode === 'clone'} onClick={() => setMode('clone')} disabled={!mine.length}
            className={`${OPTION} disabled:cursor-not-allowed disabled:opacity-50 ${mode === 'clone' ? 'border-white bg-card' : 'border-line bg-transparent hover:border-faint/60'}`}>
            <span className="block text-[15px] font-semibold text-white">Copy a past show</span>
            <span className="mt-1 block text-[13px] text-muted">Classes, fees, extras and show info come across with the dates moved. Entries and results do not.</span>
          </button>
        </fieldset>

        {mode === 'clone' && (
          <div className="mt-5">
            <FormField label="Show to copy" required>
              <Dropdown block searchable variant="input" value={from?.id || ''} placeholder="Pick one of your shows" ariaLabel="Show to copy"
                options={mine.map((s) => ({ value: s.id, label: `${s.name} · ${fmtRange(s.date_start, s.date_end)} · ${s.classes} classes` }))}
                onSelect={pickSource} />
            </FormField>
          </div>
        )}

        <section className={`${CARD} mt-8`}>
          <p className="eyebrow">Step 2 of 2</p>
          <h2 className={`${SECTION_TITLE} mt-2 mb-5`}>Basics</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Show name" required wide>
              <input className={FIELD} value={form.name} onChange={set('name')} maxLength={160} placeholder="Takapoto Summer Show 2027" required />
            </FormField>
            <FormField label="Venue" required>
              <input className={FIELD} value={form.venue} onChange={set('venue')} maxLength={160} placeholder="Takapoto Estate" required />
            </FormField>
            <FormField label="Region" optional>
              <input className={FIELD} value={form.region} onChange={set('region')} maxLength={60} placeholder="Waikato" />
            </FormField>
            <FormField label="First day" required>
              <input type="date" className={FIELD} value={form.date_start} onChange={set('date_start')} required />
            </FormField>
            <FormField label="Last day" hint={mode === 'clone' ? 'Empty = as many days as the copied show. Class dates move with the first day.' : 'Empty = a one-day show.'}>
              <input type="date" className={FIELD} value={form.date_end} min={form.date_start || undefined} onChange={set('date_end')} />
            </FormField>
            <FormField label="Contact name" optional hint="Shown to riders on the show page.">
              <input className={FIELD} value={form.contact_name} onChange={set('contact_name')} maxLength={120} />
            </FormField>
            <FormField label="Contact phone" optional>
              <input className={FIELD} value={form.contact_phone} onChange={set('contact_phone')} maxLength={40} inputMode="tel" />
            </FormField>
          </div>
        </section>
        <Note err={err} />
        <div className="mt-4 flex gap-2">
          <button className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} disabled={busy}>{busy ? 'Creating…' : mode === 'clone' ? 'Create the copy' : 'Create draft'}</button>
          <Link href="/organizer" className={`${BTN} no-underline`}>Cancel</Link>
        </div>
      </form>
    </>
  );
}
