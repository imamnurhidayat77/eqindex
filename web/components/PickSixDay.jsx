'use client';
// One PIX6 day (Charles 2026-12-10): the six featured classes with the
// player's picks, and the daily leaderboard. Taps change the lineup at once
// (local state); Save and Submit go to the API, which has the final say.
// Refreshes while the tab is open so locks, Dark Horses and results appear
// without a reload; a lineup being edited is never overwritten by a refresh.
// `source` swaps the API for another backend (the PIX6 demo plays in the browser).
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { API } from '../lib/api';
import { H1, BTN, BTN_PRIMARY, badge, BADGE } from '../lib/tokens';
import { fmtDay } from '../lib/dates';
import { PICKS, STATUS_LABEL, blockedReason, togglePick, submitProblems, enteredCount, rankText, ordinal } from '../lib/pick-six.mjs';

const REFRESH_MS = 20000;
const STATUS_BADGE = { open: BADGE.gold, locked: BADGE.blue, scored: BADGE.green, cancelled: BADGE.gray };
const PANEL = 'rounded-2xl border border-line bg-card';
const EASE = 'ease-[cubic-bezier(0.23,1,0.32,1)]';

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || `Failed (${res.status})`), { status: res.status });
  return j.data;
}

const apiSource = (eventId, date) => ({
  load: () => api(`/pick-six/days/${eventId}/${date}`),
  save: (classId, body) => api(`/pick-six/classes/${classId}/entry`, { method: 'PUT', body: JSON.stringify(body) }),
});

export default function PickSixDay({ source: given = null, banner = null }) {
  const { eventId, date } = useParams();
  const source = useMemo(() => given || apiSource(eventId, date), [given, eventId, date]);
  const [view, setView] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('picks');
  const [open, setOpen] = useState(null);
  // Lineups being edited, per class: { picks, white_knight }.
  const [drafts, setDrafts] = useState({});

  const load = useCallback(async () => {
    try { setView(await source.load()); setErr(''); }
    catch (e) { setErr(e.status === 404 ? 'missing' : e.message); }
  }, [source]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (err === 'missing') {
    return (
      <main className="max-w-shell mx-auto px-4 md:px-7 py-8">
        <h1 className={H1}>Game day not found</h1>
        <p className="text-[15px] text-muted">This game day is not open. <Link className="text-body underline underline-offset-4" href="/picks">See game days</Link></p>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="max-w-shell mx-auto px-4 md:px-7 py-8" aria-busy="true">
        {err ? <p role="alert" className="text-[13px] text-blood">{err}</p> : (
          <div className="animate-pulse motion-reduce:animate-none">
            <div className="h-3 w-40 bg-card2" /><div className="mt-4 h-9 w-80 max-w-full bg-card2" />
            <div className="mt-8 space-y-3">{[0, 1, 2].map((i) => <div key={i} className={`h-20 ${PANEL}`} />)}</div>
          </div>
        )}
      </main>
    );
  }

  const entered = enteredCount(view.classes);
  const me = view.leaderboard.find((r) => r.me);
  const setDraft = (id, d) => setDrafts((all) => ({ ...all, [id]: d }));
  const clearDraft = (id) => setDrafts(({ [id]: _gone, ...rest }) => rest);

  return (
    <main className="max-w-shell mx-auto flex flex-col gap-6 px-4 md:px-7 py-8">
      <div>
        <p className="eyebrow"><Link href="/picks" className="no-underline text-muted hover:text-white">PIX6</Link> · {fmtDay(view.date)}{view.event.venue ? ` · ${view.event.venue}` : ''}</p>
        <h1 className={`${H1} mt-3 [overflow-wrap:anywhere]`}>{view.event.name}</h1>
        <p className="text-[15px] text-muted">Pick five. Name your White Knight. Draw your Dark Horse.</p>
      </div>
      {banner}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className={`${PANEL} px-5 py-4`}>
          <p className="eyebrow">Your day</p>
          {view.signed_in ? (
            <>
              <p className="mt-2 text-[15px] text-white"><span className="font-display text-[26px] font-semibold tabular-nums">{entered}</span> of {view.classes.length} classes entered</p>
              <div className="mt-3 grid grid-cols-6 gap-1" aria-hidden="true">
                {view.classes.map((c) => <span key={c.id} className={`h-1.5 rounded-full ${c.mine?.submitted ? 'bg-gold' : 'bg-line'}`} />)}
              </div>
            </>
          ) : (
            <p className="mt-2 text-[14px] text-muted">Free to play. <Link href={`/login?next=${encodeURIComponent(`/picks/${eventId}/${date}`)}`} className="text-body underline underline-offset-4">Log in</Link> to pick your horses.</p>
          )}
        </div>
        <div className={`${PANEL} px-5 py-4`}>
          <p className="eyebrow">{view.final ? 'Final standings' : 'Leaderboard'}</p>
          {me ? (
            <p className="mt-2 text-[15px] text-white"><span className="font-display text-[26px] font-semibold tabular-nums text-gold">{me.total}</span> points · {ordinal(me.rank)}{me.shared ? ' (shared)' : ''} of {view.leaderboard.length}</p>
          ) : <p className="mt-2 text-[14px] text-muted">{view.leaderboard.length ? `${view.leaderboard.length} players so far` : 'Standings appear once the first class starts.'}</p>}
          <p className="mt-2 text-[12px] text-faint">{view.final ? 'Every class has its official result.' : 'Updates as official results arrive.'}</p>
        </div>
      </div>

      <div role="tablist" aria-label="PIX6" className="flex gap-6 border-b border-line">
        {[['picks', 'My picks'], ['board', `Leaderboard${view.leaderboard.length ? ` (${view.leaderboard.length})` : ''}`]].map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px cursor-pointer border-b-2 px-1 pb-3 text-[14px] font-medium transition-colors duration-150 ${tab === k ? 'border-white text-white' : 'border-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>

      {tab === 'picks' && (
        <ul className="flex flex-col gap-3">
          {view.classes.map((c) => (
            <ClassCard key={c.id} c={c} signedIn={view.signed_in} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)}
              draft={drafts[c.id]} setDraft={(d) => setDraft(c.id, d)} clearDraft={() => clearDraft(c.id)}
              onSaved={(mine) => setView((v) => ({ ...v, classes: v.classes.map((x) => (x.id === c.id ? { ...x, mine } : x)) }))}
              save={source.save} reload={load} />
          ))}
        </ul>
      )}
      {tab === 'board' && <Leaderboard view={view} />}
    </main>
  );
}

function summary(c) {
  const m = c.mine;
  if (c.status === 'cancelled') return 'Cancelled, scores 0 for everyone';
  if (c.status === 'open') {
    if (!m) return 'Not entered yet';
    return m.submitted ? 'Submitted, you can change it until the class starts' : `Draft, ${m.picks.length} of ${PICKS} picked`;
  }
  if (!m?.final) return m && !m.submitted ? 'Not submitted in time' : 'Not entered';
  return c.status === 'scored' ? `${m.final.points} points` : 'Picks locked, waiting for the official result';
}

function ClassCard({ c, signedIn, open, onToggle, draft, setDraft, clearDraft, onSaved, save, reload }) {
  const bodyId = `class-${c.id}`;
  return (
    <li className={PANEL}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}
        className="flex w-full cursor-pointer items-center gap-4 px-4 py-4 text-left">
        <span className="w-12 shrink-0 font-display text-[18px] font-semibold tabular-nums text-white">{c.starts_at || '—'}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{c.class_no ? `${c.class_no}. ` : ''}{c.name}</span>
          <span className="block text-[13px] text-muted">{summary(c)}{draft ? ' · unsaved changes' : ''}</span>
          {c.sponsor_name && <span className="block text-[12px] text-faint">presented by {c.sponsor_name}</span>}
        </span>
        <span className={badge(STATUS_BADGE[c.status])}>{STATUS_LABEL[c.status]}</span>
        <span aria-hidden="true" className={`text-muted transition-transform duration-200 ${EASE} ${open ? 'rotate-90' : ''}`}>›</span>
      </button>
      {open && (
        <div id={bodyId} className="border-t border-line px-4 py-4">
          {c.status === 'open' && <Picker c={c} signedIn={signedIn} draft={draft} setDraft={setDraft} clearDraft={clearDraft} onSaved={onSaved} send={save} reload={reload} />}
          {c.status === 'cancelled' && <p className="text-[14px] text-muted">The organiser cancelled this class for PIX6. It counts 0 for every player.</p>}
          {(c.status === 'locked' || c.status === 'scored') && (c.mine?.final ? <FinalLineup final={c.mine.final} scored={c.status === 'scored'} /> : (
            <p className="text-[14px] text-muted">{c.mine && !c.mine.submitted ? 'Your draft was not submitted before the class started, so it does not count.' : 'You did not enter this class.'}</p>
          ))}
        </div>
      )}
    </li>
  );
}

function Picker({ c, signedIn, draft, setDraft, clearDraft, onSaved, send, reload }) {
  const saved = { picks: c.mine?.picks || [], white_knight: c.mine?.white_knight || null };
  const state = draft || saved;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const here = usePathname();
  const problems = submitProblems(state, c.starters);
  const byId = new Map(c.starters.map((s) => [s.id, s]));
  const scratchedPicks = state.picks.filter((id) => byId.get(id)?.scratched);

  const change = (next) => { setDraft(next); setMsg({}); };
  async function save(submit) {
    setBusy(submit ? 'submit' : 'draft'); setMsg({});
    try {
      const out = await send(c.id, { ...state, submit });
      onSaved({ picks: state.picks, white_knight: state.white_knight, submitted: submit, final: null });
      clearDraft();
      setMsg({ ok: submit ? 'Picks submitted. You can change them until the class starts.' : 'Draft saved. Submit it before the class starts to play.' });
      if (out?.reload) reload();
    } catch (e) {
      setMsg({ err: e.message });
      if (e.status === 409) reload();
    }
    setBusy('');
  }

  if (!signedIn) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[14px] text-muted">Log in to pick your horses. It is free.</p>
        <Link href={`/login?next=${encodeURIComponent(here)}`} className={`${BTN_PRIMARY} inline-flex h-10 items-center px-5 text-[14px] no-underline`}>Log in to play</Link>
      </div>
    );
  }
  if (!c.starters.length) return <p className="text-[14px] text-muted">The start list for this class is not out yet. Check back soon.</p>;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[14px] text-white"><span className="tabular-nums">{state.picks.length}</span> of {PICKS} picked{state.white_knight ? ` · White Knight: ${byId.get(state.white_knight)?.horse_name || ''}` : ''}</p>
        <p className="text-[12px] text-muted">Tap a horse to pick it, then the crown for your White Knight.</p>
      </div>
      {scratchedPicks.length > 0 && (
        <p role="alert" className="mt-3 rounded-lg border border-ember/40 bg-emberbg px-3 py-2 text-[13px] text-white">
          {scratchedPicks.map((id) => byId.get(id).horse_name).join(', ')} {scratchedPicks.length === 1 ? 'has' : 'have'} been scratched. Pick a replacement, or one is drawn for you at random when the class starts.
        </p>
      )}
      <ul className="mt-3 divide-y divide-rowline overflow-hidden rounded-xl border border-line" aria-label={`Starters in ${c.name}`}>
        {c.starters.map((s) => {
          const picked = state.picks.includes(s.id);
          const wk = state.white_knight === s.id;
          const blocked = blockedReason(s, state.picks, c.starters);
          return (
            <li key={s.id} className={`flex items-center gap-2 transition-colors duration-150 ${picked ? 'bg-goldbg/40' : ''}`}>
              <button type="button" aria-pressed={picked} disabled={!!blocked || !!busy}
                onClick={() => change(togglePick(state, s, c.starters))}
                className="flex min-h-[56px] min-w-0 flex-1 cursor-pointer touch-manipulation select-none items-center gap-3 px-3 py-2 text-left disabled:cursor-not-allowed">
                <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[12px] transition-colors duration-150 ${picked ? 'border-gold bg-gold text-black' : 'border-line'}`}>{picked ? '✓' : ''}</span>
                <span className="min-w-0">
                  <span className={`block text-[15px] font-semibold [overflow-wrap:anywhere] ${blocked && !picked ? 'text-faint' : 'text-white'}`}>{s.horse_name}</span>
                  <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{s.rider_name}{blocked ? ` · ${blocked}` : ''}{picked && s.scratched ? ' · Scratched' : ''}</span>
                </span>
              </button>
              {picked && (
                <button type="button" aria-pressed={wk} disabled={!!busy} onClick={() => change({ ...state, white_knight: wk ? null : s.id })}
                  aria-label={wk ? `${s.horse_name} is your White Knight` : `Make ${s.horse_name} your White Knight`}
                  className={`mr-2 inline-flex h-9 shrink-0 cursor-pointer touch-manipulation select-none items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-[color,background-color,border-color,transform] duration-150 ${EASE} active:scale-[0.97] motion-reduce:active:scale-100 ${wk ? 'border-gold bg-gold text-black' : 'border-line text-muted hover:text-white'}`}>
                  <span aria-hidden="true">♛</span>{wk ? 'White Knight' : 'Crown'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-0 -mx-4 mt-4 flex flex-wrap items-center gap-3 border-t border-line bg-card px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <button type="button" className={`${BTN_PRIMARY} h-11 px-5 text-[14px]`} disabled={!!busy || problems.length > 0 || (c.mine?.submitted && !draft)} onClick={() => save(true)}>
          {busy === 'submit' ? 'Submitting…' : c.mine?.submitted ? 'Update picks' : 'Submit picks'}
        </button>
        {!c.mine?.submitted && (
          <button type="button" className={`${BTN} h-11 text-[14px]`} disabled={!!busy || !state.picks.length} onClick={() => save(false)}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
        )}
        {draft && !busy && <button type="button" className="text-[13px] text-muted hover:text-white cursor-pointer" onClick={() => { clearDraft(); setMsg({}); }}>Undo changes</button>}
        <span className="basis-full text-[13px]" aria-live="polite">
          {msg.err ? <span role="alert" className="text-blood">{msg.err}</span>
            : msg.ok ? <span className="text-moss">{msg.ok}</span>
              : problems.length ? <span className="text-muted">{problems[0]}</span> : null}
        </span>
      </div>
    </div>
  );
}

function Tag({ h }) {
  if (h.white_knight) return <span className={badge(BADGE.goldfill)}>♛ White Knight</span>;
  if (h.dark_horse) return <span className={badge('border border-white/30 text-white')}>Dark Horse</span>;
  return null;
}

function FinalLineup({ final, scored }) {
  return (
    <div>
      <ul className="divide-y divide-rowline overflow-hidden rounded-xl border border-line">
        {final.horses.map((h, i) => (
          <li key={`${h.entry_id || 'empty'}-${i}`} className={`flex items-center gap-3 px-3 py-3 ${h.dark_horse ? 'bg-card2' : ''}`}>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{h.horse_name || 'No horse available'}</span>
                <Tag h={h} />
              </span>
              <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">
                {h.rider_name || 'Empty slot, scores 0'}
                {h.replaced ? ` · drawn to replace ${h.replaced.horse_name || 'a scratched horse'}` : ''}
              </span>
            </span>
            {scored && (
              <span className="shrink-0 text-right">
                <span className="block text-[13px] text-muted">{h.place ? ordinal(h.place) : 'Unplaced'}</span>
                <span className="block font-display text-[17px] font-semibold tabular-nums text-white">{h.points}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[14px] text-white">
        {scored ? <>Class score <span className="font-display text-[20px] font-semibold tabular-nums text-gold">{final.points}</span></> : 'Points appear when the officials sign off the result.'}
      </p>
    </div>
  );
}

function Leaderboard({ view }) {
  const [openRow, setOpenRow] = useState(null);
  if (!view.leaderboard.length) {
    return (
      <div className={`${PANEL} px-6 py-10 text-center`}>
        <p className="font-display text-[18px] font-semibold text-white">No standings yet</p>
        <p className="mx-auto mt-2 max-w-[50ch] text-[14px] text-muted">Players' picks stay hidden until a class starts. The board fills in from there and updates as official results arrive.</p>
      </div>
    );
  }
  const classes = view.classes;
  return (
    <div className={PANEL}>
      <div className="hidden items-center gap-3 border-b border-line px-4 py-2.5 text-[12px] text-muted sm:flex">
        <span className="w-10">Place</span><span className="flex-1">Player</span>
        {classes.map((c, i) => <span key={c.id} className="w-9 text-center" title={c.name}>C{i + 1}</span>)}
        <span className="w-14 text-right">Total</span>
      </div>
      <ol className="divide-y divide-rowline">
        {view.leaderboard.map((r, idx) => {
          const key = `${r.name}-${idx}`;
          const isOpen = openRow === key;
          return (
            <li key={key} className={r.me ? 'bg-goldbg/30' : ''}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpenRow(isOpen ? null : key)}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left">
                <span className="w-10 font-display text-[17px] font-semibold tabular-nums text-white">{rankText(r)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] text-white [overflow-wrap:anywhere]">{r.name}{r.me ? ' (you)' : ''}</span>
                  <span className="block text-[12px] text-muted">{r.firsts} {r.firsts === 1 ? 'winner' : 'winners'} · {r.seconds} {r.seconds === 1 ? 'second' : 'seconds'}</span>
                </span>
                {classes.map((c) => {
                  const cl = r.classes[c.id];
                  return <span key={c.id} className="hidden w-9 text-center text-[13px] tabular-nums text-body sm:inline">{cl ? (cl.counted ? cl.points : <span title="Waiting for the official result">…</span>) : '–'}</span>;
                })}
                <span className="w-14 text-right font-display text-[18px] font-semibold tabular-nums text-white">{r.total}</span>
              </button>
              {isOpen && (
                <ul className="space-y-2 px-4 pb-4 sm:pl-[68px]">
                  {classes.map((c, i) => {
                    const cl = r.classes[c.id];
                    const wk = cl?.horses.find((h) => h.white_knight);
                    const dh = cl?.horses.find((h) => h.dark_horse);
                    return (
                      <li key={c.id} className="text-[13px] text-muted">
                        <span className="text-white">C{i + 1} {c.name}</span>
                        {cl ? <> · ♛ {wk?.horse_name || 'none'} · Dark Horse {dh?.horse_name || 'none'}{cl.counted ? ` · ${cl.points} pts` : ' · waiting for result'}</>
                          : c.status === 'open' ? ' · picks hidden until the class starts' : ' · not entered'}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <p className="border-t border-line px-4 py-3 text-[12px] text-faint">Ties go to the most winners picked, then the most seconds. “=” marks a shared placing. Dark Horse counts toward ties too.</p>
    </div>
  );
}
