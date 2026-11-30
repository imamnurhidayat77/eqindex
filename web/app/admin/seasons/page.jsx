'use client';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN_PRIMARY, EMPTY } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import { fmtDay } from '../../../lib/dates';
import { FIELD, FormCard, FormSection, FormField, FormNotice, CheckField } from '../../../components/AdminForm';

export default function AdminSeasons() {
  const call = useAdminApi();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ key: '', label: '', date_start: '', date_end: '', make_current: false });

  async function load() {
    setLoading(true); setErr('');
    try {
      const res = await fetch(`${API}/seasons`);
      const j = await res.json();
      setRows(j.data || []);
    } catch (e) { setErr(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function save() {
    setBusy(true); setErr(''); setNotice('');
    try {
      const saved = await call('/admin/seasons', {
        method: 'POST',
        body: JSON.stringify({
          key: form.key.trim(), label: form.label.trim() || undefined,
          date_start: form.date_start, date_end: form.date_end,
          make_current: !!form.make_current,
        }),
      });
      setNotice(`Season ${saved.key} saved${saved.is_current ? ' and set current' : ''}.`);
      setForm({ key: '', label: '', date_start: '', date_end: '', make_current: false });
      await load();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <>
      <h1 className={H1}>Seasons</h1>
      <p className={SUB}>Every event belongs to a season. Add a season here before importing results for it.</p>
      <FormNotice tone="error">{err}</FormNotice>
      <FormNotice tone="success">{notice}</FormNotice>
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>Key</th><th className={TH}>Label</th><th className={TH}>Start</th><th className={TH}>End</th><th className={TH}>Current</th><th className={`${TH} ${NUM}`}>Events</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.key}>
                <td className={TD}><b>{s.key}</b></td>
                <td className={TD}>{s.label}</td>
                <td className={`${TD} text-muted`}>{fmtDay(s.date_start)}</td>
                <td className={`${TD} text-muted`}>{fmtDay(s.date_end)}</td>
                <td className={TD}>{s.is_current
                  ? <span className="inline-flex items-center rounded-full bg-greenbg px-2 py-[3px] text-[11px] font-bold text-moss">● CURRENT</span>
                  : <span className="text-faint text-[12px]">—</span>}</td>
                <td className={`${TD} ${NUM} text-muted`}>{s.events}</td>
              </tr>
            ))}
            {!rows.length && !loading && (
              <tr><td colSpan={6} className={EMPTY}>No seasons yet.</td></tr>
            )}
            {loading && <TableRowsSk rows={4} />}
          </tbody>
        </table>
        </div>
      </section>
      <FormCard title="Add or update a season"
        description="Saving an existing key updates that season. The NZ season runs from August to July."
        footer={<button className={BTN_PRIMARY} disabled={busy || !form.key.trim() || !form.date_start || !form.date_end} onClick={save}>
          {busy ? 'Saving…' : 'Save season'}</button>}>
        <FormSection cols={2}>
          <FormField label="Key" required hint="Format 2027-2028.">
            <input className={FIELD} value={form.key} onChange={set('key')} placeholder="2027-2028" />
          </FormField>
          <FormField label="Label" optional hint="Shown on the site, e.g. 2027/28.">
            <input className={FIELD} value={form.label} onChange={set('label')} placeholder="2027/28" />
          </FormField>
          <FormField label="Start date" required>
            <input className={FIELD} type="date" value={form.date_start} onChange={set('date_start')} />
          </FormField>
          <FormField label="End date" required>
            <input className={FIELD} type="date" value={form.date_end} onChange={set('date_end')} />
          </FormField>
          <div className="md:col-span-2">
            <CheckField label="Make this the current season" checked={form.make_current} onChange={set('make_current')}
              hint="Only one season can be current. The flag moves off the previous one." />
          </div>
        </FormSection>
      </FormCard>
    </>
  );
}
