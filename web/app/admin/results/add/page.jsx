'use client';
import { useEffect, useState } from 'react';
import { API } from '../../../../lib/api';
import { rulePoints, pointsLine } from '../../../../lib/scoring';
import { H1, SUB, BTN_PRIMARY } from '../../../../lib/admin-tokens';
import { BTN_OUTLINE } from '../../../../components/Modal';
import { FIELD, AREA, FormCard, FormSection, FormField, FormNotice } from '../../../../components/AdminForm';
import Dropdown from '../../../../components/Dropdown';
import { fmtDay } from '../../../../lib/dates';

const STATUSES = ['finished', 'eliminated', 'withdrawn', 'retired', 'disqualified'];

function useLookup(type, q) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!q || q.trim().length < 2) { setRows([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/admin/lookup?type=${type}&q=${encodeURIComponent(q.trim())}`, { credentials: 'include' });
        if (res.ok) setRows((await res.json()).data || []);
      } catch { /* shell */ }
    }, 250);
    return () => clearTimeout(t);
  }, [type, q]);
  return rows;
}

export default function AddResult() {
  const [events, setEvents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [eventId, setEventId] = useState('');
  const [classId, setClassId] = useState('');
  const [newClass, setNewClass] = useState('');
  const [hq, setHq] = useState('');
  const [rq, setRq] = useState('');
  const [horse, setHorse] = useState({ id: '', name: '' });
  const [rider, setRider] = useState({ id: '', name: '' });
  const [f, setF] = useState({ placing: '', jump_faults: '', time_faults: '', time_seconds: '', status: 'finished', notes: '' });
  const [rules, setRules] = useState(null);
  useEffect(() => {
    fetch(`${API}/scoring/active`).then((r) => r.json()).then((j) => setRules(j.data?.params || null))
      .catch(() => fetch(`${API}/scoring/defaults`).then((r) => r.json()).then((j) => setRules(j.data || null)).catch(() => {}));
  }, []);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const horses = useLookup('horse', hq);
  const riders = useLookup('rider', rq);

  useEffect(() => {
    fetch(`${API}/events?limit=100&include_empty=1`).then((r) => r.json()).then((j) => setEvents(j.data || [])).catch(() => {});
  }, []);
  useEffect(() => {
    if (!eventId) { setClasses([]); return; }
    fetch(`${API}/admin/event-classes?event_id=${eventId}`, { credentials: 'include' })
      .then((r) => r.json()).then((j) => setClasses(j.data || [])).catch(() => {});
    setClassId(''); setNewClass('');
  }, [eventId]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // Placing-only preview under live rules (clear/double unknown until saved,
  // the trigger computes the final figure; placing points never depend on them).
  const previewPts = rulePoints({ place: f.placing, clear: false, doubleClear: false, finished: f.status === 'finished' }, rules);
  const canSave = eventId && (classId || newClass.trim()) && (horse.id || horse.name.trim()) && (rider.id || rider.name.trim());

  async function save() {
    setErr(''); setSaved(null);
    if (!canSave) { setErr('Event, class, horse and rider are required.'); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API}/admin/results`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          class_id: classId || undefined, event_id: classId ? undefined : eventId,
          new_class: classId ? undefined : newClass.trim(),
          horse_id: horse.id || undefined, horse_name: horse.id ? undefined : horse.name.trim(),
          rider_id: rider.id || undefined, rider_name: rider.id ? undefined : rider.name.trim(),
          placing: f.placing === '' ? null : Number(f.placing),
          jump_faults: f.jump_faults === '' ? null : Number(f.jump_faults),
          time_faults: f.time_faults === '' ? null : Number(f.time_faults),
          time_seconds: f.time_seconds === '' ? null : Number(f.time_seconds),
          status: f.status, notes: f.notes.trim() || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      setSaved(j.data);
      setF({ placing: '', jump_faults: '', time_faults: '', time_seconds: '', status: 'finished', notes: '' });
      setHq(''); setRq(''); setHorse({ id: '', name: '' }); setRider({ id: '', name: '' });
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  const comboBox = (label, kind, q, setQ, val, setVal, rows) => {
    const typed = !val.id && val.name.trim();
    return (
      <FormField label={label} required
        hint={val.id ? `Linked to the existing ${kind} record.` : typed ? `No match picked, so a new ${kind} called "${val.name.trim()}" is created.` : `Type 2 letters to search existing ${kind}s.`}>
        <span className="relative block">
          <input className={`${FIELD} w-full ${val.id ? "pr-20" : ""}`} value={val.id ? val.name : q}
            role="combobox" aria-expanded={!!rows.length && !val.id} aria-autocomplete="list"
            onChange={(e) => { setQ(e.target.value); setVal({ id: '', name: e.target.value }); }}
            placeholder={`Search or type a new ${kind}`} />
          {val.id && (
            <button type="button" onClick={() => { setVal({ id: '', name: '' }); setQ(''); }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[12px] text-muted hover:bg-white/[0.06] hover:text-white">
              Change
            </button>
          )}
          {!!rows.length && !val.id && (
            <span role="listbox" className="absolute left-0 top-full z-10 mt-1 block w-full overflow-hidden rounded-lg border border-line bg-card2 py-1 shadow-xl shadow-black/50">
              {rows.map((r) => (
                <button type="button" role="option" aria-selected="false" key={r.id} onClick={() => { setVal({ id: r.id, name: r.name }); setQ(''); }}
                  className="block w-full px-3 py-2 text-left text-[13px] text-body hover:bg-white/[0.06]">{r.name}</button>
              ))}
            </span>
          )}
        </span>
      </FormField>
    );
  };

  const clear = () => {
    setErr(''); setSaved(null);
    setF({ placing: '', jump_faults: '', time_faults: '', time_seconds: '', status: 'finished', notes: '' });
    setHq(''); setRq(''); setHorse({ id: '', name: '' }); setRider({ id: '', name: '' });
  };

  return (
    <>
      <h1 className={H1}>Add result</h1>
      <p className={SUB}>Enter one result by hand. Every entry is logged and checked for duplicates.</p>
      <div className="grid max-w-[1100px] gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
        <div className="min-w-0">
          <FormNotice tone="error">{err}</FormNotice>
          <FormNotice tone="success">{saved && <>Saved, worth <b>{saved.points} pts</b>. The form is cleared for the next entry.</>}</FormNotice>
          <FormCard
            footer={[
              <button key="c" type="button" onClick={clear} disabled={busy} className={BTN_OUTLINE}>Clear</button>,
              <button key="s" type="button" className={BTN_PRIMARY} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save result'}</button>,
            ]}>
            <FormSection title="Class" description="Pick the show, then the class. If the class is not listed yet, type its name to create it.">
              <FormField label="Event" required>
                <Dropdown ariaLabel="Event" value={eventId} searchable block variant="input" placeholder="Select an event"
                  options={[{ value: '', label: 'Select an event' },
                    ...events.map((e) => ({ value: e.id, label: `${e.name} · ${fmtDay(e.date_start)}` }))]}
                  onSelect={(o) => setEventId(o.value)} />
              </FormField>
              <FormField label="Class" required hint={!eventId ? 'Pick an event first.' : undefined}>
                <Dropdown ariaLabel="Class" value={classId} searchable block variant="input" placeholder="Select a class" disabled={!eventId}
                  options={[{ value: '', label: 'Select a class' },
                    ...classes.map((c) => ({ value: c.id, label: `${c.name}${c.class_date ? ` · ${fmtDay(c.class_date)}` : ''}` }))]}
                  onSelect={(o) => { setClassId(o.value); setNewClass(''); }} />
              </FormField>
              {!classId && eventId && (
                <FormField label="Or create a new class" wide hint="Only fill this in when the class is missing from the list above.">
                  <input className={FIELD} value={newClass} onChange={(e) => setNewClass(e.target.value)} placeholder="e.g. 1.30m Championship" />
                </FormField>
              )}
            </FormSection>
            <FormSection title="Horse and rider">
              {comboBox('Horse', 'horse', hq, setHq, horse, setHorse, horses)}
              {comboBox('Rider', 'rider', rq, setRq, rider, setRider, riders)}
            </FormSection>
            <FormSection title="Result" cols={3}>
              <FormField label="Placing" hint="Leave empty if unplaced.">
                <input className={`${FIELD} tabular-nums`} inputMode="numeric" value={f.placing} onChange={set('placing')} placeholder="1" />
              </FormField>
              <FormField label="Status">
                <Dropdown ariaLabel="Status" value={f.status} block variant="input"
                  options={STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))}
                  onSelect={(o) => setF({ ...f, status: o.value })} />
              </FormField>
              <FormField label="Time" hint="In seconds.">
                <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={f.time_seconds} onChange={set('time_seconds')} placeholder="65.42" />
              </FormField>
              <FormField label="Jump faults">
                <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={f.jump_faults} onChange={set('jump_faults')} placeholder="0" />
              </FormField>
              <FormField label="Time faults">
                <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={f.time_faults} onChange={set('time_faults')} placeholder="0" />
              </FormField>
            </FormSection>
            <FormSection cols={1}>
              <FormField label="Notes" optional>
                <textarea rows={2} className={AREA} value={f.notes} onChange={set('notes')} placeholder="Anything the next admin should know" />
              </FormField>
            </FormSection>
          </FormCard>
        </div>
        <aside className="rounded-xl border border-line bg-card p-5 lg:sticky lg:top-20">
          <p className="text-[13px] font-medium text-muted">Points preview</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums text-white">{previewPts}<span className="ml-1 text-base font-normal text-muted">pts</span></p>
          <p className="mt-3 text-[12px] leading-relaxed text-faint">
            From the placing only. Clear-round bonuses are added when the result is saved.
          </p>
          {rules && <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">{pointsLine(rules)}</p>}
        </aside>
      </div>
    </>
  );
}
