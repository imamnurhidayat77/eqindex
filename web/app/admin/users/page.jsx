'use client';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, badge, BADGE } from '../../../lib/admin-tokens';
import { FIELD } from '../../../components/AdminForm';
import Dropdown from '../../../components/Dropdown';
import { ConfirmDialog } from '../../../components/Modal';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import { fmtDay } from '../../../lib/dates';
import { Pagination } from '../../../components/list-controls';
import { usePaged } from '../../../components/usePaged';

// Roles this page may set (the API allowlist on PATCH /admin/users/:id).
// Photographer, organiser and sponsor accounts are made by their own
// approval flows, so they show as a fixed badge instead of a picker.
const ROLES = ['PUBLIC', 'RIDER', 'COACH', 'OWNER', 'BREEDER', 'ADMIN'];
const roleName = (r) => r.charAt(0) + r.slice(1).toLowerCase();

export default function AdminUsers() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [roleF, setRoleF] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [revoking, setRevoking] = useState(null);
  const [roleChange, setRoleChange] = useState(null); // { u, role } awaiting confirmation
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const call = useAdminApi();
  async function load(query = '') {
    setLoading(true); setErr('');
    try { setRows(await call(`/admin/users${query ? `?q=${encodeURIComponent(query)}` : ''}`)); }
    catch (e) { setErr(e.message); }
    setLoading(false);
  }
  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);
  async function setRole() {
    const { u, role } = roleChange;
    setBusy(true); setErr('');
    try {
      await call(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ role }) });
      setRoleChange(null);
      await load(q.trim());
    } catch (e) { setErr(e.message); setRoleChange(null); }
    setBusy(false);
  }
  async function revoke() {
    const u = revoking;
    if (!u) return;
    setBusy(true); setErr(''); setNotice('');
    try {
      const res = await fetch(`${API}/admin/users/${u.id}/sessions`, { method: 'DELETE', credentials: 'include' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Failed (${res.status})`);
      setNotice(`${u.name} was signed out of ${j.revoked ?? '?'} session(s).`);
      setRevoking(null);
      await load(q.trim());
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const shown = useMemo(() => (roleF ? (rows || []).filter((u) => u.role === roleF) : rows || []), [rows, roleF]);
  const { view, pager } = usePaged(shown);
  return (
    <>
      <h1 className={H1}>Users</h1>
      <p className={SUB}>Roles, sessions and access control. You cannot demote or lock yourself out.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm">{notice}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email…" aria-label="Search users" style={{ maxWidth: 320, width: '100%' }} />
        <Dropdown variant="input" ariaLabel="Filter by role" value={roleF}
          options={[{ value: '', label: 'Role: All' }, ...ROLES.map((r) => ({ value: r, label: `Role: ${roleName(r)}` }))]}
          onSelect={(o) => setRoleF(o.value)} />
      </div>
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>User</th><th className={TH}>Role</th><th className={`${TH} ${NUM}`}>Sessions</th><th className={TH}>Joined</th><th className={TH}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {view.map((u) => (
              <tr key={u.id}>
                <td className={`${TD} min-w-[200px]`}>
                  <div className="font-semibold text-white">{u.name}</div>
                  <div className="text-[12px] text-faint [overflow-wrap:anywhere]">{u.email}</div>
                </td>
                <td className={TD}>
                  {ROLES.includes(u.role) ? (
                    <Dropdown ariaLabel={`Role for ${u.name}`} value={u.role} size="sm"
                      options={ROLES.map((r) => ({ value: r, label: roleName(r) }))}
                      onSelect={(o) => { if (o.value !== u.role) setRoleChange({ u, role: o.value }); }} />
                  ) : (
                    <span className={badge(BADGE.gray)} title="Set by its own approval flow, not here">{roleName(u.role)}</span>
                  )}
                </td>
                <td className={`${TD} ${NUM} ${u.active_sessions ? 'text-body' : 'text-faint'}`}>{u.active_sessions}</td>
                <td className={`${TD} text-muted whitespace-nowrap`}>{fmtDay(u.created_at)}</td>
                <td className={`${TD} text-right`}>
                  {!!u.active_sessions && (
                    <button className="rounded-md px-2.5 py-1.5 text-[12px] text-muted hover:text-blood hover:bg-redbg/60 cursor-pointer whitespace-nowrap transition-colors duration-150 ease-out"
                      onClick={() => { setRevoking(u); setErr(''); setNotice(''); }}>Sign out everywhere</button>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && !loading && <tr><td colSpan={5} className={EMPTY}>No users found.</td></tr>}
            {loading && <TableRowsSk rows={6} />}
          </tbody>
        </table>
        </div>
        <Pagination {...pager} />
      </section>
      {roleChange && (
        <ConfirmDialog
          title={`Change ${roleChange.u.name} to ${roleName(roleChange.role)}?`}
          body={<>
            <p className="mb-2 text-body font-semibold">{roleChange.u.email} · now {roleName(roleChange.u.role)}.</p>
            <p>{['ADMIN', 'PHOTOGRAPHER'].includes(roleChange.role)
              ? 'This grants console access. Only do this for people you trust.'
              : 'Their access changes on their next request.'}</p>
          </>}
          confirmLabel={`Make ${roleName(roleChange.role)}`}
          danger={['ADMIN', 'PHOTOGRAPHER'].includes(roleChange.role) || roleChange.u.role === 'ADMIN'}
          busy={busy}
          onCancel={() => setRoleChange(null)}
          onConfirm={setRole}
        />
      )}
      {revoking && (
        <ConfirmDialog
          title={`Sign ${revoking.name} out everywhere?`}
          body={<>
            <p className="mb-2 text-body font-semibold">{revoking.email} · {revoking.active_sessions} active session(s).</p>
            <p>They will be logged out everywhere immediately. They can log back in with their password.</p>
          </>}
          confirmLabel="Sign out everywhere"
          busy={busy}
          onCancel={() => setRevoking(null)}
          onConfirm={revoke}
        />
      )}
    </>
  );
}
