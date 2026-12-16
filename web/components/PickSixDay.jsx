'use client';
// One PIX6 day (Charles 2026-12-10): the six featured classes with the
// player's picks, and the day's standings. Redesigned as a phone game screen
// (Imam 2026-12-17 "redesign semua"): compact scoreboard, swipeable class
// strip, a team board you tap to crown or drop a horse, a start list with
// one-tap add and a details sheet, and one big Lock in button in thumb reach.
// Taps change the lineup at once (local state); Save and Lock in go to the
// API, which has the final say. Refreshes while the tab is open so locks,
// Dark Horses and results appear without a reload; a lineup being edited is
// never overwritten by a refresh.
// `source` swaps the API for another backend (the PIX6 demo plays in the browser).
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API } from '../lib/api';
import Pix6Alerts from './Pix6Alerts';
import Pix6Sheet from './Pix6Sheet';
import { onPix6Refresh } from './Pix6Gestures';
import { fmtDay } from '../lib/dates';
import styles from './PickSixDay.module.css';
import ui from './Pix6Ui.module.css';
import { PICKS, STATUS_LABEL, blockedReason, togglePick, submitProblems, enteredCount, rankText, ordinal } from '../lib/pick-six.mjs';
import { dayIsLive, pickHint, shareSummary } from '../lib/pix6-app.mjs';
import { shareScore } from '../lib/pix6-share';
import { readCache, writeCache } from '../lib/pix6-cache.mjs';
import { DEFAULT_DIVS } from '../lib/divisions.mjs';

const REFRESH_MS = 20000;
const STATUS_TONE = {
  open: 'bg-gold/15 text-gold',
  locked: 'bg-[#ff4d6d]/15 text-[#ff8098]',
  scored: 'bg-moss/15 text-moss',
  cancelled: 'bg-white/10 text-muted',
};
const PLACE_TONE = { 1: 'bg-gold text-black', 2: 'bg-[#dfe3ea] text-black', 3: 'bg-[#cd7f32] text-black' };
// Horse form rings (Charles 2026-12-16): clear rate per division, Gold first.
const FORM_RINGS = ['gold', 'silver', 'bronze'].map((key) => DEFAULT_DIVS.find((d) => d.key === key));
const metres = (cm) => `${(cm / 100).toFixed(2)}m`;
const bandText = (d) => (d.max == null ? `${metres(d.min)} and up, plus World Cup` : `${metres(d.min)} to ${metres(d.max)}`);

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || `Failed (${res.status})`), { status: res.status });
  return j.data;
}

const apiSource = (eventId, date) => ({
  key: `/pick-six/days/${eventId}/${date}`,
  load: () => api(`/pick-six/days/${eventId}/${date}`).then((d) => { writeCache(`/pick-six/days/${eventId}/${date}`, d); return d; }),
  save: (classId, body) => api(`/pick-six/classes/${classId}/entry`, { method: 'PUT', body: JSON.stringify(body) }),
});

const SHELL = 'mx-auto flex w-full max-w-[640px] flex-col gap-5 pb-4 lg:max-w-[1080px]';

export default function PickSixDay({ source: given = null, banner = null }) {
  const { eventId, date } = useParams();
  const source = useMemo(() => given || apiSource(eventId, date), [given, eventId, date]);
  const [view, setView] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('picks');
  const [selected, setSelected] = useState(null);
  // Lineups being edited, per class: { picks, white_knight }.
  const [drafts, setDrafts] = useState({});
  const [revealing, setRevealing] = useState(false);

  const load = useCallback(async () => {
    try { setView(await source.load()); setErr(''); }
    catch (e) { setErr(e.status === 404 ? 'missing' : e.message); if (e.status === 404 && source.key) writeCache(source.key, null); }
  }, [source]);
  useEffect(() => {
    // Last copy of this day on the phone, shown at once while the fresh one loads
    // (read after hydration, so server and client render the same first frame).
    const kept = source.key ? readCache(source.key) : null;
    if (kept) setView(kept);
    load();
    const stopPull = onPix6Refresh(load);
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => { clearInterval(t); stopPull(); };
  }, [load]);

  if (err === 'missing') {
    return (
      <div className={SHELL}>
        <div className={`${ui.card} px-5 py-10 text-center`}>
          <p className="font-display text-[20px] font-bold text-white">Game day not found</p>
          <p className="mt-1 text-[14px] text-muted">This game day is not open.</p>
          <Link href="/picks" className={`${ui.soft} mt-5 inline-flex h-11 items-center rounded-full px-5 text-[14px] font-semibold no-underline`}>See game days</Link>
        </div>
      </div>
    );
  }
  if (!view) {
    return (
      <div className={SHELL} aria-busy="true">
        {err ? <p role="alert" className="text-[13px] text-blood">{err}</p> : (
          <div className="animate-pulse space-y-4 motion-reduce:animate-none">
            <div className="h-3 w-40 rounded-full bg-white/10" /><div className="h-7 w-72 max-w-full rounded-full bg-white/10" />
            <div className={`${ui.card} h-[92px]`} />
            <div className="flex gap-2">{[0, 1, 2, 3].map((i) => <div key={i} className={`${ui.tile} h-[76px] w-[84px] shrink-0`} />)}</div>
            <div className={`${ui.card} h-[220px]`} />
          </div>
        )}
      </div>
    );
  }

  const me = view.leaderboard.find((r) => r.me);
  // Demo only: results stay hidden until every class has a team and the player reveals.
  const locked = !!view.reveal && !view.reveal.done;
  async function reveal() {
    setRevealing(true);
    try { await source.reveal(); await load(); setSelected(view.classes[0].id); }
    catch { setErr('Could not reveal the results. Try again.'); }
    setRevealing(false);
  }
  const setDraft = (id, d) => setDrafts((all) => ({ ...all, [id]: d }));
  const clearDraft = (id) => setDrafts(({ [id]: _gone, ...rest }) => rest);
  const current = view.classes.find((c) => c.id === selected) || view.classes.find((c) => c.status === 'open' && !c.mine?.submitted) || view.classes[0];
  const nextOpen = (fromId) => {
    const i = view.classes.findIndex((c) => c.id === fromId);
    return [...view.classes.slice(i + 1), ...view.classes.slice(0, i)].find((c) => c.status === 'open' && !c.mine?.submitted) || null;
  };
  const live = dayIsLive(view.classes);

  return (
    <div className={SHELL}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            {live && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ff4d6d]/15 px-2 py-0.5 text-[12px] font-semibold text-[#ff8098]">
                <span aria-hidden="true" className={`${ui.livedot} h-1.5 w-1.5 rounded-full bg-[#ff8098]`} />Live
              </span>
            )}
            <span>{fmtDay(view.date)}{view.event.venue ? ` · ${view.event.venue}` : ''}</span>
          </p>
          <h1 className="mt-1 font-display text-[24px] font-bold leading-[1.15] tracking-tight text-white [overflow-wrap:anywhere]">{view.event.name}</h1>
        </div>
        {!given && <Pix6Alerts variant="icon" />}
      </header>
      {banner}

      <Scoreboard view={view} me={me} locked={locked} />

      <div role="tablist" aria-label="Game day" className={`${ui.seg} lg:w-[400px]`}>
        {[['picks', 'My teams'], ['board', `Day standings${!locked && view.leaderboard.length ? ` · ${view.leaderboard.length}` : ''}`]].map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`${ui.segBtn} cursor-pointer`}>{label}</button>
        ))}
      </div>

      {tab === 'picks' && (
        <>
          {!view.signed_in && (
            <div className={`${ui.card} flex items-center gap-3 p-4`}>
              <p className="min-w-0 flex-1 text-[14px] text-muted"><span className="font-semibold text-white">Free to play.</span> Log in to pick your teams.</p>
              <Link href={`/login?next=${encodeURIComponent(`/picks/${eventId}/${date}`)}`} className={`${ui.press} inline-flex h-10 shrink-0 items-center rounded-full bg-white px-4 text-[14px] font-semibold text-black no-underline`}>Log in</Link>
            </div>
          )}
          {/* Wide screens: progress and the six classes share one row. */}
          <div className={`flex flex-col gap-5 ${view.reveal ? 'lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-center lg:gap-8' : ''}`}>
            {view.reveal && <RevealCard reveal={view.reveal} me={me} players={view.leaderboard.length} revealing={revealing} onReveal={reveal} onBoard={() => setTab('board')} />}
            <Fixtures classes={view.classes} current={current} onSelect={setSelected} stagger={!!view.reveal} />
          </div>
          <ClassView key={current.id} c={current} index={view.classes.indexOf(current)} signedIn={view.signed_in} demo={!!given}
            draft={drafts[current.id]} setDraft={(d) => setDraft(current.id, d)} clearDraft={() => clearDraft(current.id)}
            onSaved={(mine) => { setSelected(current.id); setView((v) => ({ ...v, classes: v.classes.map((x) => (x.id === current.id ? { ...x, mine } : x)) })); }}
            save={source.save} reload={load} next={nextOpen(current.id)} onNext={(id) => { setSelected(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </>
      )}
      {tab === 'board' && <DayStandings view={view} locked={locked} />}
    </div>
  );
}

// Teams, points and place in one strip, plus Share once points are in.
function Scoreboard({ view, me, locked }) {
  const [sharing, setSharing] = useState('');
  const scored = view.classes.some((c) => c.status === 'scored' && c.mine?.final);
  const share = async () => {
    setSharing('busy');
    try { await shareScore(shareSummary(view, me)); setSharing(''); }
    catch { setSharing('failed'); }
  };
  const stat = (label, value, sub, gold) => (
    <div className="min-w-0 px-3 py-3 text-center">
      <p key={String(value)} className={`${ui.pop} font-display text-[26px] font-bold leading-none tabular-nums ${gold ? 'text-gold' : 'text-white'}`}>{value}</p>
      <p className="mt-1 text-[13px] text-muted">{label}</p>
      {sub && <p className="truncate text-[12px] text-faint">{sub}</p>}
    </div>
  );
  return (
    <section aria-label="Your game day" className={`${ui.card} overflow-hidden`}>
      <div className="grid grid-cols-3 divide-x divide-white/5 py-1">
        {stat('Teams', view.signed_in ? `${enteredCount(view.classes)}/${view.classes.length}` : '–')}
        {stat('Points', locked ? '–' : me ? me.total : 0, locked ? 'after reveal' : null, true)}
        {stat('Place', !locked && me ? rankText(me) : '–', locked ? 'after reveal' : me ? `of ${view.leaderboard.length}` : view.leaderboard.length ? `${view.leaderboard.length} playing` : 'after 1st class')}
      </div>
      {me && scored && !locked && (
        <div className="border-t border-white/5 p-2">
          <button type="button" onClick={share} disabled={sharing === 'busy'} aria-busy={sharing === 'busy'}
            className={`${ui.soft} flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-[14px] font-semibold`}>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3v10M6 7l4-4 4 4M4 12v3.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V12" /></svg>
            {sharing === 'busy' ? 'Making your card…' : sharing === 'failed' ? 'Could not share. Try again' : 'Share my score'}
          </button>
        </div>
      )}
    </section>
  );
}

// Demo only: progress to the reveal, the Reveal button at 6/6, then the outcome.
function RevealCard({ reveal, me, players, revealing, onReveal, onBoard }) {
  const ready = reveal.picked === reveal.total;
  return (
    <section aria-label="Results" className={`${ready && !reveal.done ? ui.hero : ui.card} p-4`}>
      <p className="text-[15px] font-semibold text-white">{reveal.done ? 'Results revealed' : `${reveal.picked} of ${reveal.total} picked`}</p>
      <p className="mt-0.5 text-[13px] text-muted">
        {reveal.done ? `${me ? `You scored ${me.total} points and placed ${rankText(me)} of ${players}. ` : ''}Reset demo to play again.`
          : ready ? 'All teams are in. Reveal the results against the sample players.' : `Pick a team for all ${reveal.total} classes to reveal the results.`}
      </p>
      <ol className="mt-3 grid grid-cols-6 gap-1.5" aria-hidden="true">
        {Array.from({ length: reveal.total }, (_, i) => (
          <li key={i} className={`h-2 rounded-full transition-colors duration-200 ${i < reveal.picked ? 'bg-gold' : 'bg-white/10'}`} />
        ))}
      </ol>
      {reveal.done ? (
        <button type="button" onClick={onBoard} className={`${ui.soft} mt-4 h-12 w-full cursor-pointer rounded-2xl text-[15px] font-semibold`}>See standings</button>
      ) : ready && (
        <button type="button" onClick={onReveal} disabled={revealing} aria-busy={revealing} className={`${ui.play} mt-4 h-14 w-full cursor-pointer rounded-2xl text-[16px] font-bold`}>
          {revealing ? 'Revealing…' : 'Reveal results'}
        </button>
      )}
    </section>
  );
}

// Class strip: one tile per featured class, like a gameweek. Keeps the
// chosen class in view.
function fixtureLine(c) {
  const m = c.mine;
  if (c.status === 'cancelled') return 'Cancelled';
  if (c.status === 'scored') return m?.final ? `${m.final.points} pts` : 'No team';
  if (c.status === 'locked') return m?.final ? 'Running' : 'No team';
  if (m?.submitted) return 'Locked in';
  return m ? `${m.picks.length}/${PICKS}` : 'Pick';
}

function Fixtures({ classes, current, onSelect, stagger }) {
  const strip = useRef(null);
  useEffect(() => {
    const box = strip.current;
    const on = box?.querySelector('[aria-current="step"]');
    if (!box || !on) return;
    const offset = on.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    box.scrollTo({ left: Math.max(0, offset - (box.clientWidth - on.clientWidth) / 2), behavior: 'smooth' });
  }, [current.id]);
  return (
    <ol ref={strip} className={`${ui.snap} ${ui.fadeEdge} -mx-4 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:grid lg:grid-cols-6 lg:overflow-visible lg:px-0`} aria-label="Featured classes">
      {classes.map((c, i) => {
        const on = c.id === current.id;
        const set = c.mine?.submitted && c.status === 'open';
        const tone = c.status === 'scored' && c.mine?.final ? 'text-gold' : set ? 'text-moss' : c.status === 'locked' ? 'text-[#ff8098]' : c.status === 'open' ? 'text-white' : 'text-faint';
        return (
          <li key={c.id} className={`shrink-0 ${stagger && c.status === 'scored' ? styles.reveal : ''}`} style={stagger ? { animationDelay: `${i * 70}ms` } : undefined}>
            <button type="button" onClick={() => onSelect(c.id)} aria-current={on ? 'step' : undefined} aria-label={`Class ${i + 1}, ${c.name}: ${fixtureLine(c)}`}
              className={`${ui.press} ${on ? ui.tileGold : ui.tile} flex h-[76px] w-[84px] cursor-pointer lg:w-full flex-col items-start justify-between px-3 py-2.5 text-left`}>
              <span className="flex w-full items-center justify-between">
                <span className="font-display text-[17px] font-bold text-white">C{i + 1}</span>
                {set && <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-moss text-[11px] font-bold text-black">✓</span>}
                {c.status === 'locked' && <span aria-hidden="true" className={`${ui.livedot} h-2 w-2 rounded-full bg-[#ff8098]`} />}
              </span>
              <span className="w-full">
                <span className="block text-[11px] tabular-nums text-faint">{c.starts_at || ' '}</span>
                <span className={`block text-[12px] font-semibold ${tone}`}>{fixtureLine(c)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function ClassView({ c, index, signedIn, demo, draft, setDraft, clearDraft, onSaved, save, reload, next, onNext }) {
  const meta = [c.starts_at, c.ring, c.height_cm ? metres(c.height_cm) : null].filter(Boolean).join(' · ');
  return (
    <section className="flex flex-col gap-4" aria-labelledby={`cv-${c.id}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted">Class {index + 1} of 6{c.class_no ? ` · No. ${c.class_no}` : ''}</p>
          <h2 id={`cv-${c.id}`} className="mt-0.5 font-display text-[20px] font-bold leading-tight tracking-tight text-white [overflow-wrap:anywhere]">{c.name}</h2>
          {meta && <p className="mt-0.5 text-[13px] text-muted">{meta}</p>}
          {c.sponsor_name && <p className="text-[12px] text-faint">Presented by {c.sponsor_name}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${STATUS_TONE[c.status]}`}>{c.status === 'locked' ? 'Running' : STATUS_LABEL[c.status]}</span>
      </div>
      {c.status === 'open' && signedIn && <Picker c={c} demo={demo} draft={draft} setDraft={setDraft} clearDraft={clearDraft} onSaved={onSaved} send={save} reload={reload} next={next} onNext={onNext} />}
      {c.status === 'open' && !signedIn && <TeamBoard slots={[]} />}
      {c.status === 'cancelled' && <Note>The organiser cancelled this class for PIX6. It counts 0 for every player.</Note>}
      {(c.status === 'locked' || c.status === 'scored') && (c.mine?.final ? <ResultBoard final={c.mine.final} scored={c.status === 'scored'} /> : (
        <Note>{c.mine && !c.mine.submitted ? 'Your draft was not locked in before the class started, so it does not count.' : 'You did not pick a team for this class.'}</Note>
      ))}
      {next && c.status !== 'open' && <NextButton next={next} onNext={onNext} />}
    </section>
  );
}

const Note = ({ children }) => <p className={`${ui.card} px-5 py-6 text-center text-[14px] text-muted`}>{children}</p>;

function NextButton({ next, onNext }) {
  return (
    <button type="button" onClick={() => onNext(next.id)} className={`${ui.soft} flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold`}>
      Next: {next.name}
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
    </button>
  );
}

// The team: five picks plus the Dark Horse slot. Tap a horse to crown it or drop it.
function TeamBoard({ slots, whiteKnight = null, onOpen }) {
  const cells = Array.from({ length: PICKS }, (_, i) => slots[i] || null);
  return (
    <ul className="grid grid-cols-3 gap-2" aria-label="Your team">
      {cells.map((s, i) => (
        <li key={s?.id || `empty-${i}`}>
          {s ? (
            <button type="button" onClick={() => onOpen?.(s)} aria-label={`${s.horse_name}${whiteKnight === s.id ? ', White Knight' : ''}. Open options`}
              className={`${ui.press} ${ui.pop} ${whiteKnight === s.id ? ui.tileGold : ui.tile} flex h-[96px] w-full cursor-pointer flex-col justify-between p-2.5 text-left`}>
              <span className={`self-start rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${whiteKnight === s.id ? 'bg-gold text-black' : 'bg-white/[0.08] text-faint'}`}>
                {whiteKnight === s.id ? '♛ 2×' : `Pick ${i + 1}`}
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 block text-[13px] font-semibold leading-tight text-white [overflow-wrap:anywhere]">{s.horse_name}</span>
                <span className="block truncate text-[11px] text-muted">{s.rider_name}</span>
              </span>
            </button>
          ) : (
            <div className={`${ui.tileEmpty} flex h-[96px] flex-col items-center justify-center gap-1 text-[12px] text-faint`}>
              <span aria-hidden="true" className="text-[22px] leading-none">+</span>Pick {i + 1}
            </div>
          )}
        </li>
      ))}
      <li>
        <div className={`${ui.tileEmpty} flex h-[96px] flex-col justify-between border-white/25 p-2.5`}>
          <span className="self-start rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-white">Dark Horse</span>
          <span>
            <span aria-hidden="true" className="block font-display text-[22px] font-bold leading-none text-faint">?</span>
            <span className="block text-[11px] leading-tight text-faint">Drawn at the start</span>
          </span>
        </div>
      </li>
    </ul>
  );
}

function Picker({ c, demo, draft, setDraft, clearDraft, onSaved, send, reload, next, onNext }) {
  const saved = { picks: c.mine?.picks || [], white_knight: c.mine?.white_knight || null };
  const state = draft || saved;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const [sheet, setSheet] = useState(null); // starter shown in the sheet
  const closeSheet = useCallback(() => setSheet(null), []);
  const problems = submitProblems(state, c.starters);
  const byId = new Map(c.starters.map((s) => [s.id, s]));
  const scratchedPicks = state.picks.filter((id) => byId.get(id)?.scratched);

  const change = (nextState) => { setDraft(nextState); setMsg({}); };
  // The first horse picked becomes the White Knight until the player crowns another.
  const tap = (s) => {
    const nextState = togglePick(state, s, c.starters);
    change(nextState.picks.length && !nextState.white_knight ? { ...nextState, white_knight: nextState.picks[0] } : nextState);
  };
  async function save(submit) {
    setBusy(submit ? 'submit' : 'draft'); setMsg({});
    try {
      const out = await send(c.id, { ...state, submit });
      onSaved({ picks: state.picks, white_knight: state.white_knight, submitted: submit, final: null });
      clearDraft();
      setMsg({ ok: !submit ? 'Draft saved. Lock it in before the class starts to play.' : out?.note || 'Team locked in. You can change it until the class starts.', locked: submit });
      if (out?.reload) reload();
      // The demo moves on to the next class without a team once one is locked in.
      if (submit && out?.advance && next) onNext(next.id);
    } catch (e) {
      setMsg({ err: e.message });
      if (e.status === 409) reload();
    }
    setBusy('');
  }

  if (!c.starters.length) return <Note>The start list for this class is not out yet. Check back soon.</Note>;

  const ready = problems.length === 0;
  const unchanged = c.mine?.submitted && !draft;
  return (
    // Phone: team, start list, Lock in bar at the bottom. Wide screens: team and
    // Lock in stay in view on the left while the start list scrolls on the right.
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start lg:gap-8">
      <div className="contents lg:sticky lg:top-[96px] lg:flex lg:flex-col lg:gap-4">
        <div className="order-1 flex flex-col gap-4">
          <TeamBoard slots={state.picks.map((id) => byId.get(id)).filter(Boolean)} whiteKnight={state.white_knight} onOpen={setSheet} />
          {state.picks.length > 0 && <p className="-mt-1 text-center text-[12px] text-faint">Tap a horse in your team to crown it or take it out.</p>}
          {scratchedPicks.length > 0 && (
            <p role="alert" className="rounded-2xl border border-ember/40 bg-emberbg px-4 py-3 text-[13px] text-white">
              {scratchedPicks.map((id) => byId.get(id).horse_name).join(', ')} {scratchedPicks.length === 1 ? 'has' : 'have'} been scratched. Pick a replacement, or one is drawn for you at random when the class starts.
            </p>
          )}
          {msg.locked && !demo && <Pix6Alerts variant="prompt" />}
        </div>
        <div data-app-bottom className={`${ui.actionBar} sticky bottom-0 z-20 order-3 -mx-4 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:static lg:mx-0 lg:rounded-2xl lg:pb-3`}>
          <p className="mb-2 text-center text-[13px]" aria-live="polite">
            {msg.err ? <span role="alert" className="text-blood">{msg.err}</span>
              : msg.ok ? <span className={`${ui.toast} inline-block text-moss`}>{msg.ok}</span>
                : <span className="text-muted">{unchanged ? 'Locked in. You can change it until the class starts.' : ready ? pickHint(state) : problems[0] || pickHint(state)}</span>}
          </p>
          <button type="button" className={`${ui.play} flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl text-[16px] font-bold`}
            disabled={!!busy || !ready || unchanged} onClick={() => save(true)}>
            {busy === 'submit' ? 'Locking in…' : c.mine?.submitted ? (unchanged ? '✓ Team locked in' : 'Update team') : `Lock in team ${state.picks.length}/${PICKS}`}
          </button>
          <div className="mt-2 flex min-h-[32px] items-center justify-center gap-5 text-[13px] font-semibold">
            {!c.mine?.submitted && state.picks.length > 0 && (
              <button type="button" className="cursor-pointer text-muted hover:text-white disabled:opacity-50" disabled={!!busy} onClick={() => save(false)}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
            )}
            {draft && !busy && <button type="button" className="cursor-pointer text-muted hover:text-white" onClick={() => { clearDraft(); setMsg({}); }}>Undo changes</button>}
            {unchanged && next && <button type="button" className="cursor-pointer text-gold" onClick={() => onNext(next.id)}>Next: {next.name} →</button>}
          </div>
        </div>
      </div>

      <div className="order-2 lg:col-start-2 lg:row-start-1">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="font-display text-[17px] font-bold text-white">Start list</h3>
          <p className="text-[12px] text-faint">Max two horses per rider</p>
        </div>
        <ul className="flex flex-col gap-2 lg:grid lg:grid-cols-2" aria-label={`Starters in ${c.name}`}>
          {c.starters.map((s) => {
            const picked = state.picks.includes(s.id);
            const blocked = blockedReason(s, state.picks, c.starters);
            return (
              <li key={s.id} className={`${picked ? ui.rowOn : ui.tile} flex items-center gap-1 py-1.5 pl-1.5 pr-2 transition-[border-color,background-color] duration-150`}>
                <button type="button" onClick={() => setSheet(s)} aria-label={`${s.horse_name} details`}
                  className="flex min-h-[56px] min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-1.5 text-left">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[12px] font-semibold tabular-nums text-muted">{s.start_order}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[15px] font-semibold leading-tight [overflow-wrap:anywhere] ${blocked && !picked ? 'text-faint' : 'text-white'}`}>{s.horse_name}</span>
                    <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{s.rider_name}{blocked && !picked ? ` · ${blocked}` : ''}{picked && s.scratched ? ' · Scratched' : ''}</span>
                    {s.form && <FormStrip form={s.form} />}
                  </span>
                </button>
                <button type="button" aria-pressed={picked} disabled={(!!blocked && !picked) || !!busy} onClick={() => tap(s)}
                  aria-label={picked ? `Remove ${s.horse_name}` : `Add ${s.horse_name}`}
                  className={`${ui.press} flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[20px] font-bold disabled:cursor-not-allowed ${picked ? 'bg-gold text-black' : blocked ? 'bg-white/5 text-faint' : 'bg-white/10 text-white'}`}>
                  {picked ? '✓' : '+'}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {sheet && (
        <HorseSheet s={sheet} picked={state.picks.includes(sheet.id)} crowned={state.white_knight === sheet.id}
          blocked={blockedReason(sheet, state.picks, c.starters)} busy={!!busy} onClose={closeSheet}
          onToggle={() => { tap(sheet); closeSheet(); }} onCrown={() => { change({ ...state, white_knight: sheet.id }); closeSheet(); }} />
      )}
    </div>
  );
}

// "(24 @ 55%)" form, readable on a phone: classes on EQIndex, clear rate, and
// the Gold/Silver/Bronze rings (rings with no rounds are left out).
const formRings = (form) => FORM_RINGS.map((d) => ({ ...d, pct: form.divisions?.[d.key] ?? null })).filter((d) => d.pct !== null);

// Start list form line. Wide screens also show the Gold/Silver/Bronze rings
// here (Imam 2026-12-17); phones see them in the horse sheet.
function FormStrip({ form }) {
  const rings = formRings(form);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] tabular-nums text-muted">
      <span className="whitespace-nowrap">{form.classes} {form.classes === 1 ? 'class' : 'classes'} · {form.clear_pct}% clear</span>
      {rings.length > 0 && (
        <span className="hidden w-full items-center gap-1.5 lg:flex">
          {rings.map((d) => (
            <span key={d.key} title={`${d.label} (${bandText(d)}): ${d.pct}% clear`} aria-label={`${d.label} ${d.pct}% clear`}
              className="flex h-8 w-8 items-center justify-center rounded-full border-2 text-[10px] font-bold text-white" style={{ borderColor: d.color }}>{d.pct}</span>
          ))}
        </span>
      )}
    </span>
  );
}

function HorseSheet({ s, picked, crowned, blocked, busy, onClose, onToggle, onCrown }) {
  const rings = s.form ? formRings(s.form) : [];
  return (
    <Pix6Sheet title={s.horse_name} onClose={onClose}>
      <p className="text-[13px] text-muted">Start no. {s.start_order}</p>
      <p className="mt-1 font-display text-[22px] font-bold leading-tight text-white [overflow-wrap:anywhere]">{s.horse_name}</p>
      <p className="text-[15px] text-muted">{s.rider_name}</p>
      {s.form ? (
        <div className={`${ui.tile} mt-4 p-4`}>
          <p className="text-[14px] text-white"><span className="font-semibold">{s.form.classes}</span> {s.form.classes === 1 ? 'class' : 'classes'} on EQIndex, <span className="font-semibold">{s.form.clear_pct}%</span> of rounds clear</p>
          {rings.length > 0 && (
            <ul className="mt-3 grid grid-cols-3 gap-2">
              {rings.map((d) => (
                <li key={d.key} className="flex flex-col items-center gap-1 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full border-[3px] text-[13px] font-bold tabular-nums text-white" style={{ borderColor: d.color }}>{d.pct}%</span>
                  <span className="text-[12px] font-semibold text-white">{d.label}</span>
                  <span className="text-[11px] leading-tight text-faint">{bandText(d)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : <p className="mt-4 text-[14px] text-faint">No EQIndex record for this horse yet.</p>}
      {blocked && !picked && <p className="mt-3 text-[14px] text-ember">{blocked}</p>}
      <div className="mt-4 flex flex-col gap-2">
        {picked && !crowned && (
          <button type="button" onClick={onCrown} disabled={busy} className={`${ui.play} h-14 w-full cursor-pointer rounded-2xl text-[16px] font-bold`}>♛ Make White Knight (2×)</button>
        )}
        {crowned && <p className="rounded-2xl bg-gold/10 py-3 text-center text-[14px] font-semibold text-gold">♛ Your White Knight scores double</p>}
        {(picked || !blocked) && (
          <button type="button" onClick={onToggle} disabled={busy}
            className={`${picked ? ui.soft : ui.play} h-12 w-full cursor-pointer rounded-2xl text-[15px] font-bold`}>
            {picked ? 'Take out of team' : 'Add to team'}
          </button>
        )}
      </div>
    </Pix6Sheet>
  );
}

// After the class starts: the team with the Dark Horse revealed, then places and points.
function ResultBoard({ final, scored }) {
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-3 gap-2" aria-label="Your team">
        {final.horses.map((h, i) => (
          <li key={`${h.entry_id || 'empty'}-${i}`} style={{ animationDelay: `${i * 60}ms` }}
            className={`${styles.reveal} ${h.white_knight ? ui.tileGold : ui.tile} flex min-h-[118px] flex-col justify-between p-2.5`}>
            <span className={`self-start rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${h.white_knight ? 'bg-gold text-black' : 'bg-white/[0.08] text-faint'}`}>
              {h.white_knight ? '♛ 2×' : h.dark_horse ? 'Dark Horse' : `Pick ${i + 1}`}
            </span>
            <span className="min-w-0">
              <span className="line-clamp-2 block text-[13px] font-semibold leading-tight text-white [overflow-wrap:anywhere]">{h.horse_name || 'No horse'}</span>
              <span className="block truncate text-[11px] text-muted">{h.rider_name || 'Empty slot'}{h.replaced ? ` · for ${h.replaced.horse_name || 'a scratched horse'}` : ''}</span>
            </span>
            {scored ? (
              <span className="flex items-center justify-between">
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${PLACE_TONE[h.place] || 'bg-white/[0.08] text-faint'}`}>{h.place ? ordinal(h.place) : '–'}</span>
                <span className={`font-display text-[20px] font-bold leading-none tabular-nums ${h.points ? 'text-gold' : 'text-faint'}`}>{h.points}</span>
              </span>
            ) : <span className="text-[11px] text-faint">Waiting…</span>}
          </li>
        ))}
      </ul>
      <div className={`${scored ? ui.hero : ui.card} flex items-center justify-between px-5 py-4`}>
        <span className="text-[14px] font-semibold text-white">{scored ? 'Class score' : 'Points appear when the officials sign off the result.'}</span>
        {scored && <span className={`${ui.pop} font-display text-[34px] font-extrabold leading-none tabular-nums text-gold`}>{final.points}</span>}
      </div>
    </div>
  );
}

function DayStandings({ view, locked }) {
  const [openRow, setOpenRow] = useState(null);
  if (locked) {
    return <Empty title="Standings locked" body={`Pick a team for all ${view.reveal.total} classes to reveal results and the standings. You have ${view.reveal.picked} of ${view.reveal.total} picked.`} />;
  }
  if (!view.leaderboard.length) {
    return <Empty title="No standings yet" body="Picks stay hidden until a class starts. The standings fill in from there and update as official results arrive." />;
  }
  const classes = view.classes;
  const me = view.leaderboard.find((r) => r.me);
  return (
    <div className="flex flex-col gap-3">
      {me && (
        <div className={`${ui.hero} flex items-center gap-4 px-5 py-4`}>
          <span className="font-display text-[40px] font-extrabold leading-none tabular-nums text-gold">{rankText(me)}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-white">Your place</span>
            <span className="block text-[13px] text-muted">of {view.leaderboard.length} players</span>
          </span>
          <span className="text-right">
            <span className="block font-display text-[26px] font-bold leading-none tabular-nums text-white">{me.total}</span>
            <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">pts</span>
          </span>
        </div>
      )}
      <ol className="flex flex-col gap-2">
        {view.leaderboard.map((r, idx) => {
          const key = `${r.name}-${idx}`;
          const isOpen = openRow === key;
          return (
            <li key={key} className={r.me ? ui.tileGold : ui.tile}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpenRow(isOpen ? null : key)}
                className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-[14px] font-bold tabular-nums ${PLACE_TONE[r.rank] || 'bg-white/[0.08] text-white'}`}>{rankText(r)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-white">{r.name}{r.me ? ' (you)' : ''}</span>
                  <span className="block text-[12px] text-muted">{r.firsts} {r.firsts === 1 ? 'winner' : 'winners'} · {r.seconds} {r.seconds === 1 ? 'second' : 'seconds'}</span>
                </span>
                <span className="font-display text-[20px] font-bold tabular-nums text-white">{r.total}</span>
                <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 text-faint transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 7.5 5 5 5-5" /></svg>
              </button>
              {isOpen && (
                <ul className="space-y-1.5 border-t border-white/5 px-4 py-3">
                  {classes.map((c, i) => {
                    const cl = r.classes[c.id];
                    const wk = cl?.horses.find((h) => h.white_knight);
                    const dh = cl?.horses.find((h) => h.dark_horse);
                    return (
                      <li key={c.id} className="flex items-baseline gap-2 text-[13px]">
                        <span className="w-7 shrink-0 font-semibold text-white">C{i + 1}</span>
                        <span className="min-w-0 flex-1 text-muted">
                          {cl ? `♛ ${wk?.horse_name || 'none'} · Dark Horse ${dh?.horse_name || 'none'}` : c.status === 'open' ? 'Hidden until the class starts' : 'Not entered'}
                        </span>
                        <span className="shrink-0 tabular-nums text-white">{cl ? (cl.counted ? cl.points : '…') : '–'}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <p className="px-1 text-[12px] text-faint">Ties go to the most winners picked, then the most seconds. “=” marks a shared place. The Dark Horse counts toward ties too.</p>
    </div>
  );
}

function Empty({ title, body }) {
  return (
    <div className={`${ui.card} px-6 py-10 text-center`}>
      <p className="mt-2 font-display text-[18px] font-bold text-white">{title}</p>
      <p className="mx-auto mt-1 max-w-[40ch] text-[14px] text-muted">{body}</p>
    </div>
  );
}
