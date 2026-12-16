'use client';
// One PIX6 day (Charles 2026-12-10): the six featured classes with the
// player's picks, and the daily leaderboard. Laid out like a fantasy game
// (Imam 2026-12-11): a fixture strip of the six classes, one team board per
// class (five picks, the crowned White Knight, the Dark Horse slot), guided steps. Taps change the lineup at once
// (local state); Save and Submit go to the API, which has the final say.
// Refreshes while the tab is open so locks, Dark Horses and results appear
// without a reload; a lineup being edited is never overwritten by a refresh.
// `source` swaps the API for another backend (the PIX6 demo plays in the browser).
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { API } from '../lib/api';
import { H1, BTN, BTN_PRIMARY, badge, BADGE } from '../lib/tokens';
import Pix6Alerts from './Pix6Alerts';
import { fmtDay } from '../lib/dates';
import styles from './PickSixDay.module.css';
import { PICKS, STATUS_LABEL, blockedReason, togglePick, submitProblems, enteredCount, rankText, ordinal } from '../lib/pick-six.mjs';
import { DEFAULT_DIVS } from '../lib/divisions.mjs';

const REFRESH_MS = 20000;
const STATUS_BADGE = { open: BADGE.gold, locked: BADGE.blue, scored: BADGE.green, cancelled: BADGE.gray };
const PANEL = 'rounded-2xl border border-line bg-card';
const EASE = 'ease-[cubic-bezier(0.23,1,0.32,1)]';
// Horse form rings (Charles 2026-12-16): clear rate per division, Gold first.
const FORM_RINGS = ['gold', 'silver', 'bronze'].map((key) => DEFAULT_DIVS.find((d) => d.key === key));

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
  const [selected, setSelected] = useState(null);
  // Lineups being edited, per class: { picks, white_knight }.
  const [drafts, setDrafts] = useState({});
  const [revealing, setRevealing] = useState(false);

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

  return (
    <main className="max-w-shell mx-auto flex flex-col gap-6 px-4 md:px-7 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow"><Link href="/picks" className="no-underline text-muted hover:text-white">PIX6</Link> · {fmtDay(view.date)}{view.event.venue ? ` · ${view.event.venue}` : ''}</p>
          <h1 className={`${H1} mt-3 [overflow-wrap:anywhere]`}>{view.event.name}</h1>
        </div>
        {!given && <Pix6Alerts />}
      </div>
      {banner}

      <div className="grid grid-cols-3 overflow-hidden rounded-2xl border border-line bg-card" aria-label="Your game day">
        <Stat label="Teams picked" value={view.signed_in ? `${entered}/${view.classes.length}` : '–'} />
        <Stat label="Points" value={locked ? '–' : me ? me.total : 0} sub={locked ? 'after reveal' : null} gold />
        <Stat label="Rank" value={me ? `${me.shared ? '=' : ''}${me.rank}` : '–'} sub={locked ? 'after reveal' : me ? `of ${view.leaderboard.length}` : view.leaderboard.length ? `${view.leaderboard.length} playing` : 'from first start'} />
      </div>

      <div role="tablist" aria-label="PIX6" className="flex gap-6 border-b border-line">
        {[['picks', 'My teams'], ['board', `Leaderboard${locked ? ' (locked)' : view.leaderboard.length ? ` (${view.leaderboard.length})` : ''}`]].map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px cursor-pointer border-b-2 px-1 pb-3 text-[14px] font-medium transition-colors duration-150 ${tab === k ? 'border-white text-white' : 'border-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>

      {tab === 'picks' && (
        <>
          {!view.signed_in && (
            <p className={`${PANEL} px-5 py-4 text-[14px] text-muted`}>Free to play. <Link href={`/login?next=${encodeURIComponent(`/picks/${eventId}/${date}`)}`} className="text-body underline underline-offset-4">Log in</Link> to pick your teams.</p>
          )}
          {view.reveal && <RevealCard reveal={view.reveal} me={me} players={view.leaderboard.length} revealing={revealing} onReveal={reveal} onBoard={() => setTab('board')} />}
          <Fixtures classes={view.classes} current={current} onSelect={setSelected} stagger={!!view.reveal} />
          <ClassView key={current.id} c={current} index={view.classes.indexOf(current)} signedIn={view.signed_in}
            draft={drafts[current.id]} setDraft={(d) => setDraft(current.id, d)} clearDraft={() => clearDraft(current.id)}
            onSaved={(mine) => { setSelected(current.id); setView((v) => ({ ...v, classes: v.classes.map((x) => (x.id === current.id ? { ...x, mine } : x)) })); }}
            save={source.save} reload={load} next={nextOpen(current.id)} onNext={(id) => { setSelected(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </>
      )}
      {tab === 'board' && <Leaderboard view={view} locked={locked} />}
    </main>
  );
}

// Demo only: progress to the reveal, the Reveal button at 6/6, then the outcome.
function RevealCard({ reveal, me, players, revealing, onReveal, onBoard }) {
  const ready = reveal.picked === reveal.total;
  return (
    <section aria-label="Results" className={`${PANEL} flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 ${ready && !reveal.done ? 'border-gold/60' : ''}`}>
      <div className="min-w-0 flex-1 basis-[30ch]">
        {reveal.done ? (
          <>
            <p className="text-[15px] font-semibold text-white">Results revealed</p>
            <p className="text-[13px] text-muted">{me ? `You scored ${me.total} points and placed ${rankText(me)} of ${players}.` : 'All six classes have run.'} Reset demo to play again.</p>
          </>
        ) : (
          <>
            <p className="text-[15px] font-semibold text-white">{reveal.picked} of {reveal.total} picked</p>
            <p className="text-[13px] text-muted">{ready ? 'All teams are in. Reveal the results to run every class against the sample players.' : `Pick a team for all ${reveal.total} classes to reveal results and the leaderboard.`}</p>
          </>
        )}
        <ol className="mt-3 flex gap-1.5" aria-hidden="true">
          {Array.from({ length: reveal.total }, (_, i) => (
            <li key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-200 ${i < reveal.picked ? (reveal.done ? 'bg-gold' : 'bg-moss') : 'bg-card2'}`} />
          ))}
        </ol>
      </div>
      {reveal.done ? (
        <button type="button" onClick={onBoard} className={`${BTN} h-11 px-5 text-[14px]`}>See leaderboard</button>
      ) : ready && (
        <button type="button" onClick={onReveal} disabled={revealing} aria-busy={revealing} className={`${BTN_PRIMARY} h-11 px-6 text-[15px]`}>
          {revealing ? 'Revealing…' : 'Reveal results'}
        </button>
      )}
    </section>
  );
}

function Stat({ label, value, sub, gold }) {
  return (
    <div className="border-r border-line px-4 py-4 last:border-r-0 sm:px-6">
      <p className="text-[12px] text-muted">{label}</p>
      <p className={`mt-1 font-display text-[26px] font-semibold leading-none tabular-nums sm:text-[32px] ${gold ? 'text-gold' : 'text-white'}`}>{value}</p>
      {sub && <p className="mt-1 text-[12px] text-faint">{sub}</p>}
    </div>
  );
}

// Fixture strip: one tile per featured class, like a gameweek.
function fixtureLine(c) {
  const m = c.mine;
  if (c.status === 'cancelled') return 'Cancelled';
  if (c.status === 'scored') return m?.final ? `${m.final.points} pts` : 'No team';
  if (c.status === 'locked') return m?.final ? 'Waiting result' : 'No team';
  if (m?.submitted) return 'Team set';
  return m ? `Draft ${m.picks.length}/${PICKS}` : 'Pick team';
}

function Fixtures({ classes, current, onSelect, stagger }) {
  return (
    <ol className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-6 md:overflow-visible md:px-0" aria-label="Featured classes">
      {classes.map((c, i) => {
        const on = c.id === current.id;
        const done = c.mine?.submitted || c.status === 'scored';
        return (
          <li key={c.id} className={`w-[150px] shrink-0 snap-start md:w-auto ${stagger && c.status === 'scored' ? styles.reveal : ''}`} style={stagger ? { animationDelay: `${i * 70}ms` } : undefined}>
            <button type="button" onClick={() => onSelect(c.id)} aria-current={on ? 'step' : undefined}
              className={`flex h-full w-full cursor-pointer flex-col rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color,transform] duration-150 ${EASE} active:scale-[0.97] motion-reduce:active:scale-100 ${on ? 'border-gold bg-goldbg/40' : 'border-line bg-card hover:border-faint/60'}`}>
              <span className="flex items-center justify-between gap-2 text-[12px] text-muted">
                <span className="font-semibold text-white">C{i + 1}</span>
                <span className="tabular-nums">{c.starts_at || ''}</span>
              </span>
              <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-body">{c.name}</span>
              <span className={`mt-auto pt-2 text-[12px] font-semibold ${c.status === 'scored' && c.mine?.final ? 'text-gold' : done ? 'text-moss' : c.status === 'open' ? 'text-white' : 'text-faint'}`}>
                {done && c.status === 'open' ? '✓ ' : ''}{fixtureLine(c)}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const STEPS = ['Pick 5 horses', 'Crown a White Knight', 'Confirm team'];

function Steps({ state }) {
  const at = state.picks.length < PICKS ? 0 : !state.white_knight ? 1 : 2;
  return (
    <ol className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]" aria-label="Steps">
      {STEPS.map((t, i) => (
        <li key={t} className={`flex items-center gap-2 ${i === at ? 'text-white' : i < at ? 'text-moss' : 'text-faint'}`} aria-current={i === at ? 'step' : undefined}>
          <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[12px] font-semibold tabular-nums ${i < at ? 'border-moss bg-greenbg' : i === at ? 'border-gold text-gold' : 'border-line'}`}>{i < at ? '✓' : i + 1}</span>
          {t}{i === 0 ? ` (${state.picks.length}/${PICKS})` : ''}
        </li>
      ))}
    </ol>
  );
}

function ClassView({ c, index, signedIn, draft, setDraft, clearDraft, onSaved, save, reload, next, onNext }) {
  const meta = [c.starts_at, c.ring, c.height_cm ? `${(c.height_cm / 100).toFixed(2)}m` : null, c.sponsor_name ? `presented by ${c.sponsor_name}` : null].filter(Boolean).join(' · ');
  return (
    <section className={PANEL} aria-labelledby={`cv-${c.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <p className="text-[12px] text-muted">Class {index + 1} of 6{c.class_no ? ` · No. ${c.class_no}` : ''}</p>
          <h2 id={`cv-${c.id}`} className="font-display text-[20px] font-semibold tracking-tight text-white [overflow-wrap:anywhere]">{c.name}</h2>
          {meta && <p className="text-[13px] text-muted">{meta}</p>}
        </div>
        <span className={badge(STATUS_BADGE[c.status])}>{STATUS_LABEL[c.status]}</span>
      </div>
      <div className="px-5 py-5">
        {c.status === 'open' && signedIn && <Picker c={c} draft={draft} setDraft={setDraft} clearDraft={clearDraft} onSaved={onSaved} send={save} reload={reload} onAdvance={next ? () => onNext(next.id) : null} />}
        {c.status === 'open' && !signedIn && <TeamBoard slots={[]} />}
        {c.status === 'cancelled' && <p className="text-[14px] text-muted">The organiser cancelled this class for PIX6. It counts 0 for every player.</p>}
        {(c.status === 'locked' || c.status === 'scored') && (c.mine?.final ? <ResultBoard final={c.mine.final} scored={c.status === 'scored'} /> : (
          <p className="text-[14px] text-muted">{c.mine && !c.mine.submitted ? 'Your draft was not confirmed before the class started, so it does not count.' : 'You did not pick a team for this class.'}</p>
        ))}
        {next && (c.mine?.submitted || c.status !== 'open') && (
          <div className="mt-5 flex justify-end">
            <button type="button" onClick={() => onNext(next.id)} className={`${BTN_PRIMARY} h-11 px-5 text-[14px]`}>Next class: {next.name} →</button>
          </div>
        )}
      </div>
    </section>
  );
}

const SLOT = 'relative flex min-h-[104px] flex-col justify-between rounded-xl border p-3';

// The team: five picks plus the Dark Horse slot, like a squad on a pitch.
function TeamBoard({ slots, whiteKnight = null, onRemove, onCrown, busy }) {
  const cells = Array.from({ length: PICKS }, (_, i) => slots[i] || null);
  return (
    <div className="rounded-2xl border border-gold/20 bg-[radial-gradient(120%_120%_at_50%_0%,rgba(255,215,0,0.08),transparent_60%)] p-3 sm:p-4">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Your team">
        {cells.map((s, i) => (
          <li key={s?.id || `empty-${i}`} className={`${SLOT} ${s ? (whiteKnight === s.id ? 'border-gold bg-goldbg/50' : 'border-line bg-card') : 'border-dashed border-line/80 bg-transparent'}`}>
            {s ? (
              <>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{s.horse_name}</span>
                  <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{s.rider_name}</span>
                </span>
                {onCrown && (
                  <span className="mt-2 flex items-center justify-between gap-1">
                    <button type="button" disabled={busy} onClick={() => onCrown(s.id)} aria-pressed={whiteKnight === s.id}
                      aria-label={whiteKnight === s.id ? `${s.horse_name} is your White Knight` : `Make ${s.horse_name} your White Knight`}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition-[color,background-color,border-color,transform] duration-150 ${EASE} active:scale-[0.97] motion-reduce:active:scale-100 ${whiteKnight === s.id ? 'border-gold bg-gold text-black' : 'border-line text-muted hover:text-white'}`}>
                      <span aria-hidden="true">♛</span>{whiteKnight === s.id ? 'x2' : 'Crown'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => onRemove(s)} aria-label={`Remove ${s.horse_name}`}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[16px] text-muted hover:bg-card2 hover:text-white">×</button>
                  </span>
                )}
              </>
            ) : (
              <span className="flex h-full flex-col items-center justify-center gap-1 text-center text-[12px] text-faint">
                <span aria-hidden="true" className="text-[20px] leading-none">+</span>Pick {i + 1}
              </span>
            )}
          </li>
        ))}
        <li className={`${SLOT} border-dashed border-white/25 bg-card2/40`}>
          <span className="text-[12px] font-semibold text-white">Dark Horse</span>
          <span className="flex flex-col items-start gap-1">
            <span aria-hidden="true" className="font-display text-[22px] font-semibold leading-none text-faint">?</span>
            <span className="text-[12px] text-faint">Drawn for you when the class starts</span>
          </span>
        </li>
      </ul>
    </div>
  );
}

function Picker({ c, draft, setDraft, clearDraft, onSaved, send, reload, onAdvance }) {
  const saved = { picks: c.mine?.picks || [], white_knight: c.mine?.white_knight || null };
  const state = draft || saved;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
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
      setMsg({ ok: !submit ? 'Draft saved. Confirm it before the class starts to play.' : out?.note || 'Team confirmed. You can change it until the class starts.' });
      if (out?.reload) reload();
      // The demo moves on to the next class without a team once one is confirmed.
      if (submit && out?.advance && onAdvance) onAdvance();
    } catch (e) {
      setMsg({ err: e.message });
      if (e.status === 409) reload();
    }
    setBusy('');
  }

  if (!c.starters.length) return <p className="text-[14px] text-muted">The start list for this class is not out yet. Check back soon.</p>;

  return (
    <div className="flex flex-col gap-5">
      <Steps state={state} />
      <TeamBoard slots={state.picks.map((id) => byId.get(id)).filter(Boolean)} whiteKnight={state.white_knight} busy={!!busy}
        onRemove={(s) => change(togglePick(state, s, c.starters))} onCrown={(id) => change({ ...state, white_knight: id })} />
      {scratchedPicks.length > 0 && (
        <p role="alert" className="rounded-lg border border-ember/40 bg-emberbg px-3 py-2 text-[13px] text-white">
          {scratchedPicks.map((id) => byId.get(id).horse_name).join(', ')} {scratchedPicks.length === 1 ? 'has' : 'have'} been scratched. Pick a replacement, or one is drawn for you at random when the class starts.
        </p>
      )}
      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-white">Start list</h3>
          <p className="text-[12px] text-muted">Max two horses per rider</p>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={`Starters in ${c.name}`}>
          {c.starters.map((s) => {
            const picked = state.picks.includes(s.id);
            const blocked = blockedReason(s, state.picks, c.starters);
            return (
              <li key={s.id}>
                <button type="button" aria-pressed={picked} disabled={(!!blocked && !picked) || !!busy} onClick={() => tap(s)}
                  className={`flex min-h-[60px] w-full cursor-pointer touch-manipulation select-none items-center gap-3 rounded-xl border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 ${EASE} active:scale-[0.98] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100 ${picked ? 'border-gold/60 bg-goldbg/40' : 'border-line bg-card hover:border-faint/60'}`}>
                  <span className="w-6 shrink-0 text-center text-[12px] tabular-nums text-faint">{s.start_order}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[15px] font-semibold [overflow-wrap:anywhere] ${blocked && !picked ? 'text-faint' : 'text-white'}`}>
                      {s.horse_name}
                      {s.form && <FormLine form={s.form} />}
                    </span>
                    <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{s.rider_name}{blocked && !picked ? ` · ${blocked}` : ''}{picked && s.scratched ? ' · Scratched' : ''}</span>
                    {s.form && <FormRings form={s.form} />}
                  </span>
                  <span aria-hidden="true" className={`flex h-8 min-w-[64px] shrink-0 items-center justify-center rounded-full border px-3 text-[12px] font-semibold ${picked ? 'border-gold bg-gold text-black' : blocked ? 'border-line text-faint' : 'border-line text-white'}`}>
                    {picked ? 'In team' : '+ Add'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div data-app-bottom className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center gap-3 rounded-b-2xl border-t border-line bg-card px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <button type="button" className={`${BTN_PRIMARY} h-11 px-5 text-[14px]`} disabled={!!busy || problems.length > 0 || (c.mine?.submitted && !draft)} onClick={() => save(true)}>
          {busy === 'submit' ? 'Confirming…' : c.mine?.submitted ? 'Update team' : 'Confirm team'}
        </button>
        {!c.mine?.submitted && (
          <button type="button" className={`${BTN} h-11 text-[14px]`} disabled={!!busy || !state.picks.length} onClick={() => save(false)}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
        )}
        {draft && !busy && <button type="button" className="cursor-pointer text-[13px] text-muted hover:text-white" onClick={() => { clearDraft(); setMsg({}); }}>Undo changes</button>}
        <span className="basis-full text-[13px]" aria-live="polite">
          {msg.err ? <span role="alert" className="text-blood">{msg.err}</span>
            : msg.ok ? <span className="text-moss">{msg.ok}</span>
              : problems.length ? <span className="text-muted">{problems[0]}</span> : null}
        </span>
      </div>
    </div>
  );
}

// "(24 @ 55%)": classes started and clear rate on EQIndex.
function FormLine({ form }) {
  const text = `${form.classes} ${form.classes === 1 ? 'class' : 'classes'} on EQIndex, ${form.clear_pct}% of rounds clear`;
  return (
    <span className="font-normal tabular-nums text-muted">
      {' '}
      <Hint text={text}><span aria-hidden="true" className="whitespace-nowrap">({form.classes} @ {form.clear_pct}%)</span></Hint>
    </span>
  );
}

const metres = (cm) => `${(cm / 100).toFixed(2)}m`;
const bandText = (d) => (d.max == null ? `${metres(d.min)} and up, plus World Cup` : `${metres(d.min)} to ${metres(d.max)}`);

// Clear rate inside the Gold, Silver and Bronze divisions, the number in the
// ring. A division the horse has no rounds in gets no ring (Imam 2026-12-16).
function FormRings({ form }) {
  const rings = FORM_RINGS.map((d) => ({ ...d, pct: form.divisions?.[d.key] ?? null })).filter((d) => d.pct !== null);
  if (!rings.length) return null;
  return (
    <span className="mt-1.5 flex gap-1.5">
      {rings.map((d) => (
        <Hint key={d.key} text={`${d.label} division (${bandText(d)}): ${d.pct}% of rounds clear`}>
          <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-semibold tabular-nums text-white"
            style={{ borderColor: d.color }}>{d.pct}%</span>
        </Hint>
      ))}
    </span>
  );
}

// Explanation that appears above on hover (the whole card is the pick button,
// so this is a plain span, not a focusable control). Screen readers get the text inline.
// Out of the layout until hovered, so a hidden tip near the edge never widens the page on a phone.
function Hint({ text, children }) {
  return (
    <span className="group/hint relative inline-flex">
      {children}
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className={`pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 w-max max-w-[240px] rounded-md border border-line bg-card2 px-2 py-1 text-[12px] font-normal leading-snug text-white shadow-lg hidden group-hover/hint:block`}>
        {text}
      </span>
    </span>
  );
}

// After the class starts: the team with the Dark Horse revealed, then places and points.
function ResultBoard({ final, scored }) {
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Your team">
        {final.horses.map((h, i) => (
          <li key={`${h.entry_id || 'empty'}-${i}`} style={{ animationDelay: `${i * 60}ms` }}
            className={`${styles.reveal} ${SLOT} ${h.white_knight ? 'border-gold bg-goldbg/50' : h.dark_horse ? 'border-white/30 bg-card2' : 'border-line bg-card'}`}>
            <span className="min-w-0">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted">{h.white_knight ? '♛ White Knight x2' : h.dark_horse ? 'Dark Horse' : `Pick ${i + 1}`}</span>
              <span className="block text-[14px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{h.horse_name || 'No horse available'}</span>
              <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{h.rider_name || 'Empty slot'}{h.replaced ? ` · replaced ${h.replaced.horse_name || 'a scratched horse'}` : ''}</span>
            </span>
            {scored ? (
              <span className="mt-2 flex items-end justify-between">
                <span className="text-[12px] text-muted">{h.place ? ordinal(h.place) : 'Unplaced'}</span>
                <span className={`font-display text-[22px] font-semibold leading-none tabular-nums ${h.points ? 'text-gold' : 'text-faint'}`}>{h.points}</span>
              </span>
            ) : <span className="mt-2 text-[12px] text-faint">Waiting for result</span>}
          </li>
        ))}
      </ul>
      <p className="text-[14px] text-white">
        {scored ? <>Class score <span className="font-display text-[24px] font-semibold tabular-nums text-gold">{final.points}</span> points</> : 'Points appear when the officials sign off the result.'}
      </p>
    </div>
  );
}

function Leaderboard({ view, locked }) {
  const [openRow, setOpenRow] = useState(null);
  if (locked) {
    return (
      <div className={`${PANEL} px-6 py-10 text-center`}>
        <p className="font-display text-[18px] font-semibold text-white">Leaderboard locked</p>
        <p className="mx-auto mt-2 max-w-[50ch] text-[14px] text-muted">Pick a team for all {view.reveal.total} classes to reveal results and the leaderboard. You have {view.reveal.picked} of {view.reveal.total} picked.</p>
      </div>
    );
  }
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
