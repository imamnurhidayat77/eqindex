'use client';
// New / edit event form for organizers, in a side drawer (bottom sheet on
// phones). Validates per field before calling the API so the organizer sees
// what is missing next to the field, not as one red line above the form.
// A new show first checks for events that already exist (claim instead of a
// copy) and is submitted for Boss Media review. Once approved, name, venue
// and dates are locked (Imam, 2026-11-29).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { studio } from '../lib/studio';
import { useFocusTrap } from '../lib/focus-trap';
import { fmtRange } from '../lib/format';
import { NZ_REGIONS } from '../lib/nz-regions.mjs';
import {
  EMPTY_EVENT, EVENT_LIMITS, changedFields, eventDays, eventSaveError, formFromEvent, validateEvent,
} from '../lib/organizer-events.mjs';
import SearchSelect from './SearchSelect';
import { Icon } from './figma';
import s from './Organizer.module.css';

const REGION_OPTIONS = NZ_REGIONS.map((r) => ({ id: r, label: r }));
const FIELD_ORDER = ['name', 'venue', 'date_start', 'date_end', 'description'];
const LOCKED_FIELDS = ['name', 'venue', 'date_start', 'date_end'];
const MATCH_DEBOUNCE_MS = 400;
const MATCH_MIN_NAME = 3;

export default function EventFormDrawer({ event = null, share = 'a share', onClose, onSaved, onClaimed }) {
  const editing = !!event;
  // Approved events keep their identity: name, venue and dates are read-only.
  const locked = editing && !event.review_status;
  const initial = useMemo(() => (event ? formFromEvent(event) : EMPTY_EVENT), [event]);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [matches, setMatches] = useState([]);
  const [claiming, setClaiming] = useState(null);
  const rootRef = useRef(null);
  const dirty = Object.keys(changedFields(initial, form)).length > 0;

  const requestClose = () => {
    if (busy) return;
    if (dirty && !askDiscard) { setAskDiscard(true); return; }
    onClose();
  };
  // Stable handler: a new function each render would re-run the trap and steal focus while typing.
  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;
  const onEscape = useCallback(() => {
    // Escape inside an open region list closes the list, not the drawer.
    if (rootRef.current?.querySelector('.ss-panel')) return;
    closeRef.current();
  }, []);
  useFocusTrap(rootRef, { onClose: onEscape });

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Look for the same show before the organizer creates a copy of it.
  useEffect(() => {
    if (editing) return undefined;
    const name = form.name.trim();
    if (name.length < MATCH_MIN_NAME && !form.date_start) { setMatches([]); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      const q = new URLSearchParams({ name, date_start: form.date_start || '', venue: form.venue.trim(), region: form.region || '' });
      studio.get(`/api/organizer/events/match?${q}`)
        .then((rows) => { if (live) setMatches(Array.isArray(rows) ? rows : []); })
        .catch(() => { if (live) setMatches([]); });
    }, MATCH_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [editing, form.name, form.date_start, form.venue, form.region]);

  async function claim(m) {
    if (claiming) return;
    setClaiming(m.id); setServerError('');
    try {
      const r = await studio.post(`/api/organizer/events/${m.id}/claim`, {});
      onClaimed?.(r?.data || r);
    } catch (err) {
      setServerError(err.message || 'Could not send your claim. Try again.');
      setClaiming(null);
    }
  }

  const set = (key, value) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      // A one-day show is the common case: follow the first day until the
      // organizer picks a different last day.
      if (key === 'date_start' && (!f.date_end || f.date_end === f.date_start || f.date_end < value)) {
        next.date_end = value;
      }
      return next;
    });
    setErrors((e) => {
      const next = { ...e, [key]: undefined };
      if (key === 'date_start') next.date_end = undefined;
      return next;
    });
    setServerError('');
    setAskDiscard(false);
  };

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const found = validateEvent(form);
    setErrors(found);
    const firstBad = FIELD_ORDER.find((k) => found[k]);
    if (firstBad) {
      rootRef.current?.querySelector(`[name="${firstBad}"]`)?.focus();
      return;
    }
    setBusy(true); setServerError('');
    try {
      let saved;
      if (editing) {
        const patch = changedFields(initial, form);
        if (!Object.keys(patch).length) { onClose(); return; }
        saved = await studio.patch(`/api/organizer/events/${event.id}`, patch);
      } else {
        const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, String(v).trim()]));
        saved = await studio.post('/api/organizer/events', body);
      }
      onSaved(saved?.data || saved, editing ? (event.review_status === 'rejected' ? 'resubmitted' : 'updated') : 'created');
    } catch (err) {
      setServerError(eventSaveError(err.message));
      setBusy(false);
    }
  }

  const days = eventDays(form.date_start, form.date_end);
  const fieldProps = (key) => ({
    name: key,
    id: `ev-${key}`,
    value: form[key],
    readOnly: locked && LOCKED_FIELDS.includes(key) ? true : undefined,
    onChange: (e) => set(key, e.target.value),
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `ev-${key}-err` : undefined,
  });
  const err = (key) => errors[key] && <span id={`ev-${key}-err`} className={s.fieldError}>{errors[key]}</span>;

  return (
    <div className={s.scrim} onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
      <div ref={rootRef} className={s.drawer} role="dialog" aria-modal="true" aria-labelledby="ev-title">
        <form className={s.drawerForm} onSubmit={submit} noValidate>
          <header className={s.drawerHead}>
            <p className={s.drawerEyebrow}>{editing ? 'Edit event' : 'New event'}</p>
            <h2 id="ev-title">{editing ? event.name : 'List a show'}</h2>
            {!editing && <p>Boss Media checks new shows before they go public, usually within a day. Once live, you earn {share} of every photo, video and credit sale at it.</p>}
            {event?.review_status === 'rejected' && <p>Not approved{event.review_note ? `: ${event.review_note}` : '.'} Saving your changes sends it for review again.</p>}
          </header>

          <div className={s.drawerBody}>
            {serverError && <p className={s.formAlert} role="alert">{serverError}</p>}
            {locked && <p className={s.lockNote}>Name, venue and dates are locked now that Boss Media has approved this event. Email us if they need to change.</p>}

            <fieldset className={s.group}>
              <legend>The show</legend>
              <label className={s.field} htmlFor="ev-name">
                <span>Event name</span>
                <input type="text" {...fieldProps('name')} maxLength={EVENT_LIMITS.name}
                  placeholder="e.g. Brookby Summer Show Jumping" autoComplete="off" />
                {err('name')}
              </label>
              <label className={s.field} htmlFor="ev-venue">
                <span>Venue</span>
                <input type="text" {...fieldProps('venue')} maxLength={EVENT_LIMITS.venue}
                  placeholder="e.g. Brookby Equestrian Centre" autoComplete="off" />
                {err('venue')}
              </label>
              <div className={s.field}>
                <span id="ev-region-label">Region <em>Optional</em></span>
                <SearchSelect options={REGION_OPTIONS} value={form.region || null}
                  onChange={(id) => set('region', id || '')} placeholder="Pick a region…" labelId="ev-region-label" />
              </div>
            </fieldset>

            <fieldset className={s.group}>
              <legend>Dates</legend>
              <div className={s.dateRow}>
                <label className={s.field} htmlFor="ev-date_start">
                  <span>First day</span>
                  <input type="date" {...fieldProps('date_start')} />
                  {err('date_start')}
                </label>
                <label className={s.field} htmlFor="ev-date_end">
                  <span>Last day</span>
                  <input type="date" {...fieldProps('date_end')} min={form.date_start || undefined} />
                  {err('date_end')}
                </label>
              </div>
              <p className={s.dateSummary} aria-live="polite">
                {days ? `${days === 1 ? 'One-day event' : `${days}-day event`} · ${fmtRange(form.date_start, form.date_end)}` : 'Same day for both if it is a one-day show.'}
              </p>
            </fieldset>

            {!editing && matches.length > 0 && (
              <section className={s.matchBox} aria-labelledby="ev-match-title">
                <h3 id="ev-match-title">Already on Boss Media?</h3>
                <p>If your show is listed, claim it instead of creating a copy. Its earlier sales count too, up to 90 days after the show.</p>
                <ul className={s.matchList}>
                  {matches.map((m) => (
                    <li key={m.id} className={s.matchItem}>
                      <div>
                        <strong>{m.name}</strong>
                        <span>{[m.venue, fmtRange(m.date_start, m.date_end || m.date_start)].filter(Boolean).join(' · ')}</span>
                        {m.linked === 'other' && <span>Linked to another organizer. Claim it if you run this show.</span>}
                      </div>
                      {m.linked === 'you' ? <span className={s.chip}>Yours</span>
                        : m.claim_pending ? <span className={s.chip}>Claim sent</span>
                        : (
                          <button type="button" className={s.action} onClick={() => claim(m)} disabled={!!claiming}>
                            {claiming === m.id ? 'Sending…' : 'This is my show'}
                          </button>
                        )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <fieldset className={s.group}>
              <legend>For riders <em>Optional</em></legend>
              <label className={s.field} htmlFor="ev-description">
                <span>Description</span>
                <textarea {...fieldProps('description')} rows={4} maxLength={EVENT_LIMITS.description}
                  placeholder="Classes, arenas, anything riders should know before they pre-book." />
                <span className={s.counter}>{form.description.length} / {EVENT_LIMITS.description}</span>
                {err('description')}
              </label>
            </fieldset>
          </div>

          <footer className={s.drawerFoot}>
            {askDiscard ? (
              <>
                <p className={s.discardText} role="status">Discard your changes?</p>
                <button type="button" className="st-btn-ghost" onClick={() => setAskDiscard(false)}>Keep editing</button>
                <button type="button" className="st-btn" onClick={onClose}>Discard</button>
              </>
            ) : (
              <>
                <button type="button" className="st-btn-ghost" onClick={requestClose} disabled={busy}>Cancel</button>
                <button type="submit" className={`st-btn ${s.press}`} disabled={busy}>
                  {busy ? (editing ? 'Saving…' : 'Submitting…') : (editing ? 'Save changes' : 'Submit for review')}
                </button>
              </>
            )}
          </footer>
        </form>
        <button type="button" className={s.drawerClose} onClick={requestClose} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
      </div>
    </div>
  );
}
