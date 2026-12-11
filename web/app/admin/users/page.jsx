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
import { useAuth } from '../../../components/auth';
import { ROLES, hasRole, rolesOf, roleName } from '../../../lib/roles.mjs';

// One account can hold several roles (e.g. organiser + photographer +
// sponsor). Adding organiser, photographer or sponsor also makes the profile
// their console needs. ADMIN is one all-sites role: granting or removing it
// asks first; every other change applies at once and rolls back on error.
const GRANTABLE = ROLES.filter((r) => r !== 'PUBLIC');
const POWER = ['ADMIN', 'PHOTOGRAPHER', 'ORGANIZER', 'SPONSOR'];
const CHIP = 'inline-flex items-center gap-1 rounded-md py-0.5 pl-2 pr-1 text-[11px] font-medium transition-opacity duration-150 ease-out';
const CHIP_X = 'grid size-5 place-items-center rounded text-[13px] leading-none text-faint hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:cursor-default';

// Every role a user holds as a chip (primary first), each removable, plus an
// "Add role" picker with the roles they do not hold yet.
function RoleChips({ u, self, pending, onAdd, onRemove }) {
  const held = rolesOf(u).sort((a, b) => (a === u.role ? -1 : b === u.role ? 1 : 0));
  const missing = GRANTABLE.filter((r) => !held.includes(r));
  return (
    <div className="flex max-w-[360px] flex-wrap items-center gap-1.5">
      {!held.length && <span className={badge(BADGE.gray)}>Public</span>}
      {held.map((r) => {
        const busy = pending.has(r);
        const locked = self && r === 'ADMIN';
        return (
          <span key={r} className={`${CHIP} ${POWER.includes(r) ? 'border border-gold/40 text-gold' : 'bg-line text-muted'} ${busy ? 'opacity-50' : ''}`}
            title={r === u.role ? 'Primary role: where they land after signing in' : undefined}>
            {roleName(r)}{r === u.role && held.length > 1 && <span className="sr-only"> (primary)</span>}
            {locked ? <span className="w-1" /> : (
              <button type="button" className={CHIP_X} disabled={busy} onClick={() => onRemove(u, r)}
                aria-label={`Remove ${roleName(r)} from ${u.name}`}>×</button>
            )}
          </span>
        );
      })}
      {!!missing.length && (
        <Dropdown ariaLabel={`Add a role to ${u.name}`} value="" size="sm" placeholder="+ Add role"
          options={missing.map((r) => ({ value: r, label: roleName(r) }))}
          onSelect={(o) => onAdd(u, o.value)} />
      )}
    </div>
  );
}

export default function AdminUsers() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [roleF, setRoleF] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [revoking, setRevoking] = useState(null);
  const [roleChange, setRoleChange] = useState(null); // { u, role, add } awaiting confirmation (ADMIN only)
  const [pending, setPending] = useState({}); // user id -> Set of roles being saved
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const call = useAdminApi();
  const { user: me } = useAuth();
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
  const patchRow = (id, patch) => setRows((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const mark = (id, role, on) => setPending((p) => {
    const set = new Set(p[id]); if (on) set.add(role); else set.delete(role);
    return { ...p, [id]: set };
  });
  // Optimistic: the chip changes at once, the server's answer (roles and
  // primary role) replaces it, an error puts the old roles back.
  async function changeRole(u, role, add) {
    setErr(''); setNotice('');
    const before = { role: u.role, roles: u.roles };
    const roles = add ? [...rolesOf(u), role] : rolesOf(u).filter((r) => r !== role);
    patchRow(u.id, { roles, role: add ? u.role : (u.role === role ? roles[0] || 'PUBLIC' : u.role) });
    mark(u.id, role, true);
    try {
      const saved = await call(add ? `/admin/users/${u.id}/roles` : `/admin/users/${u.id}/roles/${role}`,
        add ? { method: 'POST', body: JSON.stringify({ role }) } : { method: 'DELETE' });
      patchRow(u.id, { role: saved.role, roles: saved.roles });
    } catch (e) {
      patchRow(u.id, before);
      setErr(`${u.name}: ${e.message}`);
    }
    mark(u.id, role, false);
  }
  const askOrChange = (u, role, add) => (role === 'ADMIN' ? setRoleChange({ u, role, add }) : changeRole(u, role, add));
  async function confirmRole() {
    const { u, role, add } = roleChange;
    setRoleChange(null);
    await changeRole(u, role, add);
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
  const shown = useMemo(() => (roleF ? (rows || []).filter((u) => (roleF === 'PUBLIC' ? !rolesOf(u).length : hasRole(u, roleF))) : rows || []), [rows, roleF]);
  const { view, pager } = usePaged(shown);
  return (
    <>
      <h1 className={H1}>Users</h1>
      <p className={SUB}>Roles, sessions and access control. One person can hold several roles. You cannot remove your own admin role.</p>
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
          <thead><tr><th className={TH}>User</th><th className={TH}>Roles</th><th className={`${TH} ${NUM}`}>Sessions</th><th className={TH}>Joined</th><th className={TH}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {view.map((u) => (
              <tr key={u.id}>
                <td className={`${TD} min-w-[200px]`}>
                  <div className="font-semibold text-white">{u.name}</div>
                  <div className="text-[12px] text-faint [overflow-wrap:anywhere]">{u.email}</div>
                </td>
                <td className={TD}>
                  <RoleChips u={u} self={u.id === me?.id} pending={pending[u.id] || new Set()}
                    onAdd={(x, r) => askOrChange(x, r, true)} onRemove={(x, r) => askOrChange(x, r, false)} />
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
          title={roleChange.add ? `Make ${roleChange.u.name} an admin?` : `Remove admin from ${roleChange.u.name}?`}
          body={<>
            <p className="mb-2 text-body font-semibold">{roleChange.u.email}</p>
            <p>{roleChange.add
              ? 'Admins can change every site, every user and every payout. Only do this for people you trust.'
              : 'They lose the admin console on their next request. Their other roles stay.'}</p>
          </>}
          confirmLabel={roleChange.add ? 'Make admin' : 'Remove admin'}
          danger
          onCancel={() => setRoleChange(null)}
          onConfirm={confirmRole}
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
