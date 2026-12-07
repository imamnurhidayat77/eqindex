'use client';
// Admin > Live shows: oversight only. Organisers build and run their shows in
// /organizer; here an admin sees every show with console activity, its state,
// opens its console (admins may step in there), and can hide a show.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, H2, LINK, SUB, TABLE, TABLEWRAP, TD, TH } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { fmtRange } from '../../lib/dates';
import { StateTag } from '../organizer/bits';
import Switch from '../Switch';

const FILTERS = [['all', 'All'], ['live', 'Running now'], ['upcoming', 'Upcoming'], ['draft', 'Draft'], ['past', 'Past']];

export default function AdminLiveShows() {
  const call = useAdminApi();
  const [shows, setShows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const load = () => call('/admin/live/shows').then(setShows).catch((e) => { setMsg({ err: e.message }); setShows([]); });
  useEffect(() => { load(); }, []);

  const today = new Date().toISOString().slice(0, 10);
  const pick = {
    all: () => true,
    live: (s) => s.live_classes > 0,
    upcoming: (s) => s.date_end >= today && s.state === 'published',
    draft: (s) => s.state === 'draft',
    past: (s) => s.date_end < today || s.state === 'closed',
  };
  const shown = (shows || []).filter(pick[filter]);

  // Flips at once, saves behind; back to the old value if the save fails.
  async function flipVisible(s) {
    const next = s.is_active === false;
    setBusy(s.id); setMsg({});
    setShows((list) => list.map((x) => (x.id === s.id ? { ...x, is_active: next } : x)));
    try {
      await call(`/admin/events/${s.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: next }) });
      setMsg({ ok: next ? `${s.name} is visible again.` : `${s.name} is hidden from the public site.` });
    } catch (e) {
      setShows((list) => list.map((x) => (x.id === s.id ? { ...x, is_active: !next } : x)));
      setMsg({ err: e.message });
    }
    setBusy('');
  }

  return (
    <>
      <h1 className={H1}>Live shows</h1>
      <p className={SUB}>
        Every show run in the organiser console. Organisers build the programme, take entries and score in
        {' '}<Link className={LINK} href="/organizer">the organiser console</Link>. Open a show to watch it or step in.
        Hiding a show takes it off the public site (entries, live page and results).
      </p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter shows">
        {FILTERS.map(([k, label]) => {
          const n = (shows || []).filter(pick[k]).length;
          return (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`h-9 border px-3 text-[13px] transition-colors duration-150 ${filter === k ? 'border-white text-white' : 'border-line text-muted hover:text-white'}`}>
              {label} <span className="tabular-nums text-faint">{shows ? n : ''}</span>
            </button>
          );
        })}
      </div>
      {(msg.err || msg.ok) && <p role={msg.err ? 'alert' : 'status'} className={`mb-4 text-[13px] ${msg.err ? 'text-blood' : 'text-moss'}`}>{msg.err || msg.ok}</p>}
      <section className={CARD}>
        <h2 className={`${H2} sr-only`}>Shows</h2>
        <div className={TABLEWRAP}>
          <table className={`${TABLE} min-w-[860px]`}>
            <thead>
              <tr>
                <th className={TH}>Show</th><th className={TH}>Organiser</th><th className={TH}>State</th>
                <th className={`${TH} text-right`}>Classes</th><th className={`${TH} text-right`}>Paid entries</th>
                <th className={`${TH} text-center`}>Public</th><th className={TH}><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {shows === null && <tr><td colSpan={7} className={EMPTY}>Loading…</td></tr>}
              {shows && !shown.length && <tr><td colSpan={7} className={EMPTY}>No shows here.</td></tr>}
              {shown.map((s) => (
                <tr key={s.id}>
                  <td className={TD}>
                    <Link href={`/organizer/shows/${s.id}`} className="font-semibold text-body underline decoration-line underline-offset-4 hover:decoration-muted [overflow-wrap:anywhere]">{s.name}</Link>
                    <span className="block text-[12px] text-faint">{fmtRange(s.date_start, s.date_end)}{s.venue ? ` · ${s.venue}` : ''}</span>
                  </td>
                  <td className={`${TD} text-muted [overflow-wrap:anywhere]`}>{s.organizer_name || <span className="text-faint">Not linked</span>}</td>
                  <td className={TD}><StateTag state={s.state} live={s.live_classes > 0} /></td>
                  <td className={`${TD} text-right tabular-nums`}>{s.classes}</td>
                  <td className={`${TD} text-right tabular-nums`}>{s.paid_entries}</td>
                  <td className={`${TD} text-center`}>
                    {s.state === 'draft'
                      ? <span className="text-[12px] text-faint" title="A draft goes public when its organiser publishes it">Not yet</span>
                      : <Switch size="sm" on={s.is_active !== false} onFlip={() => { if (busy !== s.id) flipVisible(s); }} label={`Show ${s.name} on the public site`} />}
                  </td>
                  <td className={`${TD} whitespace-nowrap text-right`}>
                    <Link href={`/organizer/shows/${s.id}`} className={LINK}>Open console</Link>
                    <span className="mx-2 text-faint">·</span>
                    <Link href={`/enter/${s.id}`} className={LINK} target="_blank">Entry page</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
