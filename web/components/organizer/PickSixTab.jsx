'use client';
// Pick Six setup (Charles 2026-12-10): per show day, feature six classes for
// the free game, then watch each one lock (automatically when the first rider
// starts, or by hand) and score. Cancelling a class scores it 0 for everyone.
import { useCallback, useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { STATUS_LABEL } from '../../lib/pick-six.mjs';
import { hrefFor } from '../../lib/products';
import { useConfirm } from '../useConfirm';
import { Note, SECTION_TITLE } from './bits';

const STATUS_TONE = { open: 'text-gold', locked: 'text-white', scored: 'text-moss', cancelled: 'text-faint' };
const CHECK = 'h-4 w-4 shrink-0 cursor-pointer accent-[#FFD700] disabled:cursor-not-allowed';

export default function PickSixTab({ showId }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try { setData(await call(`${live.api}/shows/${showId}/pick-six`)); setErr(''); }
    catch (e) { setErr(e.message); }
  }, [showId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return err ? <Note err={err} /> : <p className="text-[14px] text-muted" aria-busy="true">Loading Pick Six…</p>;
  return (
    <>
      <section className={CARD}>
        <p className="eyebrow">Free game for spectators and riders</p>
        <h2 className={`${SECTION_TITLE} mt-2`}>Pick Six</h2>
        <p className="mt-2 max-w-[70ch] text-[14px] text-body">
          Feature {data.classes_per_day} classes per day. Players pick five horses per class and name a White Knight for double points.
          A class locks when its first rider starts (or when you lock it), then every player gets a random Dark Horse.
          Points come from the official results: 10, 8, 6, 4, 2, 1 for 1st to 6th.
        </p>
      </section>
      {data.days.length === 0 && <p className="text-[14px] text-muted">Add classes in Build first. Each show day can then feature six of them.</p>}
      {data.days.map((d) => <DayCard key={d.date} day={d} max={data.classes_per_day} showId={showId} reload={load} />)}
      {err && <Note err={err} />}
    </>
  );
}

function DayCard({ day, max, showId, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const saved = day.classes.filter((c) => c.featured).map((c) => c.id);
  const [chosen, setChosen] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({});
  const savedKey = saved.join(',');
  useEffect(() => { setChosen(savedKey ? savedKey.split(',') : []); }, [savedKey]);
  const dirty = [...chosen].sort().join(',') !== [...saved].sort().join(',');
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= max ? c : [...c, id]));
  const losing = day.classes.filter((c) => saved.includes(c.id) && !chosen.includes(c.id) && (c.players || c.drafts));
  const [confirm, confirmDialog] = useConfirm();

  async function save() {
    if (losing.length && !(await confirm({
      title: 'Remove featured classes with picks?',
      body: `${losing.map((c) => c.name).join(', ')} already ${losing.length === 1 ? 'has' : 'have'} player picks. Removing deletes them.`,
      confirmLabel: 'Remove and save',
    }))) return;
    setBusy(true); setNote({});
    try {
      await call(`${live.api}/shows/${showId}/pick-six/days/${day.date}`, { method: 'PUT', body: JSON.stringify({ class_ids: chosen }) });
      await reload();
      setNote({ ok: chosen.length === max ? 'Saved. This day is open for players.' : `Saved. Pick ${max - chosen.length} more to open the game.` });
    } catch (e) { setNote({ err: e.message }); }
    setBusy(false);
  }

  const ready = day.featured === max;
  const publicHref = hrefFor(`/pick-six/${showId}/${day.date}`);
  return (
    <section className={CARD} aria-labelledby={`ps-${day.date}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={`ps-${day.date}`} className="text-[16px] font-semibold text-white">{fmtDay(day.date)}</h3>
          <p className="mt-1 text-[13px] text-muted">
            {chosen.length} of {max} classes featured{ready ? (day.final ? ' · Final' : ' · Open for players') : ''}
          </p>
        </div>
        {ready && <a href={publicHref} target="_blank" rel="noopener noreferrer" className={`${BTN} inline-flex h-9 items-center text-[13px] no-underline`}>Game page ↗</a>}
      </div>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {day.classes.map((c) => {
          const on = chosen.includes(c.id);
          const fixed = !!c.locked_at && saved.includes(c.id);
          const full = !on && chosen.length >= max;
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input type="checkbox" className={CHECK} checked={on} disabled={fixed || full || busy} onChange={() => toggle(c.id)}
                  aria-describedby={fixed ? `fixed-${c.id}` : undefined} />
                <span className="w-12 shrink-0 text-[13px] tabular-nums text-muted">{c.starts_at || '—'}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] text-white [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</span>
                  <span className="block text-[12px] text-muted">
                    {[c.ring, `${c.starters} starters`, c.featured ? `${c.players} ${c.players === 1 ? 'player' : 'players'}` : null].filter(Boolean).join(' · ')}
                    {fixed && <span id={`fixed-${c.id}`}> · locked, stays featured</span>}
                  </span>
                </span>
              </label>
              {c.featured && <ClassActions c={c} reload={reload} />}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} onClick={save} disabled={!dirty || busy}>
          {busy ? 'Saving…' : 'Save featured classes'}
        </button>
        {dirty && !busy && <button type="button" className={`${BTN} h-10 text-[13px]`} onClick={() => setChosen(saved)}>Undo changes</button>}
        <Note ok={note.ok} err={note.err} />
      </div>
      {confirmDialog}
    </section>
  );
}

// Status, manual lock and cancel for one featured class.
function ClassActions({ c, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function act(kind) {
    const ask = kind === 'lock'
      ? { title: `Lock ${c.name} now?`, body: 'Picks close and every player gets their Dark Horse. This cannot be undone.', confirmLabel: 'Lock now', danger: false }
      : c.cancelled_at ? null
        : { title: `Cancel ${c.name} in Pick Six?`, body: 'The class scores 0 for every player. You can restore it later.', confirmLabel: 'Cancel class' };
    if (ask && !(await confirm(ask))) return;
    setBusy(kind); setErr('');
    try {
      const path = kind === 'lock' ? 'lock' : 'cancel';
      const body = kind === 'lock' ? undefined : JSON.stringify({ cancelled: !c.cancelled_at });
      await call(`${live.api}/pick-six/classes/${c.id}/${path}`, { method: 'POST', body });
      await reload();
    } catch (e) { setErr(e.message); }
    setBusy('');
  }
  return (
    <div className="flex items-center gap-3 pl-7 sm:pl-0">
      <span className={`text-[12px] font-semibold uppercase tracking-[0.08em] ${STATUS_TONE[c.game_status]}`}>{STATUS_LABEL[c.game_status]}</span>
      {c.game_status === 'open' && (
        <button type="button" className={`${BTN} h-8 text-[12px]`} disabled={!!busy} onClick={() => act('lock')}>{busy === 'lock' ? 'Locking…' : 'Lock now'}</button>
      )}
      {c.game_status !== 'scored' && (
        <button type="button" className="text-[12px] text-muted hover:text-white cursor-pointer disabled:opacity-50" disabled={!!busy} onClick={() => act('cancel')}>
          {busy === 'cancel' ? 'Saving…' : c.cancelled_at ? 'Restore' : 'Cancel'}
        </button>
      )}
      {err && <span role="alert" className="text-[12px] text-blood">{err}</span>}
      {confirmDialog}
    </div>
  );
}
