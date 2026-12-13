'use client';
// Volunteers: the jobs this show needs people for (gate, ring crew, parking,
// BBQ...), the thank-you for each, and who signed up from the public
// volunteer page (/enter/[id]/volunteer). Nothing is emailed: the organiser
// contacts people from here.
import { useEffect, useState } from 'react';
import { FIELD, FormField } from '../AdminForm';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import Modal, { BTN_OUTLINE } from '../Modal';
import { useConfirm } from '../useConfirm';
import { fmtDay } from '../../lib/dates';
import { showDays } from '../../lib/organizer.mjs';
import { jobTime, spotsLabel } from '../../lib/get-involved.mjs';
import { Note, Stat } from './bits';
import VolunteerList from './VolunteerList';

const ACTION = 'text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer';
const EMPTY_JOB = { title: '', job_date: '', starts_at: '', ends_at: '', people_needed: '1', reward: '', note: '' };

export default function VolunteersTab({ view }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const base = `${live.api}/shows/${view.show.id}`;
  const [jobs, setJobs] = useState(null);
  const [listKey, setListKey] = useState(0);
  const [editing, setEditing] = useState(null); // { id?, form }
  const [msg, setMsg] = useState({});
  const [confirm, confirmDialog] = useConfirm();
  const load = async () => {
    setListKey((k) => k + 1);
    try { setJobs(await call(`${base}/volunteer-jobs`)); }
    catch (e) { setJobs([]); setMsg({ err: e.message }); }
  };
  useEffect(() => { load(); }, [base]);

  async function removeJob(j) {
    if (!(await confirm({ title: `Take ${j.title} off the list?`, body: j.people.length ? 'People who signed up stay listed below so you can still reach them.' : 'It leaves the volunteer page.', confirmLabel: 'Take off' }))) return;
    setJobs((js) => js.filter((x) => x.id !== j.id)); setMsg({});
    try { await call(`${base}/volunteer-jobs/${j.id}`, { method: 'DELETE' }); setMsg({ ok: `${j.title} taken off.` }); }
    catch (e) { setMsg({ err: e.message }); }
    await load();
  }
  async function removePerson(j, p) {
    if (!(await confirm({ title: `Take ${p.name} off ${j.title}?`, body: 'Their spot opens again on the volunteer page.', confirmLabel: 'Take off' }))) return;
    setJobs((js) => js.map((x) => (x.id === j.id ? { ...x, people: x.people.filter((y) => y.id !== p.id) } : x))); setMsg({});
    try { await call(`${base}/volunteers/${p.id}`, { method: 'DELETE' }); }
    catch (e) { setMsg({ err: e.message }); }
    await load();
  }

  const needed = jobs?.reduce((n, j) => n + j.people_needed, 0) || 0;
  const signed = jobs?.reduce((n, j) => n + j.people.length, 0) || 0;
  return (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Jobs" value={jobs ? jobs.length : '…'} />
        <Stat label="People needed" value={jobs ? needed : '…'} />
        <Stat label="Signed up" value={jobs ? signed : '…'} sub={jobs && needed ? `${Math.max(0, needed - signed)} spots still open` : undefined} />
      </div>
      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-semibold text-white">Volunteer jobs</h3>
            <p className="mt-1 max-w-2xl text-[13px] text-muted">People sign up on the show's volunteer page. Add a thank-you to each job, like a free lunch, EQMedia credit or a sponsor's product.</p>
          </div>
          <span className="flex flex-wrap items-center gap-3">
            <a href={`/enter/${view.show.id}/volunteer`} target="_blank" rel="noopener noreferrer" className="text-[13px] text-body underline decoration-line underline-offset-4 hover:text-white">Volunteer page ↗</a>
            {view.can?.manage && <button type="button" className={BTN} onClick={() => setEditing({ form: EMPTY_JOB })}>Add job</button>}
          </span>
        </div>
        {!jobs ? <p className="mt-4 text-[13px] text-muted">Loading…</p> : (
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {!jobs.length && <li className="py-4 text-[14px] text-muted">No jobs yet. Add the jobs you need people for, like gate, ring crew or parking.</li>}
            {jobs.map((j) => (
              <li key={j.id} className="py-4">
                <div className="flex flex-wrap items-start gap-4">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{j.title}</span>
                    <span className="block text-[13px] text-muted">{[j.job_date ? fmtDay(j.job_date) : 'Any day', jobTime(j), spotsLabel({ ...j, spots_left: Math.max(0, j.people_needed - j.people.length) })].filter(Boolean).join(' · ')}</span>
                    {j.reward && <span className="mt-0.5 block text-[12px] text-moss [overflow-wrap:anywhere]">Thank-you: {j.reward}</span>}
                  </span>
                  {view.can?.manage && (
                    <span className="flex shrink-0 gap-3">
                      <button type="button" className={ACTION} onClick={() => setEditing({ id: j.id, form: jobForm(j) })}>Edit</button>
                      <button type="button" className={`${ACTION} hover:text-blood`} onClick={() => removeJob(j)}>Take off</button>
                    </span>
                  )}
                </div>
                {j.people.length > 0 && (
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {j.people.map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-3 border border-line px-3 py-2 text-[13px]">
                        <span className="min-w-0">
                          <span className="block text-white [overflow-wrap:anywhere]">{p.name}</span>
                          <span className="block text-muted [overflow-wrap:anywhere]">
                            <a className="underline decoration-line underline-offset-4" href={`mailto:${p.email}`}>{p.email}</a>
                            {p.phone && <> · <a className="underline decoration-line underline-offset-4" href={`tel:${p.phone.replace(/\s/g, '')}`}>{p.phone}</a></>}
                          </span>
                          {p.note && <span className="block text-faint [overflow-wrap:anywhere]">{p.note}</span>}
                        </span>
                        {view.can?.manage && <button type="button" className={`${ACTION} shrink-0`} aria-label={`Take ${p.name} off ${j.title}`} onClick={() => removePerson(j, p)}>Remove</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3"><Note {...msg} /></div>
      </div>
      <VolunteerList base={base} canManage={!!view.can?.manage} reloadKey={listKey} />
      {confirmDialog}
      {editing && <JobDialog base={base} days={showDays(view.show.date_start, view.show.date_end)} editing={editing} onClose={() => setEditing(null)}
        onSaved={async (text) => { setEditing(null); await load(); setMsg({ ok: text }); }} />}
    </>
  );
}

const jobForm = (j) => ({
  title: j.title, job_date: j.job_date || '', starts_at: j.starts_at || '', ends_at: j.ends_at || '',
  people_needed: String(j.people_needed), reward: j.reward || '', note: j.note || '',
});

function JobDialog({ base, days, editing, onClose, onSaved }) {
  const call = useAdminApi();
  const [form, setForm] = useState(editing.form);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e) {
    e?.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = JSON.stringify({ ...form, people_needed: Number(form.people_needed) });
      if (editing.id) await call(`${base}/volunteer-jobs/${editing.id}`, { method: 'PATCH', body });
      else await call(`${base}/volunteer-jobs`, { method: 'POST', body });
      await onSaved(editing.id ? `${form.title} saved.` : `${form.title} added.`);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  return (
    <Modal title={editing.id ? `Edit ${editing.form.title}` : 'Add volunteer job'} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy || !form.title.trim()}>{busy ? 'Saving…' : editing.id ? 'Save job' : 'Add job'}</button>
      </>}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <FormField label="Job" required wide>
          <input className={FIELD} value={form.title} maxLength={80} onChange={set('title')} placeholder="Gate steward" />
        </FormField>
        <FormField label="Day" optional>
          <Dropdown block variant="input" value={form.job_date} ariaLabel="Day"
            options={[{ value: '', label: 'Any day' }, ...[...new Set([...days, form.job_date].filter(Boolean))].sort().map((d) => ({ value: d, label: fmtDay(d) }))]}
            onSelect={(o) => setForm((f) => ({ ...f, job_date: o.value }))} />
        </FormField>
        <FormField label="People needed" required>
          <input type="number" inputMode="numeric" min={1} max={200} className={FIELD} value={form.people_needed} onChange={set('people_needed')} />
        </FormField>
        <FormField label="Starts" optional>
          <input type="time" className={FIELD} value={form.starts_at} onChange={set('starts_at')} />
        </FormField>
        <FormField label="Finishes" optional>
          <input type="time" className={FIELD} value={form.ends_at} onChange={set('ends_at')} />
        </FormField>
        <FormField label="Thank-you" optional hint="What helpers get, shown on the volunteer page." wide>
          <input className={FIELD} value={form.reward} maxLength={160} onChange={set('reward')} placeholder="Free lunch and $20 EQMedia photo credit" />
        </FormField>
        <FormField label="Note" optional hint="What to bring, where to meet." wide>
          <input className={FIELD} value={form.note} maxLength={300} onChange={set('note')} placeholder="Meet at the secretary's tent, wear sturdy boots" />
        </FormField>
        <Note err={err} />
      </form>
    </Modal>
  );
}
