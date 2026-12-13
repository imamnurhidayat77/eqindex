'use client';
// The show's one volunteer list (migration 169): everyone who signed up for
// a job and the EQMedia crew, each person once. Crew members can be given
// EQMedia credit from the EQMedia organiser console; a sign-up with an
// EQIndex account can be put on the crew from here.
import { useEffect, useState } from 'react';
import { CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { Note } from './bits';

const ACTION = 'text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer disabled:cursor-default disabled:opacity-60';
const CHIP = 'inline-flex whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-semibold';

export default function VolunteerList({ base, canManage, reloadKey }) {
  const call = useAdminApi();
  const [people, setPeople] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const load = async () => {
    try { setPeople(await call(`${base}/volunteers`)); }
    catch (e) { setPeople([]); setMsg({ err: e.message }); }
  };
  useEffect(() => { load(); }, [base, reloadKey]);

  async function addToCrew(p) {
    setBusy(p.key); setMsg({});
    try {
      await call(`${base}/volunteers/${p.jobs[0].signup_id}/crew`, { method: 'POST' });
      setPeople((ps) => ps.map((x) => (x.key === p.key ? { ...x, on_crew: true } : x)));
      setMsg({ ok: `${p.name} is on the EQMedia crew. You can share EQMedia credit with them there.` });
    } catch (e) { setMsg({ err: e.message }); }
    setBusy('');
  }

  return (
    <div className={`${CARD} mt-6`}>
      <h3 className="text-[16px] font-semibold text-white">Everyone helping</h3>
      <p className="mt-1 max-w-2xl text-[13px] text-muted">One list for the show: people who signed up for a job and your EQMedia crew. The same list shows in the EQMedia organiser console.</p>
      {!people ? <p className="mt-4 text-[13px] text-muted">Loading…</p> : (
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {!people.length && <li className="py-4 text-[14px] text-muted">Nobody yet. People appear here when they sign up on the volunteer page or join your EQMedia crew.</li>}
          {people.map((p) => (
            <li key={p.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
              <span className="min-w-0 flex-1 basis-60">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{p.name}</span>
                  {p.on_crew && <span className={`${CHIP} border-gold/60 text-gold`}>EQMedia crew</span>}
                  {!p.user_id && <span className={`${CHIP} border-line text-faint`}>No account</span>}
                </span>
                <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
                  <a className="underline decoration-line underline-offset-4" href={`mailto:${p.email}`}>{p.email}</a>
                  {p.phone && <> · <a className="underline decoration-line underline-offset-4" href={`tel:${p.phone.replace(/\s/g, '')}`}>{p.phone}</a></>}
                </span>
                <span className="block text-[12px] text-faint [overflow-wrap:anywhere]">
                  {p.jobs.length ? p.jobs.map((j) => j.title).join(' · ') : p.note || 'EQMedia crew, no job picked'}
                </span>
              </span>
              {canManage && p.user_id && !p.on_crew && p.jobs.length > 0 && (
                <button type="button" className={`${ACTION} shrink-0`} disabled={busy === p.key} onClick={() => addToCrew(p)}>
                  {busy === p.key ? 'Adding…' : 'Add to EQMedia crew'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3"><Note {...msg} /></div>
    </div>
  );
}
