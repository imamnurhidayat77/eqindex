'use client';
// Volunteer at a show: the jobs the organiser needs people for, with times,
// spots left and the thank-you, and a short form to put your hand up.
// Sign-ups land in the organiser console (Volunteers tab).
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import Dropdown from '../../../../components/Dropdown';
import { API } from '../../../../lib/api';
import { BTN, BTN_PRIMARY, CARD, H1, H2, INP } from '../../../../lib/tokens';
import { fmtDay, fmtRange } from '../../../../lib/dates';
import { jobTime, jobsByDay, postForm, spotsLabel } from '../../../../lib/get-involved.mjs';

const LABEL = 'flex flex-col gap-1.5 text-[13px] text-muted';
const EMPTY = { job_id: '', name: '', email: '', phone: '', note: '' };

export default function VolunteerShow() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => fetch(`${API}/entries/events/${id}/get-involved`, { cache: 'no-store', credentials: 'include' })
    .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
    .then(setData).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const [form, setForm] = useState(EMPTY);
  const formRef = useRef(null);

  if (err) return <section className={CARD}><p className="text-[14px] text-muted">{err}. <Link className="underline" href="/enter">See all shows</Link></p></section>;
  if (!data) return <p className="text-[13px] text-muted">Loading…</p>;
  const { event, jobs } = data;
  const open = jobs.filter((j) => j.spots_left > 0);

  function pick(j) {
    setForm((f) => ({ ...f, job_id: j.id }));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="pb-4">
      <Link href={`/enter/${id}`} className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← {event.name}</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>Volunteer at {event.name}</h1>
      <p className="mb-6 max-w-2xl text-[14px] text-muted">
        {fmtRange(event.date_start, event.date_end)}{event.venue ? ` · ${event.venue}` : ''}. Shows run on volunteers. Pick a job, leave your details and the organiser will be in touch.
      </p>
      {data.preview && <p role="status" className="mb-4 border border-ember/60 px-3 py-2 text-[13px] text-ember">Preview: this show is not published yet.</p>}

      {!jobs.length && <section className={CARD}><p className="text-[14px] text-muted">The organiser has not listed any jobs yet. Check back closer to the show.</p></section>}
      {jobsByDay(jobs).map((d) => (
        <section key={d.day || 'any'} className={CARD} aria-label={d.day ? fmtDay(d.day) : 'Any day'}>
          <h2 className={`${H2} mb-2`}>{d.day ? fmtDay(d.day) : 'Any day'}</h2>
          <ul className="divide-y divide-rowline">
            {d.jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{j.title}</span>
                  <span className="block text-[13px] text-muted">{[jobTime(j), spotsLabel(j)].filter(Boolean).join(' · ')}</span>
                  {j.reward && <span className="mt-1 block text-[13px] text-moss [overflow-wrap:anywhere]">Thank-you: {j.reward}</span>}
                  {j.note && <span className="mt-1 block text-[13px] text-body [overflow-wrap:anywhere]">{j.note}</span>}
                </span>
                {j.spots_left > 0 && <button type="button" className={`${BTN} shrink-0`} onClick={() => pick(j)}>I can help</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {open.length > 0 && (
        <div ref={formRef} className="scroll-mt-24">
          <SignupForm showId={id} jobs={open} form={form} setForm={setForm} onDone={load} />
        </div>
      )}
    </div>
  );
}

function SignupForm({ showId, jobs, form, setForm, onDone }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function send(e) {
    e.preventDefault();
    if (!form.job_id) { setErr('Pick a job'); return; }
    setBusy(true); setErr('');
    try {
      const r = await postForm(`${API}/entries/events/${showId}/volunteer`, form);
      setDone(r.job); setForm(EMPTY); onDone();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }

  if (done) {
    return (
      <section className={CARD} role="status">
        <h2 className={`${H2} mb-1`}>Thanks, you are down for {done}</h2>
        <p className="text-[14px] text-muted">The organiser will contact you before the show with the details.</p>
        <button type="button" className={`${BTN} mt-4`} onClick={() => setDone('')}>Sign up for another job</button>
      </section>
    );
  }
  return (
    <section className={CARD} aria-labelledby="signup-h">
      <h2 id="signup-h" className={`${H2} mb-4`}>Put your hand up</h2>
      <form onSubmit={send} className="grid gap-4 md:grid-cols-2">
        <div className={`${LABEL} md:col-span-2`}>
          <span>Job</span>
          <Dropdown block ariaLabel="Job" value={form.job_id} placeholder="Pick a job"
            options={jobs.map((j) => ({ value: j.id, label: [j.title, j.job_date && fmtDay(j.job_date), jobTime(j)].filter(Boolean).join(' · ') }))}
            onSelect={(o) => setForm((f) => ({ ...f, job_id: o.value }))} />
        </div>
        <label className={LABEL}>Your name
          <input className={INP} required maxLength={120} value={form.name} onChange={set('name')} autoComplete="name" /></label>
        <label className={LABEL}>Email
          <input className={INP} type="email" required maxLength={200} value={form.email} onChange={set('email')} autoComplete="email" /></label>
        <label className={LABEL}><span>Phone <span className="text-faint">(optional)</span></span>
          <input className={INP} type="tel" maxLength={40} value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <label className={LABEL}><span>Note <span className="text-faint">(optional)</span></span>
          <input className={INP} maxLength={300} value={form.note} onChange={set('note')} placeholder="Only Saturday morning, bringing a friend…" /></label>
        <div className="md:col-span-2">
          {err && <p role="alert" className="mb-3 text-[13px] text-blood">{err}</p>}
          <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Signing up…' : 'Sign me up'}</button>
        </div>
      </form>
    </section>
  );
}
