'use client';
// Follow riders and horses on the live pages (Equipe-style "follow"):
// a star next to each name, and a Following panel on /live with their
// starts today and this week. While the page is open it can notify when a
// followed rider is up soon, on course, or has a result.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { API } from '../lib/api';
import { CARD } from '../lib/tokens';
import { fmtDay } from '../lib/dates';
import { FOLLOW_EVENT, MAX_FOLLOW, followAlerts, followQuery, isFollowing, readFollows, toggleFollow } from '../lib/follow.mjs';
import { Score } from './LiveBits';
import { hrefFor } from '../lib/products';
import Combobox from './Combobox';
import { useNameLookup } from './useNameLookup';

const POLL_MS = 30000;
const NOTIFY_KEY = 'eq-follow-notify';

export function useFollows() {
  const [list, setList] = useState([]);
  useEffect(() => {
    const sync = () => setList(readFollows());
    sync();
    window.addEventListener(FOLLOW_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(FOLLOW_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  return list;
}

export function FollowStar({ kind = 'rider', name }) {
  const list = useFollows();
  const on = isFollowing(list, kind, name);
  return (
    <button type="button" aria-pressed={on} onClick={(e) => { e.preventDefault(); toggleFollow(kind, name); }}
      title={on ? `Stop following ${name}` : `Follow ${name}`} aria-label={on ? `Stop following ${name}` : `Follow ${name}`}
      className={`ml-1.5 inline-flex size-6 items-center justify-center align-[-3px] text-[15px] leading-none cursor-pointer transition-[color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.9] motion-reduce:active:scale-100 ${on ? 'text-white' : 'text-faint hover:text-white'}`}>
      {on ? '★' : '☆'}
    </button>
  );
}

// Name box for the Following form: riders or horses in this week's start
// lists first, then EQIndex names. Picking a name follows it at once; any
// other name can still be typed and followed with the button.
function NameSearch({ kind, value, onChange, onPick }) {
  const live = useNameLookup(kind, value, '/live/names');
  const known = useNameLookup(kind, value);
  const label = kind === 'rider' ? 'Rider name' : 'Horse name';
  return (
    <Combobox value={value} onChange={onChange} onSelect={(o) => onPick(o.label)} ariaLabel={label} placeholder={`Search ${kind === 'rider' ? 'riders' : 'horses'}`}
      maxLength={120} className="min-w-[10rem] flex-1" inputClassName="!rounded-none !bg-transparent !text-[16px] sm:!text-[13px]"
      pinned={live.length ? { title: 'In start lists this week', options: live } : undefined}
      options={known} restTitle="EQIndex" />
  );
}

function stateText(s) {
  if (s.on_course) return <span className="font-semibold text-white">On course</span>;
  if (s.state === 'scratched') return <span className="text-faint">Scratched</span>;
  if (s.r1) return <span className="text-white">{s.hc ? 'HC · ' : s.place ? `${s.place}${s.place === 1 ? 'st' : s.place === 2 ? 'nd' : s.place === 3 ? 'rd' : 'th'} · ` : ''}<Score s={s.r2 || s.r1} /></span>;
  if (s.on_deck) return <span className="text-ember">Up soon{s.est_time ? ` · ~${s.est_time}` : ''}</span>;
  return <span className="tabular-nums text-muted">{s.est_time ? `~${s.est_time}` : 'Time to come'}</span>;
}

export function FollowingPanel() {
  const list = useFollows();
  const [starts, setStarts] = useState(null);
  const [kind, setKind] = useState('rider');
  const [name, setName] = useState('');
  const [notify, setNotify] = useState(false);
  const prev = useRef(null);
  const told = useRef(new Set());

  useEffect(() => { setNotify(localStorage.getItem(NOTIFY_KEY) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted'); }, []);

  const q = followQuery(list);
  useEffect(() => {
    if (!list.length) { setStarts([]); prev.current = null; return undefined; }
    let gone = false;
    const load = () => fetch(`${API}/live/follow?${q}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (gone || !j) return;
      if (notify && prev.current) {
        for (const a of followAlerts(prev.current, j.data)) {
          if (told.current.has(a.id)) continue;
          told.current.add(a.id);
          try { new Notification(a.title, { body: a.body, tag: a.id }); } catch { /* not allowed here */ }
        }
      }
      prev.current = j.data;
      setStarts(j.data);
    }).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible' || notify) load(); }, POLL_MS);
    return () => { gone = true; clearInterval(t); };
  }, [q, notify]);

  async function askNotify() {
    if (notify) { localStorage.removeItem(NOTIFY_KEY); setNotify(false); return; }
    if (typeof Notification === 'undefined') return;
    const p = await Notification.requestPermission();
    if (p === 'granted') { localStorage.setItem(NOTIFY_KEY, '1'); setNotify(true); }
  }
  function follow(n) {
    if (n.trim().length < 2) return;
    if (!isFollowing(list, kind, n)) toggleFollow(kind, n);
    setName('');
  }
  function add(e) { e.preventDefault(); follow(name); }

  return (
    <section className={CARD} aria-labelledby="following-h">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="following-h" className="font-display text-[16px] font-semibold tracking-tight">Following</h2>
          <p className="text-[13px] text-muted">
            {list.length ? 'Their starts this week, live.' : 'Tap ☆ next to a rider on a live class, or add a rider or horse here.'} Saved in this browser.
          </p>
        </div>
        {list.length > 0 && typeof window !== 'undefined' && 'Notification' in window && (
          <button type="button" onClick={askNotify} aria-pressed={notify}
            className={`h-9 border px-3 text-[13px] cursor-pointer transition-colors duration-150 ease-out ${notify ? 'border-white text-white' : 'border-line text-muted hover:text-white'}`}>
            {notify ? 'Notifying while open' : 'Notify me'}
          </button>
        )}
      </div>

      <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Rider or horse"
          className="h-9 border border-line bg-transparent px-2 text-[16px] text-body sm:text-[13px]">
          <option value="rider">Rider</option><option value="horse">Horse</option>
        </select>
        <NameSearch kind={kind} value={name} onChange={setName} onPick={follow} />
        <button className="h-9 border border-line px-3 text-[13px] text-body hover:text-white cursor-pointer disabled:opacity-50" disabled={name.trim().length < 2 || list.length >= MAX_FOLLOW}>Follow</button>
      </form>

      {list.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Followed">
          {list.map((f) => (
            <li key={`${f.kind}-${f.name}`} className="flex items-center gap-1.5 border border-line py-1 pl-2.5 pr-1 text-[13px]">
              <span className="text-faint">{f.kind === 'horse' ? 'Horse' : 'Rider'}</span> <span className="text-white">{f.name}</span>
              <button type="button" onClick={() => toggleFollow(f.kind, f.name)} aria-label={`Stop following ${f.name}`} className="px-1 text-faint hover:text-white cursor-pointer">×</button>
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 && starts?.length === 0 && <p className="mt-4 text-[13px] text-muted">No live starts for them this week.</p>}
      {starts?.length > 0 && (
        <ul className="mt-4 divide-y divide-rowline">
          {starts.map((s) => (
            <li key={s.entry_id}>
              <Link href={hrefFor(`/live/${s.class_id}`)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-body no-underline hover:text-white">
                <span className="min-w-0">
                  <span className="block [overflow-wrap:anywhere]"><b className="font-semibold">{s.rider_name}</b> <span className="text-muted">· {s.horse_name}</span></span>
                  <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{fmtDay(s.class_date)} · {s.class_name}{s.ring ? ` · ${s.ring}` : ''} · {s.event_name} · no. {s.start_order}</span>
                </span>
                <span className="shrink-0 text-[13px]">{stateText(s)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
