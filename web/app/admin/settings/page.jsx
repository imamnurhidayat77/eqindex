'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { H1, SUB, BTN_PRIMARY } from '../../../lib/admin-tokens';
import { FIELD, FormCard, FormSection, FormField, FormNotice } from '../../../components/AdminForm';
import { EmptyState } from '../../../components/EmptyState';
import Switch from '../../../components/Switch';

const CLASS_TYPES = ['Grand Prix', 'Premier', 'Open', 'Standard', 'Young Horse', 'Amateur', 'Pony'];

export default function AdminSettings() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [vis, setVis] = useState(null);
  const [visErr, setVisErr] = useState('');
  const [visMsg, setVisMsg] = useState('');
  const [visBusy, setVisBusy] = useState(false);
  const [off, setOff] = useState([]);
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API}/admin/visibility`, { credentials: 'include' });
        if (!res.ok) throw new Error(`Failed (${res.status})`);
        const j = await res.json();
        setVis(j.data);
        setOff(j.data.excluded_class_types || []);
      } catch (e) { setVisErr(e.message); }
    })();
  }, []);
  async function saveVis(e) {
    e.preventDefault();
    setVisErr(''); setVisMsg(''); setVisBusy(true);
    try {
      const res = await fetch(`${API}/admin/visibility`, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ excluded_class_types: off }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      setVisMsg(off.length
        ? `${off.join(', ')} left out of rankings and analytics within a minute. Their results stay saved.`
        : 'All class categories tracked.');
      const r2 = await fetch(`${API}/admin/visibility`, { credentials: 'include' });
      if (r2.ok) setVis((await r2.json()).data);
    } catch (e2) { setVisErr(e2.message); }
    setVisBusy(false);
  }
  async function changePw(e) {
    e.preventDefault();
    setErr(''); setMsg('');
    if (next !== next2) { setErr('New passwords do not match.'); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API}/auth/password`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: cur, next }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      setMsg('Password changed. You are signed out everywhere, so log in again.');
      setCur(''); setNext(''); setNext2('');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <>
      <h1 className={H1}>Settings</h1>
      <p className={SUB}>Your password and which class categories count in the rankings.</p>
      <div className="flex max-w-3xl flex-col">
      <form onSubmit={changePw}>
        <FormCard title="Change password" description="Changing it signs you out everywhere, including this browser."
          footer={<button className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>}>
          <FormSection cols={1}>
            <FormNotice tone="error">{err}</FormNotice>
            <FormNotice tone="success">{msg}</FormNotice>
            <FormField label="Current password">
              <input className={FIELD} type="password" required autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
            </FormField>
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="New password" hint="At least 8 characters.">
                <input className={FIELD} type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
              </FormField>
              <FormField label="Confirm new password" error={next2 && next !== next2 ? 'Does not match the new password.' : undefined}>
                <input className={FIELD} type="password" required autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} />
              </FormField>
            </div>
          </FormSection>
        </FormCard>
      </form>
      <form onSubmit={saveVis}>
        <FormCard title="Tracked class categories"
          description={<>Switch a category off (for example Pony) to leave it out of rankings, trends and analytics. Its results stay saved. Single classes can be switched off under <Link className="underline underline-offset-2 hover:text-white" href="/admin/classes">Classes</Link>.
            {vis && vis.inactive_classes > 0 && <> <b className="text-body">{vis.inactive_classes} classes</b> are also switched off one by one.</>}</>}
          footer={vis ? <button className={BTN_PRIMARY} disabled={visBusy}>{visBusy ? 'Saving…' : 'Save categories'}</button> : null}>
          <div className="px-5 py-5 md:px-6">
            <FormNotice tone="error">{visErr}</FormNotice>
            <FormNotice tone="success">{visMsg}</FormNotice>
            {!vis && !visErr ? (
              <span className="flex flex-col gap-2 py-1" aria-label="Loading">
                {[0, 1].map((i) => <span key={i} className="sk h-9 w-full" />)}
              </span>
            ) : vis ? (
              <div className="overflow-hidden rounded-lg border border-line">
                {CLASS_TYPES.map((t, i) => {
                  const n = (vis.by_type || []).find((x) => x.class_type === t);
                  const isOff = off.includes(t);
                  return (
                    <div key={t} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-rowline' : ''}`}>
                      <div className="min-w-0 flex-1">
                        <div className={`text-[13px] font-medium ${isOff ? 'text-faint' : 'text-body'}`}>{t}</div>
                        <div className="mt-0.5 text-[12px] text-faint">
                          {n ? `${n.classes} classes · ${Number(n.rounds).toLocaleString()} rounds` : 'No classes yet'}
                          {isOff && ' · not tracked'}
                        </div>
                      </div>
                      <Switch
                        on={!isOff}
                        onFlip={() => setOff(isOff ? off.filter((x) => x !== t) : [...off, t])}
                        label={`${t} tracked`}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState icon="⚙" title="Visibility settings unavailable" hint="Reload the page or check the API connection." compact />
            )}
          </div>
        </FormCard>
      </form>
      </div>
    </>
  );
}
