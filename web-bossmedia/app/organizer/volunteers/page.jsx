'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { nzdc, studio, studioFetch } from '../../../lib/studio';
import { useAuthed } from '../../../lib/use-authed';
import { SiteFooter, SiteHeader } from '../../../components/figma';
import SearchSelect from '../../../components/SearchSelect';
import { useConfirm } from '../../../components/ConfirmModal';
import OrganizerHeader from '../../../components/OrganizerHeader';
import GrantDrawer from '../../../components/GrantDrawer';
import { useDocumentTitle } from '../../../lib/use-document-title';
import { fmtRange } from '../../../lib/format';
import { fmtDay } from '../../../lib/studio-format.mjs';
import { eventStatus } from '../../../lib/organizer-events.mjs';
import { defaultEventId, initialOf, volunteerError } from '../../../lib/volunteers.mjs';
import s from '../../../components/Organizer.module.css';
import { canActAs } from '../../../lib/roles.mjs';

const ROLE_MAX = 200;
const STATUS_LABEL = { live: 'Live now', upcoming: 'Upcoming', past: 'Finished' };

export default function VolunteersPage() {
  useDocumentTitle('Volunteers');
  const { user, loading } = useAuthed();
  const state = loading ? 'loading'
    : !user ? 'login'
    : (canActAs(user, 'ORGANIZER') ? 'ok' : 'denied');

  if (state === 'loading') {
    return <div className="studio-page"><main className="section-gutter st-hero"><p className="eyebrow">Volunteers</p><p style={{ color: '#777' }}>Loading…</p></main></div>;
  }
  if (state !== 'ok') {
    return (
      <div className="studio-page"><main className="section-gutter st-hero">
        <p className="eyebrow">Volunteers</p>
        <h1>{state === 'login' ? 'Sign in first.' : 'Not your dashboard.'}</h1>
        <p>{state === 'login'
          ? <>This page needs an organizer account. <Link href="/register/organizer">Apply here</Link>.</>
          : <>Signed in as {user?.email}. This needs an organizer account.</>}</p>
        {state === 'login' && <p style={{ marginTop: 20 }}><Link href="/login?next=/organizer/volunteers" className="st-btn">Sign in</Link></p>}
      </main></div>
    );
  }
  return <Crew />;
}

function Crew() {
  const [events, setEvents] = useState(null);
  const [eventId, setEventId] = useState('');
  const [roster, setRoster] = useState(null);
  const [signups, setSignups] = useState([]); // the show's one list (EQEvents job sign-ups not on the crew)
  const [history, setHistory] = useState(null);
  const [wallet, setWallet] = useState(undefined);
  const [msg, setMsg] = useState(null);
  const [grantTo, setGrantTo] = useState(null);
  const [allEvents, setAllEvents] = useState(false);
  const [confirmUI, dialog] = useConfirm();

  const loadWallet = useCallback(() => {
    studio.get('/api/my/wallet').then(setWallet).catch(() => setWallet(null));
  }, []);
  const loadHistory = useCallback(() => {
    studio.get('/api/organizer/grants').then((r) => setHistory(r || [])).catch(() => setHistory([]));
  }, []);
  const loadRoster = useCallback((id) => {
    setRoster(null); setSignups([]);
    studioFetch(`/api/organizer/events/${id}/volunteers`).then((j) => { setRoster(j.data || []); setSignups((j.everyone || []).filter((p) => !p.on_crew)); })
      .catch((e) => { setRoster([]); setMsg({ err: true, text: volunteerError(e.message) }); });
  }, []);

  useEffect(() => {
    studio.get('/api/organizer/events').then((r) => {
      setEvents(r || []);
      setEventId(defaultEventId(r || []));
    }).catch((e) => { setEvents([]); setMsg({ err: true, text: volunteerError(e.message) }); });
    loadHistory();
    loadWallet();
  }, [loadHistory, loadWallet]);
  useEffect(() => { if (eventId) loadRoster(eventId); }, [eventId, loadRoster]);

  const event = (events || []).find((e) => e.id === eventId) || null;
  const balance = wallet === undefined ? undefined : Number(wallet?.balance_cents || 0);
  const options = useMemo(() => (events || []).map((ev) => ({
    id: ev.id, label: ev.name, sub: `${fmtRange(ev.date_start, ev.date_end)} · ${STATUS_LABEL[eventStatus(ev)]}`,
  })), [events]);

  async function removeVolunteer(v) {
    const ok = await dialog.confirm({
      title: `Remove ${v.name || v.email} from the crew?`,
      message: 'Balance you already gave stays with them. This only stops new grants for this event.',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      await studio.del(`/api/organizer/events/${eventId}/volunteers/${v.user_id}`);
      setRoster((xs) => (xs || []).filter((x) => x.user_id !== v.user_id));
      setMsg({ text: `${v.name || v.email} is off the crew.` });
    } catch (e) { setMsg({ err: true, text: volunteerError(e.message) }); }
  }

  function onGranted(result, cents) {
    const v = grantTo;
    setGrantTo(null);
    setRoster((xs) => (xs || []).map((x) => (x.user_id === v.user_id ? { ...x, granted_cents: Number(x.granted_cents || 0) + cents } : x)));
    if (result?.balance_cents !== undefined) setWallet((w) => ({ ...(w || {}), balance_cents: result.balance_cents }));
    setMsg({ text: `${nzdc(cents)} sent to ${v.name || v.email}. We emailed them.` });
    loadHistory();
  }

  const crewTotal = (roster || []).reduce((t, v) => t + Number(v.granted_cents || 0), 0);
  const shownHistory = (history || []).filter((h) => allEvents || h.event_id === eventId);

  return (
    <div className="studio-page">
      <SiteHeader />
      <main className="section-gutter">
        <OrganizerHeader active="volunteers" title="Volunteers."
          lead="Share your event commission with the crew. It buys photos, never cash."
          action={(
            <div className={s.balancePill}>
              <span>Your balance</span>
              <strong>{balance === undefined ? '…' : nzdc(balance)}</strong>
            </div>
          )} />
        {confirmUI}
        {msg && <p className={msg.err ? s.alert : s.notice} role={msg.err ? 'alert' : 'status'}>{msg.text}</p>}

        {events === null ? <div className={s.skeleton} aria-busy="true" aria-label="Loading events" /> : !events.length ? (
          <section className={s.empty}>
            <p className={s.emptyEyebrow}>No events yet</p>
            <h2>Crew belongs to an event.</h2>
            <p className={s.emptyLead}>List your show first, then add the people helping run it.</p>
            <Link href="/organizer" className="st-btn">Go to My events</Link>
          </section>
        ) : (
          <>
            <div className={s.eventBar}>
              <div className={s.field}>
                <span id="crew-event-label">Event</span>
                <SearchSelect options={options} value={eventId || null} onChange={(id) => { setEventId(id || ''); setMsg(null); }}
                  placeholder="Pick an event…" clearable={false} labelId="crew-event-label" />
              </div>
              {event && (
                <dl className={s.eventFacts}>
                  <div><dt>Crew</dt><dd>{roster ? roster.length : '…'}</dd></div>
                  <div><dt>Shared here</dt><dd>{roster ? nzdc(crewTotal) : '…'}</dd></div>
                </dl>
              )}
            </div>

            <div className={s.crewLayout}>
              <section className={s.card} aria-labelledby="crew-title">
                <div className={s.cardHead}>
                  <div>
                    <h3 id="crew-title">Crew</h3>
                    <p>Add people by the email they use on Boss Media. We email them when you add them.</p>
                  </div>
                </div>
                {event && <AddVolunteer eventId={eventId} onAdded={(v) => { setRoster((xs) => [...(xs || []), v]); setMsg({ text: `${v.name || v.email} is on the crew. We emailed them.` }); }} />}
                {roster === null ? <div className={s.skeletonSmall} aria-busy="true" aria-label="Loading crew" /> : !roster.length ? (
                  <p className={s.crewEmpty}>No one on this event’s crew yet. Add your gate crew, ring stewards and scorers above.</p>
                ) : (
                  <ul className={s.crewList}>
                    {roster.map((v) => (
                      <li key={v.user_id} className={s.crewRow}>
                        <span className={s.avatar} aria-hidden="true">{initialOf(v.name, v.email)}</span>
                        <div className={s.crewWho}>
                          <strong>{v.name || v.email}</strong>
                          <span>{[v.note, v.name ? v.email : null].filter(Boolean).join(' · ')}</span>
                        </div>
                        <div className={s.crewShared}><span>Given</span><strong>{nzdc(v.granted_cents || 0)}</strong></div>
                        <div className={s.crewActions}>
                          <button type="button" className={`${s.action} ${s.actionPrimary}`} onClick={() => setGrantTo(v)}
                            disabled={balance !== undefined && balance < 100}>Give balance</button>
                          <button type="button" className={s.action} onClick={() => removeVolunteer(v)}
                            aria-label={`Remove ${v.name || v.email}`}>Remove</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {signups.length > 0 && (
                  <>
                    <h4 className={s.signupsTitle}>Signed up on EQEvents</h4>
                    <p className={s.signupsNote}>The show&apos;s volunteer jobs. Add someone to the crew to give them balance; they need an account with the email they gave.</p>
                    <ul className={s.crewList}>
                      {signups.map((p) => (
                        <li key={p.key} className={s.crewRow}>
                          <span className={s.avatar} aria-hidden="true">{initialOf(p.name, p.email)}</span>
                          <div className={s.crewWho}>
                            <strong>{p.name}</strong>
                            <span>{[p.jobs.map((j) => j.title).join(', '), p.email].filter(Boolean).join(' · ')}</span>
                          </div>
                          <div className={s.crewShared}><span>Account</span><strong>{p.user_id ? 'Yes' : 'Not yet'}</strong></div>
                          <div className={s.crewActions}>
                            {p.user_id && <AddSignup eventId={eventId} person={p} onAdded={() => { loadRoster(eventId); setMsg({ text: `${p.name} is on the crew. We emailed them.` }); }} />}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className={s.card} aria-labelledby="history-title">
                <div className={s.cardHead}>
                  <div>
                    <h3 id="history-title">Given so far</h3>
                    <p>{allEvents ? 'All your events' : 'This event'}</p>
                  </div>
                  <div className={s.segment} role="group" aria-label="Show grants for">
                    <button type="button" aria-pressed={!allEvents} onClick={() => setAllEvents(false)}>This event</button>
                    <button type="button" aria-pressed={allEvents} onClick={() => setAllEvents(true)}>All</button>
                  </div>
                </div>
                {history === null ? <div className={s.skeletonSmall} aria-busy="true" aria-label="Loading grants" /> : !shownHistory.length ? (
                  <p className={s.crewEmpty}>Nothing given yet. Use Give balance next to a crew member.</p>
                ) : (
                  <ul className={s.historyList}>
                    {shownHistory.map((h, i) => (
                      <li key={`${h.created_at}-${i}`}>
                        <div>
                          <strong>{h.name || h.email}</strong>
                          <span>{[allEvents ? h.event_name : null, h.reason, fmtDay(h.created_at)].filter(Boolean).join(' · ')}</span>
                        </div>
                        <b>{nzdc(Math.abs(Number(h.amount_cents)))}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </main>
      <SiteFooter />
      {grantTo && event && (
        <GrantDrawer volunteer={grantTo} event={event} balanceCents={balance}
          onClose={() => setGrantTo(null)} onGranted={onGranted} />
      )}
    </div>
  );
}

// Puts an EQEvents job sign-up on the crew (same route as adding by email).
function AddSignup({ eventId, person, onAdded }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add() {
    setBusy(true); setError('');
    try { await studio.post(`/api/organizer/events/${eventId}/volunteers`, { email: person.email }); onAdded(); }
    catch (e) { setError(volunteerError(e.message)); setBusy(false); }
  }
  return (
    <>
      <button type="button" className={s.action} onClick={add} disabled={busy} aria-label={`Add ${person.name} to the crew`}>{busy ? 'Adding…' : 'Add to crew'}</button>
      {error && <span role="alert" className={s.signupsError}>{error}</span>}
    </>
  );
}

function AddVolunteer({ eventId, onAdded }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add(e) {
    e.preventDefault();
    if (busy) return;
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { setError('Enter their email, like name@example.nz.'); return; }
    setBusy(true); setError('');
    try {
      const r = await studio.post(`/api/organizer/events/${eventId}/volunteers`, { email: em, note: role.trim() || undefined });
      onAdded({ granted_cents: 0, ...(r?.data || r) });
      setEmail(''); setRole('');
    } catch (err) { setError(volunteerError(err.message)); }
    setBusy(false);
  }

  return (
    <form className={s.addRow} onSubmit={add} noValidate>
      <label className={s.field} htmlFor="crew-email">
        <span>Email</span>
        <input id="crew-email" type="email" value={email} autoComplete="off" placeholder="volunteer@example.nz"
          onChange={(e) => { setEmail(e.target.value); setError(''); }}
          aria-invalid={error ? true : undefined} aria-describedby={error ? 'crew-email-err' : undefined} />
      </label>
      <label className={s.field} htmlFor="crew-role">
        <span>Role <em>Optional</em></span>
        <input id="crew-role" type="text" value={role} maxLength={ROLE_MAX} placeholder="e.g. Gate, Ring steward"
          onChange={(e) => setRole(e.target.value)} />
      </label>
      <button type="submit" className={`st-btn ${s.press}`} disabled={busy}>{busy ? 'Adding…' : 'Add to crew'}</button>
      {error && <p id="crew-email-err" className={s.fieldError} role="alert">{error}</p>}
    </form>
  );
}
