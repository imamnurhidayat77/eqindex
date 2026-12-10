'use client';
// List your horse on EQX (Imam 2026-12-11): EQX's own flow, no detour via
// EQIndex. Step 1 picks the horse (one entered on EQEvents, an EQIndex
// horse, or one typed in), step 2 the listing, step 3 photos. Rules live in
// the API (POST /api/eqx/listings): verified owner goes live, anyone else
// sends a claim with the listing, horses not on EQIndex wait for review.
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../../components/auth';
import { AREA, FIELD, FormField } from '../../../components/AdminForm';
import { ListingFields, ManualHorseFields, Photos, listingBody, listingDraft, manualHorse } from '../../../components/eqx/ListingForm';
import { BTN, BTN_GHOST, BTN_PRIMARY, H1, SUB } from '../../../lib/tokens';
import { horseHint } from '../../../lib/eqx.mjs';
import { eqxCall } from '../../../lib/eqx-api';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';
const STEPS = ['Horse', 'Listing', 'Photos'];
const RELATIONS = [
  ['owner', 'I own it'], ['co_owner', 'I co-own it'], ['agent', 'I sell it for the owner'],
];

function Stepper({ step }) {
  return (
    <ol className="mb-6 flex items-center gap-2 text-[13px]" aria-label="Steps">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const state = n < step ? 'done' : n === step ? 'now' : 'next';
        return (
          <li key={s} className="flex items-center gap-2" aria-current={state === 'now' ? 'step' : undefined}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${state === 'next' ? 'border border-line text-faint' : 'bg-gold text-black'}`}>
              {state === 'done' ? '✓' : n}
            </span>
            <span className={state === 'now' ? 'font-medium text-white' : 'text-muted'}>{s}</span>
            {n < STEPS.length && <span aria-hidden="true" className="mx-1 h-px w-6 bg-line sm:w-10" />}
          </li>
        );
      })}
    </ol>
  );
}

// Why an EQIndex horse cannot be picked, or null.
const blockedWhy = (h) => (h.listed ? 'Already on EQX' : h.owner === 'other' ? 'Has a verified owner' : null);

function HorseOption({ title, hint, badge, blocked, onPick }) {
  return (
    <button type="button" onClick={onPick} disabled={!!blocked}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-ink px-4 py-3 text-left transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-white/30 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-line disabled:active:scale-100 motion-reduce:active:scale-100">
      <span className="min-w-0">
        <span className="block font-semibold text-white [overflow-wrap:anywhere]">{title}</span>
        {hint && <span className="mt-0.5 block text-[12px] text-muted">{hint}</span>}
      </span>
      <span className="shrink-0 text-[12px] text-muted">{blocked || badge || 'Choose →'}</span>
    </button>
  );
}

// Horses this member entered on EQEvents: quickest pick.
function EventsHorses({ rows, onPick }) {
  if (!rows?.length) return null;
  return (
    <section aria-labelledby="ev-h" className="mb-6">
      <h2 id="ev-h" className="mb-1 text-[15px] font-semibold text-white">Your horses from EQEvents</h2>
      <p className="mb-3 text-[13px] text-muted">Horses you entered in shows.</p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {rows.map((r) => {
          const shows = r.shows ? `Entered at ${r.shows} ${r.shows === 1 ? 'show' : 'shows'}` : 'Saved horse';
          return (
            <li key={r.name}>
              <HorseOption title={r.horse?.name || r.name} blocked={r.horse && blockedWhy(r.horse)}
                hint={r.horse ? `${shows} · ${horseHint(r.horse)}` : `${shows} · not on EQIndex yet`}
                badge={r.horse?.owner === 'you' ? 'Your horse →' : null}
                onPick={() => onPick(r.horse ? { kind: 'eqindex', horse: r.horse } : { kind: 'manual', horse: manualHorse({ name: r.name }) })} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SearchHorses({ onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const timer = useRef(null);
  const seq = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  function search(v) {
    setQ(v); setErr('');
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setRows(null); setBusy(false); return; }
    setBusy(true);
    const mine = ++seq.current;
    timer.current = setTimeout(async () => {
      try {
        const data = await eqxCall(`/api/eqx/horse-search?q=${encodeURIComponent(v.trim())}`);
        if (mine === seq.current) setRows(data);
      } catch (e) { if (mine === seq.current) setErr(e.message); }
      if (mine === seq.current) setBusy(false);
    }, 250);
  }
  return (
    <section aria-labelledby="search-h" className="mb-6">
      <h2 id="search-h" className="mb-1 text-[15px] font-semibold text-white">Find it on EQIndex</h2>
      <p className="mb-3 text-[13px] text-muted">Buyers see its real competition record with the listing.</p>
      <div className="relative">
        <input className={`${FIELD} h-11 w-full pr-24 text-[15px]`} type="search" value={q} onChange={(e) => search(e.target.value)}
          placeholder="Horse name" aria-label="Search EQIndex horses" autoComplete="off" />
        <span aria-live="polite" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-faint">
          {busy ? 'Searching…' : rows ? `${rows.length} found` : ''}
        </span>
      </div>
      {err && <p role="alert" className="mt-2 text-[13px] text-blood">{err}</p>}
      {rows && !busy && (rows.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {rows.map((h) => (
            <li key={h.id}>
              <HorseOption title={h.name} hint={horseHint(h)} blocked={blockedWhy(h)} badge={h.owner === 'you' ? 'Your horse →' : null}
                onPick={() => onPick({ kind: 'eqindex', horse: h })} />
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-[13px] text-muted">No EQIndex horse called “{q.trim()}”. Add it by hand below.</p>)}
    </section>
  );
}

function StepHorse({ events, onPick }) {
  const [manual, setManual] = useState(null);
  const [err, setErr] = useState('');
  function next(e) {
    e.preventDefault();
    if (!manual.name.trim()) { setErr('Add the horse’s name'); return; }
    onPick({ kind: 'manual', horse: manual });
  }
  return (
    <div className={PANEL}>
      <EventsHorses rows={events} onPick={onPick} />
      <SearchHorses onPick={onPick} />
      <section aria-labelledby="manual-h" className="border-t border-line pt-5">
        {manual ? (
          <form onSubmit={next} noValidate>
            <h2 id="manual-h" className="mb-1 text-[15px] font-semibold text-white">Your horse’s details</h2>
            <p className="mb-4 text-[13px] text-muted">It shows as “Not on EQIndex yet”, and our team checks it before it goes live.</p>
            <ManualHorseFields value={manual} onChange={setManual} />
            {err && <p role="alert" className="mt-3 text-[13px] text-blood">{err}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="submit" className={BTN_PRIMARY}>Continue</button>
              <button type="button" className={BTN_GHOST} onClick={() => setManual(null)}>Cancel</button>
            </div>
          </form>
        ) : (
          <button type="button" id="manual-h" className={BTN} onClick={() => setManual(manualHorse())}>My horse is not on EQIndex</button>
        )}
      </section>
    </div>
  );
}

function PickedHorse({ pick, onChange }) {
  const h = pick.horse;
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-ink px-4 py-3">
      <div className="min-w-0">
        <p className="font-semibold text-white [overflow-wrap:anywhere]">{h.name}</p>
        <p className="text-[12px] text-muted">{pick.kind === 'eqindex' ? `On EQIndex · ${horseHint(h)}` : 'Not on EQIndex yet · checked by our team'}</p>
      </div>
      <button type="button" className={BTN_GHOST} onClick={onChange}>Change horse</button>
    </div>
  );
}

function StepListing({ pick, user, onBack, onDone }) {
  const needsClaim = pick.kind === 'eqindex' && pick.horse.owner !== 'you' && user.role !== 'ADMIN';
  const [f, setF] = useState(() => listingDraft(null, user));
  const [claim, setClaim] = useState({ relation: '', esnz_number: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const body = listingBody(f);
    if (body.error) { setErr(body.error); return; }
    if (needsClaim && !claim.relation) { setErr('Tell us how you are linked to the horse'); return; }
    setBusy(true); setErr('');
    try {
      const horse = pick.kind === 'eqindex' ? { horse_id: pick.horse.id } : { horse: pick.horse };
      onDone(await eqxCall('/api/eqx/listings', { method: 'POST', body: { ...body, ...horse, ...(needsClaim ? { claim } : {}) } }));
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className={PANEL} noValidate>
      <PickedHorse pick={pick} onChange={onBack} />
      {needsClaim && (
        <fieldset className="mb-6 rounded-lg border border-line p-4">
          <legend className="px-1 text-[13px] font-medium text-body">How are you linked to {pick.horse.name}?</legend>
          <p className="mb-3 text-[12px] text-faint">We check this once. After that your listings for this horse go live straight away.</p>
          <div className="mb-4 flex flex-wrap gap-2">
            {RELATIONS.map(([k, label]) => (
              <label key={k} className={`cursor-pointer rounded-md border px-3 py-2 text-sm transition-[border-color,color] duration-150 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-white/15 ${claim.relation === k ? 'border-muted bg-card2 text-white' : 'border-line text-body hover:text-white'}`}>
                <input type="radio" name="relation" value={k} checked={claim.relation === k} onChange={() => setClaim({ ...claim, relation: k })} className="sr-only" />{label}
              </label>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="ESNZ number" optional><input className={FIELD} maxLength={40} value={claim.esnz_number} onChange={(e) => setClaim({ ...claim, esnz_number: e.target.value })} /></FormField>
            <FormField label="Note for our team" optional className="lg:col-span-2"><textarea className={AREA} rows={1} maxLength={500} value={claim.note} onChange={(e) => setClaim({ ...claim, note: e.target.value })} /></FormField>
          </div>
        </fieldset>
      )}
      <ListingFields value={f} onChange={setF} />
      {err && <p role="alert" className="mt-4 text-[13px] text-blood">{err}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : 'Save and add photos'}</button>
        <button type="button" className={BTN_GHOST} onClick={onBack} disabled={busy}>Back</button>
      </div>
    </form>
  );
}

function StepPhotos({ listing, onChange }) {
  const live = listing.status === 'live';
  return (
    <div className={PANEL}>
      <p role="status" className={`mb-5 rounded-lg border px-4 py-3 text-sm ${live ? 'border-moss/40 bg-greenbg text-body' : 'border-line bg-ink text-body'}`}>
        {live ? `${listing.title} is live on EQX.`
          : listing.claim ? `Sent. Our team checks your claim and the listing together, usually within a day. We email you when it is live.`
            : `Sent. Our team checks the listing, usually within a day. We email you when it is live.`}
      </p>
      <h2 className="mb-1 text-[15px] font-semibold text-white">Add photos</h2>
      <p className="mb-4 text-[13px] text-muted">Listings with photos get far more messages. A clear side-on photo makes a good cover.</p>
      <Photos listing={listing} onChange={(ph) => onChange({ ...listing, ...ph })} />
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/eqx/mine" className={`${BTN_PRIMARY} no-underline`}>Done, see my listings</Link>
        {live && <Link href={`/eqx/horse/${listing.slug}`} className={`${BTN} no-underline`}>View listing</Link>}
      </div>
    </div>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ListYourHorse() {
  const { user, loading } = useAuth();
  const router = useRouter();
  // ?horse=<EQIndex horse id> (from a horse's profile): start at step 2.
  const preset = useSearchParams().get('horse');
  const here = preset ? `/eqx/list?horse=${preset}` : '/eqx/list';
  const [events, setEvents] = useState(null);
  const [pick, setPick] = useState(null);
  const [listing, setListing] = useState(null);
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(here)}`);
  }, [loading, user]);
  useEffect(() => {
    if (user) eqxCall('/api/eqx/my-horses').then(setEvents).catch(() => setEvents([]));
  }, [user?.id]);
  useEffect(() => {
    if (!user || !UUID_RE.test(preset || '')) return;
    eqxCall(`/api/eqx/horse-search?id=${preset}`).then(([h]) => {
      if (h && !blockedWhy(h)) setPick((p) => p || { kind: 'eqindex', horse: h });
    }).catch(() => {});
  }, [user?.id, preset]);
  const step = listing ? 3 : pick ? 2 : 1;
  useEffect(() => { window.scrollTo({ top: 0 }); }, [step]);

  return (
    <div>
      <header className="mb-5">
        <h1 className={H1}>List your horse</h1>
        <p className={`${SUB} mb-0`}>For sale, lease or syndication. Free to list, and buyers talk to you directly.</p>
      </header>
      <Stepper step={step} />
      {loading || !user ? <div className={`${PANEL} h-72 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : step === 1 ? <StepHorse events={events} onPick={setPick} />
          : step === 2 ? <StepListing pick={pick} user={user} onBack={() => setPick(null)} onDone={setListing} />
            : <StepPhotos listing={listing} onChange={setListing} />}
    </div>
  );
}

export default function ListYourHorsePage() {
  return <Suspense fallback={null}><ListYourHorse /></Suspense>;
}
