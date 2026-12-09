'use client';
// One show, one workspace (ESNZ spec 6.1): lifecycle tabs Overview, Build,
// Entries, Communications, Sponsors, Volunteers, Run event, Pick Six, Results, Finance, Close, and the build
// checklist beside every tab so the organiser always sees what is missing
// and what comes next. Each person sees the tabs their role allows.
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { H1 } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtRange, nzDateTime } from '../../lib/dates';
import { SHOW_TABS, nextStep, nzd } from '../../lib/organizer.mjs';
import { Note, Stat, StateTag, SECTION_TITLE } from './bits';
import { useShell, switchTab } from './Shell';
import BuildTab from './BuildTab';
import EntriesTab from './EntriesTab';
import { CommsTab, FinanceTab, CloseTab } from './OfficeTabs';
import { RunTab, ResultsTab } from './RunTabs';
import VolunteersTab from './VolunteersTab';
import SponsorsTab from './SponsorsTab';
import PickSixTab from './PickSixTab';

// Which tabs each ability opens. view = everyone on the show.
const TAB_NEEDS = { overview: 'view', build: 'manage', entries: 'entries', communications: 'manage', sponsors: 'manage', volunteers: 'manage', run: 'view', picksix: 'manage', results: 'view', finance: 'manage', close: 'manage' };
// What the sidebar shows for the open show.
export const shellShow = (view, id) => ({ id, name: view.show.name, state: view.show.state, steps: view.steps, tabs: SHOW_TABS.filter(([k]) => view.can[TAB_NEEDS[k]]) });
const TAB_BTN = 'whitespace-nowrap border-b-2 px-1 pb-3 pt-1 text-[14px] font-medium cursor-pointer transition-colors duration-150 ease-out';

export default function ShowWorkspace() {
  const { id } = useParams();
  const search = useSearchParams();
  const call = useAdminApi();
  const live = useLiveConsole();
  const [view, setView] = useState(null);
  const [err, setErr] = useState('');
  // Tabs opened once stay mounted (hidden), so going back to one is instant.
  const [seen, setSeen] = useState(() => new Set());
  const load = useCallback(async () => {
    try { setView(await call(`${live.api}/shows/${id}`)); setErr(''); }
    catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const { setShow } = useShell();
  useEffect(() => {
    if (!view) return undefined;
    setShow(shellShow(view, id));
    return () => setShow(null);
  }, [view, id, setShow]);

  const wantedTab = search.get('tab') || 'overview';
  useEffect(() => { setSeen((s) => (s.has(wantedTab) ? s : new Set(s).add(wantedTab))); }, [wantedTab]);

  if (!view) return err ? <Note err={err} /> : <WorkspaceSkeleton />;
  const tabs = SHOW_TABS.filter(([k]) => view.can[TAB_NEEDS[k]]);
  const wanted = wantedTab;
  const tab = tabs.some(([k]) => k === wanted) ? wanted : tabs[0][0];
  const setTab = (k) => switchTab(id, k);
  const { show } = view;
  const props = { view, reload: load, setTab, showId: id };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="eyebrow flex flex-wrap items-center gap-3">
            <span>{fmtRange(show.date_start, show.date_end)} · {show.venue}</span>
            <StateTag state={show.state} live={view.classes.some((c) => c.status === 'live')} />
          </p>
          <h1 className={`mt-4 max-w-[1000px] [overflow-wrap:anywhere] ${H1} text-white`}>{show.name}</h1>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <a className={`${BTN} inline-flex h-10 items-center px-4 text-[14px] no-underline`} href={`/enter/${id}`} target="_blank" rel="noopener noreferrer">
            {show.state === 'draft' ? 'Preview show page ↗' : 'Show page ↗'}
          </a>
          {show.state === 'draft' && view.can.manage && <PublishButton view={view} reload={load} />}
        </div>
      </div>

      <div role="tablist" aria-label="Show sections" className="mt-8 flex gap-6 overflow-x-auto border-b border-line lg:hidden">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`${TAB_BTN} ${tab === k ? 'border-white text-white' : 'border-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>

      <div className={`mt-8 grid items-start gap-8 lg:mt-10 ${tab === 'overview' ? 'xl:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <div className="min-w-0">
          {tabs.filter(([k]) => k === tab || seen.has(k)).map(([k]) => {
            const Panel = PANELS[k];
            return <div key={k} hidden={k !== tab}><Panel {...props} /></div>;
          })}
        </div>
        {tab === 'overview' && <Checklist steps={view.steps} onGo={view.can.manage ? setTab : null} />}
      </div>
    </>
  );
}

const PANELS = { overview: OverviewTab, build: BuildTab, entries: EntriesTab, communications: CommsTab, sponsors: SponsorsTab, volunteers: VolunteersTab, run: RunTab, picksix: PickSixTab, results: ResultsTab, finance: FinanceTab, close: CloseTab };

function WorkspaceSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading show" className="animate-pulse motion-reduce:animate-none">
      <div className="h-3 w-48 bg-card2" />
      <div className="mt-4 h-9 w-96 max-w-full bg-card2" />
      <div className="mt-10 grid gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 border border-line bg-card" />)}</div>
      <div className="mt-6 h-48 border border-line bg-card" />
    </div>
  );
}

// Persistent progress: done, needs attention, and what comes next.
function Checklist({ steps, onGo }) {
  const next = nextStep(steps);
  return (
    <aside className="border border-line bg-card p-5 lg:sticky lg:top-24" aria-label="Show progress">
      <p className="eyebrow">Progress · {steps.filter((s) => s.done).length} of {steps.length}</p>
      <ol className="mt-4 space-y-3">
        {steps.map((s) => (
          <li key={s.key} className="flex gap-3">
            <span aria-hidden="true" className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
              s.done ? 'border-moss bg-moss/15 text-moss' : s === next ? 'border-white text-white' : 'border-line text-faint'}`}>{s.done ? '✓' : ''}</span>
            <div className="min-w-0">
              {onGo ? (
                <button type="button" onClick={() => onGo(s.tab)} className={`text-left text-[14px] cursor-pointer hover:underline ${s.done ? 'text-muted' : 'text-white'}`}>
                  {s.label}<span className="sr-only">{s.done ? ', done' : ', not done'}</span>
                </button>
              ) : <span className={`text-[14px] ${s.done ? 'text-muted' : 'text-white'}`}>{s.label}</span>}
              {s === next && s.issues.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {s.issues.slice(0, 4).map((t) => <li key={t} className="text-[12px] leading-snug text-muted">{t}</li>)}
                  {s.issues.length > 4 && <li className="text-[12px] text-faint">and {s.issues.length - 4} more</li>}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function PublishButton({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const blocked = view.steps.filter((s) => ['basics', 'programme', 'entries', 'team'].includes(s.key) && !s.done).length;
  async function publish() {
    setBusy(true); setErr('');
    try { await call(`${live.api}/shows/${view.show.id}/publish`, { method: 'POST' }); await reload(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <>
      <button className={`${BTN_PRIMARY} inline-flex h-10 items-center px-5 text-[14px]`} onClick={publish} disabled={busy || blocked > 0}
        aria-describedby={blocked ? 'publish-hint' : undefined}>{busy ? 'Publishing…' : 'Publish show'}</button>
      {blocked > 0 && <span id="publish-hint" className="basis-full text-right text-[12px] text-muted">{blocked} build {blocked === 1 ? 'step' : 'steps'} to finish before publishing</span>}
      {err && <span className="basis-full text-right"><Note err={err} /></span>}
    </>
  );
}

function OverviewTab({ view, setTab }) {
  const { show, orders, classes, notices } = view;
  const liveNow = classes.filter((c) => c.status === 'live');
  const official = classes.filter((c) => c.status === 'official').length;
  const next = nextStep(view.steps);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Paid entries" value={orders.paid} sub={orders.unpaid ? `${orders.unpaid} not paid yet` : 'None waiting for payment'} />
        <Stat label="Taken" value={nzd(orders.paid_cents)} sub={orders.unpaid_cents ? `${nzd(orders.unpaid_cents)} still owed` : undefined} />
        <Stat label="Classes" value={classes.length} sub={`${classes.filter((c) => c.entries_open).length} open for entry`} />
        <Stat label="Official" value={`${official}/${classes.length}`} sub={liveNow.length ? `${liveNow.length} running now` : 'None running'} />
      </div>
      {next && (
        <section className={`${CARD} mt-6`}>
          <p className="eyebrow">What's next</p>
          <h2 className={`${SECTION_TITLE} mt-2`}>{next.label}</h2>
          {next.issues.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-[14px] text-body">{next.issues.slice(0, 6).map((t) => <li key={t}>{t}</li>)}</ul>}
          {view.can.manage && <button className={`${BTN} mt-4`} onClick={() => setTab(next.tab)}>Go to {next.tab === 'overview' ? 'publish' : next.tab}</button>}
        </section>
      )}
      {liveNow.length > 0 && (
        <section className={CARD}>
          <p className="eyebrow">Running now</p>
          <ul className="mt-3 divide-y divide-line">
            {liveNow.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <span className="text-white">{c.name}<span className="ml-2 text-[13px] text-muted">{c.ring || ''}</span></span>
                <Link className="text-[13px] text-body" href={`/organizer/live/${c.id}`}>Open console</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={CARD}>
        <p className="eyebrow">Show details</p>
        <dl className="mt-3 grid gap-x-8 gap-y-3 text-[14px] sm:grid-cols-2">
          <Row k="Organiser" v={show.organizer_name || '—'} />
          <Row k="Contact" v={[show.contact_name, show.contact_phone, show.contact_email].filter(Boolean).join(' · ') || '—'} />
          <Row k="Entries" v={show.closes_at ? `${show.opens_at ? `open ${nzDateTime(show.opens_at)}, ` : ''}close ${nzDateTime(show.closes_at)}` : 'No closing time set'} />
          <Row k="Scoring" v={show.combined_roles ? 'Organiser may score and sign off (small show)' : 'Separate scorer and verifier'} />
          {show.published_at && show.published_at !== 'before-console' && <Row k="Published" v={nzDateTime(show.published_at)} />}
          {notices.length > 0 && <Row k="Notices" v={`${notices.length} live on the show page`} />}
        </dl>
      </section>
    </>
  );
}

const Row = ({ k, v }) => (
  <div className="min-w-0"><dt className="eyebrow">{k}</dt><dd className="mt-1 text-body [overflow-wrap:anywhere]">{v}</dd></div>
);
