'use client';
import { useCallback, useEffect, useState } from 'react';
import StudioShell, { Pager } from '../../../components/studio';
import { useNotify } from '../../../components/Toaster';
import { useConfirm } from '../../../components/ConfirmModal';
import SearchSelect from '../../../components/SearchSelect';
import QrPosterModal from '../../../components/QrPosterModal';
import AdminSponsors from '../../../components/AdminSponsors';
import AdminMerchCatalog from '../../../components/AdminMerchCatalog';
import AdminMerchOrders from '../../../components/AdminMerchOrders';
import AdminMerchSettings from '../../../components/AdminMerchSettings';
import { nzdc, studio, studioFetch, useStudioUser } from '../../../lib/studio';
import { fmtDay, payoutBreakdown } from '../../../lib/studio-format.mjs';
import { useDocumentTitle } from '../../../lib/use-document-title';
import { readQuery, writeQuery } from '../../../lib/url-state.mjs';
import formRow from '../../../components/FormRow.module.css';
import { ROLES, rolesOf, roleName } from '../../../lib/roles.mjs';

const SECTIONS = [['commission', 'Commission'], ['orders', 'Merch orders'], ['merch', 'Merch pricing & delivery'], ['catalog', 'Merch catalog'], ['users', 'Users'], ['applications', 'Requests'], ['events', 'Events'], ['sponsors', 'Sponsors']];
// One account can hold several roles (API migration 166). Adding organizer,
// photographer or sponsor also makes (or reactivates) the profile its console
// needs; removing it deactivates that profile. Only ADMIN asks first.
const GRANTABLE = ROLES.filter((r) => r !== 'PUBLIC');
const POWER = ['ADMIN', 'PHOTOGRAPHER', 'ORGANIZER', 'SPONSOR'];
const chipX = {
  marginLeft: 6, minWidth: 24, minHeight: 24, padding: 0, border: 0, background: 'none',
  color: 'inherit', opacity: 0.7, cursor: 'pointer', fontSize: 14, lineHeight: 1,
};

// Every role a user holds as a chip (primary first), each removable, plus an
// "Add role" picker with the roles they do not hold yet.
function RoleChips({ u, self, pending, onAdd, onRemove }) {
  const held = rolesOf(u).sort((a, b) => (a === u.role ? -1 : b === u.role ? 1 : 0));
  const missing = GRANTABLE.filter((r) => !held.includes(r));
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, maxWidth: 380 }}>
      {!held.length && <span className="st-chip">Public</span>}
      {held.map((r) => {
        const busy = pending.has(r);
        return (
          <span key={r} className={`st-chip${POWER.includes(r) ? ' amber' : ''}`}
            title={r === u.role ? 'Primary role: where they land after signing in' : undefined}
            style={{ display: 'inline-flex', alignItems: 'center', opacity: busy ? 0.5 : 1, transition: 'opacity 150ms ease-out' }}>
            {roleName(r)}{r === u.role && held.length > 1 && <span className="sr-only"> (primary)</span>}
            {!(self && r === 'ADMIN') && (
              <button type="button" style={chipX} disabled={busy} onClick={() => onRemove(u, r)}
                aria-label={`Remove ${roleName(r)} from ${u.name || u.email}`}>×</button>
            )}
          </span>
        );
      })}
      {!!missing.length && (
        <div style={{ minWidth: 150 }}>
          <SearchSelect value="" onChange={(id) => id && onAdd(u, id)} placeholder="+ Add role" clearable={false}
            label={`Add a role to ${u.name || u.email}`}
            options={missing.map((r) => ({ id: r, label: roleName(r) }))} />
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  useDocumentTitle('Admin');
  return (
    <StudioShell active="admin">
      <AdminBody />
    </StudioShell>
  );
}

function AdminBody() {
  const { user, state } = useStudioUser();
  const [section, setSection] = useState('commission');
  // ?section=catalog: back links from a merch product page land on its list.
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('section');
    if (SECTIONS.some(([key]) => key === want)) setSection(want);
  }, []);
  if (state === 'loading') return <p className="empty-note">Loading…</p>;
  if (state !== 'ok' || user?.role !== 'ADMIN') {
    return (
      <div className="event-media-empty">
        <p className="eyebrow">Restricted</p>
        <h3>Media admins only.</h3>
        <p>This console needs an ADMIN account.</p>
      </div>
    );
  }
  return (
    <>
      <div className="st-filters" role="group" aria-label="Admin sections">
        {SECTIONS.map(([key, label]) => (
          <button key={key} className="st-btn-ghost" style={section === key ? { borderColor: '#fff' } : undefined}
            onClick={() => { setSection(key); writeQuery({ section: key, q: '', role: '', page: 0 }); }}>{label}</button>
        ))}
      </div>
      {section === 'commission' && <Commission />}
      {section === 'orders' && <AdminMerchOrders />}
      {section === 'merch' && <AdminMerchSettings />}
      {section === 'catalog' && <AdminMerchCatalog />}
      {section === 'users' && <Users selfId={user.id} />}
      {section === 'applications' && <Applications />}
      {section === 'events' && <Events />}
      {section === 'sponsors' && <AdminSponsors />}
    </>
  );
}

/* ---------- commission: platform/organizer rates + package price + settlement ---------- */
function Commission() {
  const notify = useNotify();
  const [confirmUI, dialog] = useConfirm();
  const [form, setForm] = useState(null); // {platform, organizer, packagePrice} as text
  const [settle, setSettle] = useState(null);
  const [busy, setBusy] = useState(false);
  const [settleOffset, setSettleOffset] = useState(0);
  const SETTLE_PAGE = 10;
  const settleSafe = Math.min(settleOffset, Math.max(0, (Math.ceil(((settle || []).length) / SETTLE_PAGE) - 1) * SETTLE_PAGE));

  const load = useCallback(() => {
    studio.get('/admin/settings').then((s) => setForm({
      platform: s.platform_commission_rate === '' ? '' : String(Number(s.platform_commission_rate) * 100),
      organizer: s.organizer_share_rate === '' ? '' : String(Number(s.organizer_share_rate) * 100),
      packagePrice: s.event_package_price_cents === '' ? '' : String(Number(s.event_package_price_cents) / 100),
    })).catch((e) => notify(e.message, true));
    studio.get('/admin/sales/summary').then((d) => setSettle(d.settlement || [])).catch(() => {});
  }, [notify]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    const platform = form.platform.trim() === '' ? '' : Number(form.platform) / 100;
    const organizer = form.organizer.trim() === '' ? '' : Number(form.organizer) / 100;
    const cents = form.packagePrice.trim() === '' ? '' : Math.round(Number(form.packagePrice) * 100);
    if ((platform !== '' && !(platform >= 0 && platform <= 1)) ||
        (organizer !== '' && !(organizer >= 0 && organizer <= 1))) {
      return notify('Rates must be 0–100%.', true);
    }
    if (platform !== '' && organizer !== '' && platform + organizer > 1) {
      return notify('Platform + organizer must not exceed 100%.', true);
    }
    if (cents !== '' && (!Number.isInteger(cents) || cents < 0)) {
      return notify('Package price must be a non-negative dollar amount.', true);
    }
    if (!await dialog.confirm({ title: 'Save commission settings?', message: 'Buyers see new prices immediately.' })) return;
    setBusy(true);
    try {
      await studio.patch('/admin/settings', { key: 'platform_commission_rate', value: platform === '' ? '' : String(platform) });
      await studio.patch('/admin/settings', { key: 'organizer_share_rate', value: organizer === '' ? '' : String(organizer) });
      await studio.patch('/admin/settings', { key: 'event_package_price_cents', value: cents === '' ? '' : String(cents) });
      notify('Commission settings saved');
    } catch (e) { notify(e.message, true); }
    setBusy(false);
  }

  if (!form) return <p className="empty-note">Loading…</p>;
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <>
      <div className="st-card" style={{ padding: 18, marginBottom: 16 }}>
        <div className="st-form">
          <div className={`st-form-row ${formRow.row3}`}>
            <label><span>Platform cut (%)</span>
              <input type="text" inputMode="decimal" value={form.platform} onChange={(e) => set('platform')(e.target.value)} placeholder="e.g. 10" /></label>
            <label><span>Organizer share (%)</span>
              <input type="text" inputMode="decimal" value={form.organizer} onChange={(e) => set('organizer')(e.target.value)} placeholder="e.g. 10" /></label>
            <label><span>Whole-event package (NZ$)</span>
              <input type="text" inputMode="decimal" value={form.packagePrice} onChange={(e) => set('packagePrice')(e.target.value)} placeholder="blank = auto" /></label>
          </div>
          <div><button className="st-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save settings'}</button></div>
        </div>
      </div>
      <div className="st-card" style={{ padding: '6px 22px' }}>
        <div className="table-scroll"><table className="st-table">
          <thead><tr><th>Photographer</th><th>Sales</th><th>Gross</th><th>Platform</th><th>Organizer</th><th>Card fees</th><th>Payout</th></tr></thead>
          <tbody>
            {(settle || []).slice(settleSafe, settleSafe + SETTLE_PAGE).map((s) => {
              const b = payoutBreakdown(s);
              return (
                <tr key={s.photographer_id}>
                  <td>{s.photographer}</td>
                  <td>{s.sales}</td>
                  <td>{nzdc(b.gross)}</td>
                  <td>{nzdc(b.fee)}</td>
                  <td>{nzdc(b.organizer)}</td>
                  <td>{nzdc(b.cardFees)}{b.cardFeesEstimated ? <span title={`${b.cardFeesEstimated} of these sales use an estimated card fee`} style={{ color: '#9a9a9a', fontSize: 11 }}> est.</span> : null}</td>
                  <td><b>{nzdc(b.payout)}</b></td>
                </tr>
              );
            })}
          </tbody>
          </table></div>
          {settle && !settle.length && <p className="empty-note">No paid sales yet.</p>}
          <Pager total={(settle || []).length} limit={SETTLE_PAGE} offset={settleSafe} onPage={setSettleOffset} />
        </div>
      {confirmUI}
    </>
  );
}

// Admins work on this week's shows: upcoming events nearest first, then past events newest first.
function sortEventsForAdmin(events, today = new Date().toISOString().slice(0, 10)) {
  const day = (e) => String(e.date_start || '').slice(0, 10);
  const upcoming = events.filter((e) => day(e) >= today).sort((a, b) => day(a).localeCompare(day(b)));
  const past = events.filter((e) => day(e) < today).sort((a, b) => day(b).localeCompare(day(a)));
  return [...upcoming, ...past];
}

/* ---------- users: server-paged search, role filter, role change, session revoke ---------- */
const USERS_PAGE = 25;
function Users({ selfId }) {
  const notify = useNotify();
  const [confirmUI, dialog] = useConfirm();
  // Filters live in the URL (?q=&role=&page=) so refresh and back keep the view.
  const [view, setView] = useState(() => {
    const p = readQuery();
    return { q: p.get('q') || '', role: p.get('role') || '', page: Math.max(0, (parseInt(p.get('page'), 10) || 1) - 1) };
  });
  const [draft, setDraft] = useState(view.q);
  const [res, setRes] = useState(null); // { data, total, role_counts }

  useEffect(() => {
    writeQuery({ q: view.q, role: view.role, page: view.page ? view.page + 1 : 0 });
    const p = new URLSearchParams({ limit: String(USERS_PAGE), offset: String(view.page * USERS_PAGE) });
    if (view.q) p.set('q', view.q);
    if (view.role) p.set('role', view.role);
    let live = true;
    studioFetch(`/admin/users?${p}`).then((j) => { if (live) setRes(j); }).catch((e) => notify(e.message, true));
    return () => { live = false; };
  }, [view, notify]);

  const patchRow = (id, patch) => setRes((r) => r && { ...r, data: r.data.map((x) => (x.id === id ? { ...x, ...patch } : x)) });

  const [pending, setPending] = useState({}); // user id -> Set of roles being saved
  const mark = (id, role, on) => setPending((p) => {
    const set = new Set(p[id]); if (on) set.add(role); else set.delete(role);
    return { ...p, [id]: set };
  });
  // Optimistic: the chip changes at once, the server's answer (roles and
  // primary role) replaces it, an error puts the old roles back.
  async function changeRole(u, role, add) {
    if (role === 'ADMIN' && !await dialog.confirm({
      title: add ? `Make ${u.email} an admin?` : `Remove admin from ${u.email}?`,
      message: add ? 'Admins can change every site, every user and every payout.' : 'They lose the admin console. Their other roles stay.',
      danger: true,
    })) return;
    const before = { role: u.role, roles: u.roles };
    const roles = add ? [...rolesOf(u), role] : rolesOf(u).filter((r) => r !== role);
    patchRow(u.id, { roles, role: add ? u.role : (u.role === role ? roles[0] || 'PUBLIC' : u.role) });
    mark(u.id, role, true);
    try {
      const saved = add ? await studio.post(`/admin/users/${u.id}/roles`, { role }) : await studio.del(`/admin/users/${u.id}/roles/${role}`);
      patchRow(u.id, { role: saved.role, roles: saved.roles });
      notify(`${roleName(role)} ${add ? 'added to' : 'removed from'} ${u.email}`);
    } catch (e) {
      patchRow(u.id, before);
      notify(e.message, true);
    }
    mark(u.id, role, false);
  }

  async function revoke(u) {
    if (!await dialog.confirm({ title: `Sign out ${u.email} everywhere?`, danger: true })) return;
    try {
      const r = await studio.del(`/admin/users/${u.id}/sessions`);
      patchRow(u.id, { active_sessions: 0 });
      notify(`Revoked ${r.revoked} session(s)`);
    } catch (e) { notify(e.message, true); }
  }

  const counts = res?.role_counts || {};
  // One account can count under several roles, so "All" is the total, known when unfiltered.
  const all = view.role ? 0 : res?.total || 0;
  return (
    <>
      <form className="st-form" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); setView({ ...view, q: draft.trim(), page: 0 }); }}>
        <label><span>Search name or email</span>
          <input type="search" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Type and press Enter…" autoComplete="off" /></label>
      </form>
      {res === null ? <p className="empty-note">Loading…</p> : (
        <div className="st-card" style={{ padding: '6px 22px' }}>
          <div className="st-filters" role="group" aria-label="Filter by role" style={{ margin: '14px 0 4px' }}>
            {ROLE_FILTERS.map(([v, label]) => {
              const n = v ? counts[v] || 0 : all;
              return (
                <button key={v} aria-pressed={view.role === v} className="st-btn-ghost"
                  style={{ minHeight: 34, ...(view.role === v ? { borderColor: '#fff' } : undefined) }}
                  onClick={() => setView({ ...view, role: v, page: 0 })}>
                  {label + (n > 0 ? ' (' + n + ')' : '')}
                </button>
              );
            })}
          </div>
          <div className="table-scroll"><table className="st-table">
            <thead><tr><th>User</th><th>Roles</th><th>Sessions</th><th>Joined</th><th></th></tr></thead>
            <tbody>
              {res.data.map((u) => (
                <tr key={u.id}>
                  <td><div style={{ fontWeight: 600 }}>{u.name}</div>
                    <div style={{ color: '#777', fontSize: 11 }}>{u.email}</div></td>
                  <td>
                    <RoleChips u={u} self={u.id === selfId} pending={pending[u.id] || new Set()}
                      onAdd={(x, r) => changeRole(x, r, true)} onRemove={(x, r) => changeRole(x, r, false)} />
                    {u.id === selfId && <div style={{ color: '#777', fontSize: 11, marginTop: 4 }}>That’s you</div>}
                  </td>
                  <td>{u.active_sessions}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(u.created_at)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="st-btn-ghost" style={{ minHeight: 36 }} disabled={u.id === selfId || !u.active_sessions}
                      onClick={() => revoke(u)}>Sign out</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {!res.data.length && <p className="empty-note">{view.q || view.role ? 'No users match these filters.' : 'No users yet.'}</p>}
          <Pager total={res.total} limit={USERS_PAGE} offset={view.page * USERS_PAGE} onPage={(o) => setView({ ...view, page: o / USERS_PAGE })} />
          <p style={{ color: '#777', fontSize: 12, padding: '0 0 12px' }}>
            One person can hold several roles. Adding organizer, photographer or sponsor sets up their console; removing it switches that console off.
          </p>
        </div>
      )}
      {confirmUI}
    </>
  );
}

const ROLE_FILTERS = [['', 'All'], ['PHOTOGRAPHER', 'Photographers'], ['ORGANIZER', 'Organizers'], ['SPONSOR', 'Sponsors'], ['ADMIN', 'Admins']];


/* ---------- applications: photographer queue (corrections entity_type 'other') ---------- */
// Photographer applications follow a fixed template (see PhotographerRegisterClient);
// parse it into labeled fields, fall back to raw lines for anything else.
const APP_LABELS = ['portfolio', 'region', 'social', 'gear', 'events covered', 'organization', 'events', 'contact', 'brand', 'website', 'interested in'];
function parseApplication(message) {
  const fields = [];
  let cur = null;
  for (const raw of String(message || '').split('\n')) {
    const line = raw.trim();
    // Header line ("…application from Name <email>") repeats the modal
    // header — skip it so it doesn't render as a redundant Notes row.
    if (!line || /^(photographer|organizer|sponsor) application from/i.test(line)) continue;
    const m = line.match(/^([^:]{2,30}):\s*(.*)$/);
    if (m && APP_LABELS.includes(m[1].toLowerCase())) {
      cur = { label: m[1], value: m[2] };
      fields.push(cur);
      continue;
    }
    if (cur) cur.value += `\n${line}`;
    else fields.push({ label: '', value: line });
  }
  return fields.filter((f) => f.value && f.value.trim());
}

const APPLICATION_KIND = { other: 'Photographer application', organizer: 'Organizer application', sponsor: 'Sponsor application' };
const APPROVE_PATH = { other: '/admin/photographers/approve', organizer: '/admin/organizers/approve', sponsor: '/admin/sponsors/approve' };
const ROLE_NOUN = { other: 'a photographer', organizer: 'an organizer', sponsor: 'a sponsor' };
const APPROVE_NOTE = {
  other: 'Creates a photographer profile and grants upload access.',
  organizer: 'Creates an organizer profile: event dashboard, revenue share, volunteer grants.',
  sponsor: 'Creates a sponsor profile. Add their pre-agreed budget under Sponsors next.',
};
const isApplication = (c) => !!APPLICATION_KIND[c.entity_type];
const requestKind = (c) => APPLICATION_KIND[c.entity_type] || 'Correction report';

function AppDetail({ c }) {
  const kindLabel = requestKind(c);
  const fields = isApplication(c)
    ? parseApplication(c.message) : [{ label: '', value: c.message }];
  return (
    <>
            <p className="eyebrow">{kindLabel} · {fmtDay(c.created_at)}</p>
      <h3>{c.name || '—'}</h3>
      <p style={{ color: '#999', fontSize: 13 }}>{c.email}</p>
      <dl style={{ display: 'grid', gap: 0, margin: '16px 0 4px', borderTop: '1px solid #2c2c2c', fontSize: 13 }}>
        {fields.map((f, i) => (
          <div key={i} style={{ padding: '10px 0', borderBottom: '1px solid #2c2c2c' }}>
            <dt style={{ color: '#777', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em' }}>
              {f.label || 'Notes'}
            </dt>
            <dd style={{ margin: '5px 0 0', color: '#eee', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {f.label.toLowerCase() === 'portfolio' && /^https?:\/\//i.test(f.value.trim()) ? (
                <a href={f.value.trim()} target="_blank" rel="noreferrer" style={{ color: '#fff', borderBottom: '1px solid #666' }}>
                  {f.value.trim()}
                </a>
              ) : f.value}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
function Applications() {
  const notify = useNotify();
  const [confirmUI, dialog] = useConfirm();
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('apps'); // applications grant access, so they come first
  const [allRows, setRows] = useState(null);
  const rows = allRows && allRows.filter((c) => (kind === 'apps' ? isApplication(c) : !isApplication(c)));
  const appCount = (allRows || []).filter(isApplication).length;
  const [viewing, setViewing] = useState(null);
  const [offset, setOffset] = useState(0);
  const PAGE = 10;

  const load = useCallback((s = status) => {
    setOffset(0);
    studio.get(`/admin/corrections?status=${s}`).then(setRows).catch((e) => notify(e.message, true));
  }, [status, notify]);
  useEffect(() => { load(); }, [load]);
  const safe = Math.min(offset, Math.max(0, (Math.ceil(((rows || []).length) / PAGE) - 1) * PAGE));

  async function decide(c, to) {
    const note = await dialog.prompt({
      title: `${to === 'resolved' ? 'Resolve' : 'Reject'} application from ${c.name || c.email}?`,
      placeholder: 'Note for the record (optional)', confirmLabel: to === 'resolved' ? 'Resolve' : 'Reject',
      danger: to === 'rejected',
    });
    if (note === null) return;
    try {
      await studio.post(`/admin/corrections/${c.id}`, { status: to, resolved_note: note || undefined });
      setRows((xs) => (xs || []).filter((x) => x.id !== c.id));
      setViewing(null);
      notify(`Application ${to}`);
    } catch (e) { notify(e.message, true); }
  }

  async function approve(c) {
    const k = c.entity_type;
    if (!await dialog.confirm({
      title: `Approve ${c.name || c.email} as ${ROLE_NOUN[k]}?`,
      message: APPROVE_NOTE[k],
    })) return;
    try {
      const r = await studio.post(APPROVE_PATH[k], { correction_id: c.id });
      setRows((xs) => (xs || []).filter((x) => x.id !== c.id));
      setViewing(null);
      // studio.post returns the raw body ({ data }) — unlike studio.get.
      const approved = (r.data || r).user || {};
      notify(`Approved: ${approved.email || c.email} is now ${ROLE_NOUN[k]}`);
    } catch (e) { notify(e.message, true); }
  }

  return (
    <>
      <div className="st-filters" role="group" aria-label="Application status">
        {['open', 'in_review'].map((s) => (
          <button key={s} className="st-btn-ghost" style={status === s ? { borderColor: '#fff' } : undefined}
            onClick={() => setStatus(s)}>{s === 'open' ? 'Open' : 'In review'}</button>
        ))}
        <span aria-hidden="true" style={{ width: 1, background: '#333', margin: '6px 4px' }} />
        {[['apps', 'Applications', appCount], ['corrections', 'Correction reports', (allRows || []).length - appCount]].map(([k, label, n]) => (
          <button key={k} className="st-btn-ghost" style={kind === k ? { borderColor: '#fff' } : undefined}
            onClick={() => { setKind(k); setOffset(0); }}>{label} ({n})</button>
        ))}
      </div>
      {rows === null ? <p className="empty-note">Loading…</p> : !rows.length ? (
        <p className="empty-note">{kind === 'apps' ? 'No applications waiting.' : 'No correction reports waiting.'}</p>
      ) : (
        <div className="st-card" style={{ padding: '6px 22px' }}>
          <div className="table-scroll"><table className="st-table">
            <thead><tr><th>From</th><th>Type</th><th>Subject</th><th>Date</th><th></th></tr></thead>
            <tbody>
              {rows.slice(safe, safe + PAGE).map((c) => (
                <tr key={c.id}>
                  <td><div style={{ fontWeight: 600 }}>{c.name || '—'}</div>
                    <div style={{ color: '#9a9a9a', fontSize: 11 }}>{c.email}</div></td>
                  <td style={{ fontSize: 13 }}>{requestKind(c)}</td>
                  <td style={{ fontSize: 13 }}>{c.subject || '—'}</td>
                  <td>{fmtDay(c.created_at)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="st-btn-ghost" style={{ minHeight: 36 }} onClick={() => setViewing(c)}>Details</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager total={rows.length} limit={PAGE} offset={safe} onPage={setOffset} />
        </div>
      )}
      {viewing && (
        <div className="st-modal" role="dialog" aria-modal="true" aria-label={`Application from ${viewing.name || viewing.email}`}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setViewing(null); }}>
          <div className="st-modal-card" role="document" style={{ maxWidth: 640 }}>
            <AppDetail c={viewing} />
            <div className="st-modal-actions" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="st-btn-ghost" onClick={() => setViewing(null)}>Close</button>
                <button className="st-btn-ghost" title="Mark as handled without granting access"
                  onClick={() => decide(viewing, 'resolved')}>Resolve</button>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="st-btn-ghost st-btn-danger" onClick={() => decide(viewing, 'rejected')}>Reject</button>
                {isApplication(viewing) && status === 'open' && (
                  <button className="st-btn" onClick={() => approve(viewing)}>Approve</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmUI}
    </>
  );
}

/* ---------- events: organizer review queue (new events + claims) ---------- */
// New organizer events wait hidden until approved, and claims ask to link an
// existing event to an organizer (Imam, 2026-11-29).
function ReviewQueue({ onDecided }) {
  const notify = useNotify();
  const [confirmUI, dialog] = useConfirm();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    studio.get('/admin/event-reviews').then((d) => setData(d || { events: [], claims: [] }))
      .catch((e) => { setData({ events: [], claims: [] }); notify(e.message, true); });
  }, [notify]);
  useEffect(() => { load(); }, [load]);

  async function decide(kind, item, action, mergeInto = null) {
    if (busy) return;
    const what = kind === 'event' ? item.name : item.event_name;
    let note = '';
    if (action === 'reject') {
      note = await dialog.prompt({
        title: mergeInto ? `Link ${item.organizer_name || 'the organizer'} to the existing event instead?` : `Reject ${what}?`,
        placeholder: 'Note the organizer will see (optional)',
        confirmLabel: mergeInto ? 'Link instead' : 'Reject', danger: !mergeInto,
      });
      if (note === null) return;
    } else if (!await dialog.confirm({
      title: kind === 'event' ? `Approve ${what}?` : `Give ${what} to ${item.organizer_name}?`,
      message: kind === 'event'
        ? 'It goes public now, and the organizer earns their share of its sales.'
        : `${item.current_organizer_name ? `It is linked to ${item.current_organizer_name} now. ` : ''}Their dashboard and share follow this event, including sales from the last 90 days.`,
    })) return;
    setBusy(item.id);
    try {
      const path = kind === 'event' ? `/admin/events/${item.id}/review` : `/admin/event-claims/${item.id}`;
      await studio.post(path, { action, note: note || undefined, merge_into: mergeInto || undefined });
      notify(action === 'approve' ? 'Approved' : mergeInto ? 'Linked to the existing event' : 'Rejected');
      load();
      onDecided?.();
    } catch (e) { notify(e.message, true); }
    setBusy(null);
  }

  if (!data || (!data.events.length && !data.claims.length)) return confirmUI;
  const range = (a, b) => (b && String(b).slice(0, 10) !== String(a).slice(0, 10) ? `${fmtDay(a)} to ${fmtDay(b)}` : fmtDay(a));
  return (
    <div className="st-card" style={{ padding: '16px 22px', marginBottom: 16, borderColor: '#8a7a3a' }}>
      <h3 style={{ margin: '0 0 4px' }}>Waiting for review ({data.events.length + data.claims.length})</h3>
      <p className="st-csub" style={{ margin: '0 0 8px' }}>New organizer events stay hidden until approved. Claims link an existing event to an organizer.</p>
      {data.events.map((ev) => (
        <div key={ev.id} style={{ padding: '12px 0', borderTop: '1px solid #262626', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ color: '#9a9a9a', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em' }}>New event</div>
              <div style={{ fontWeight: 600 }}>{ev.name}</div>
              <div style={{ color: '#9a9a9a', fontSize: 12 }}>{[ev.venue, ev.region, range(ev.date_start, ev.date_end)].filter(Boolean).join(' · ')}</div>
              <div style={{ color: '#9a9a9a', fontSize: 12 }}>By {ev.organizer_name || '—'} {ev.organizer_email ? `(${ev.organizer_email})` : ''}</div>
              {ev.description && <div style={{ color: '#bdbdbd', fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{ev.description}</div>}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'start', flexWrap: 'wrap' }}>
              <button className="st-btn-ghost st-btn-danger" disabled={!!busy} onClick={() => decide('event', ev, 'reject')}>Reject</button>
              <button className="st-btn" disabled={!!busy} onClick={() => decide('event', ev, 'approve')}>Approve</button>
            </div>
          </div>
          {ev.matches?.length > 0 && (
            <div style={{ fontSize: 12, color: '#e8d68a' }}>
              Possible duplicate of:
              {ev.matches.map((m) => (
                <div key={m.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4, color: '#bdbdbd' }}>
                  <span>{m.name} · {[m.venue, fmtDay(m.date_start)].filter(Boolean).join(' · ')}</span>
                  <button className="st-btn-ghost" style={{ minHeight: 30, fontSize: 12 }} disabled={!!busy}
                    onClick={() => decide('event', ev, 'reject', m.id)}>Link organizer to this one instead</button>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      {data.claims.map((c) => (
        <div key={c.id} style={{ padding: '12px 0', borderTop: '1px solid #262626', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: '#9a9a9a', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em' }}>Claim</div>
            <div style={{ fontWeight: 600 }}>{c.organizer_name} wants {c.event_name}</div>
            <div style={{ color: '#9a9a9a', fontSize: 12 }}>{[c.venue, range(c.date_start, c.date_end)].filter(Boolean).join(' · ')} · {c.organizer_email}</div>
            <div style={{ color: c.current_organizer_name ? '#e8d68a' : '#9a9a9a', fontSize: 12 }}>
              {c.current_organizer_name ? `Linked now to ${c.current_organizer_name}` : 'No organizer yet'}
            </div>
            {c.note && <div style={{ color: '#bdbdbd', fontSize: 12, marginTop: 4, overflowWrap: 'anywhere' }}>“{c.note}”</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'start', flexWrap: 'wrap' }}>
            <button className="st-btn-ghost st-btn-danger" disabled={!!busy} onClick={() => decide('claim', c, 'reject')}>Reject</button>
            <button className="st-btn" disabled={!!busy} onClick={() => decide('claim', c, 'approve')}>Approve</button>
          </div>
        </div>
      ))}
      {confirmUI}
    </div>
  );
}

/* ---------- events: link results events to organizers (claim) ---------- */
function Events() {
  const notify = useNotify();
  const [confirmUI, dialog] = useConfirm();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [orgs, setOrgs] = useState([]);
  const [offset, setOffset] = useState(0);
  const PAGE = 15;
  const safe = Math.min(offset, Math.max(0, (Math.ceil(((rows || []).length) / PAGE) - 1) * PAGE));

  const search = useCallback((term) => {
    studio.get(`/admin/events${term.trim() ? `?q=${encodeURIComponent(term.trim())}` : ''}`)
      .then((r) => setRows(sortEventsForAdmin(r || []))).catch((e) => notify(e.message, true));
  }, [notify]);
  useEffect(() => {
    search('');
    studio.get('/admin/organizers').then(setOrgs).catch(() => {});
  }, [search]);

  async function link(ev, organizerId) {
    const org = orgs.find((o) => o.id === organizerId);
    const verb = organizerId ? `Link “${ev.name}” to ${org?.name || 'organizer'}?` : `Unlink “${ev.name}” from its organizer?`;
    if (!await dialog.confirm({
      title: verb,
      message: organizerId ? 'Their dashboard, revenue share and pre-book listing follow this event.' : undefined,
    })) return;
    try {
      const j = await studio.patch(`/admin/events/${ev.id}/organizer`, { organizer_id: organizerId || null });
      const updated = j.data || j;
      setRows((xs) => (xs || []).map((x) => (x.id === ev.id
        ? { ...x, organizer_id: updated.organizer_id, organizer_name: org?.name || null } : x)));
      notify(organizerId ? 'Event linked' : 'Event unlinked');
    } catch (e) { notify(e.message, true); }
  }

  const [qr, setQr] = useState(null); // { event, code }
  const [qrBusy, setQrBusy] = useState(false);

  // Venue QR for any event (results events included): mints the upload code
  // on first use, same minter the organizer dashboard uses.
  async function showQr(ev) {
    if (qrBusy) return;
    if (ev.upload_code) return setQr({ event: ev, code: ev.upload_code });
    setQrBusy(true);
    try {
      const j = await studio.post(`/admin/events/${ev.id}/upload-code`, {});
      const code = j?.upload_code || j?.data?.upload_code;
      if (!code) throw new Error('no code returned');
      setRows((xs) => (xs || []).map((x) => (x.id === ev.id ? { ...x, upload_code: code } : x)));
      setQr({ event: ev, code });
    } catch (e) { notify(e.message, true); }
    setQrBusy(false);
  }

  // Pre-book visibility: Auto lists shows that take online entries on EQEvents,
  // Show pins any event, Hide removes it.
  const pbVal = (ev) => (ev.prebook_open === true ? 'show' : ev.prebook_open === false ? 'hide' : 'auto');
  async function setPrebook(ev, v) {
    try {
      const j = await studio.patch(`/admin/events/${ev.id}`, { prebook_open: v === 'show' ? true : v === 'hide' ? false : null });
      const updated = j.data || j;
      setRows((xs) => (xs || []).map((x) => (x.id === ev.id ? { ...x, prebook_open: updated.prebook_open } : x)));
      notify(v === 'show' ? 'Shown in pre-book' : v === 'hide' ? 'Hidden from pre-book' : 'Pre-book follows online entries');
    } catch (e) { notify(e.message, true); }
  }

  return (
    <>
      <form className="st-form" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); search(q); }}>
        <label><span>Search events</span>
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type event name…" autoComplete="off" /></label>
      </form>
      <ReviewQueue onDecided={() => search(q)} />
      <NewEventForm onCreated={(ev) => { setRows((xs) => [ev, ...(xs || [])]); search(''); }} />
      {rows === null ? <p className="empty-note">Loading…</p> : !rows.length ? (
        <p className="empty-note">No events found.</p>
      ) : (
        <div className="st-card" style={{ padding: '6px 22px' }}>
          <div className="table-scroll"><table className="st-table">
            <thead><tr><th>Event</th><th>Date</th><th>Data</th><th>Pre-book</th><th>Organizer</th><th style={{ textAlign: 'right' }}>QR</th></tr></thead>
            <tbody>
              {rows.slice(safe, safe + PAGE).map((ev) => (
                <tr key={ev.id}>
                  <td><div style={{ fontWeight: 600 }}>{ev.name}{ev.review_status && <span style={{ marginLeft: 8, fontSize: 11, color: ev.review_status === 'pending' ? '#e8d68a' : '#f0b4b4' }}>{ev.review_status === 'pending' ? 'Waiting for review' : 'Not approved'}</span>}</div>
                    <div style={{ color: '#777', fontSize: 11 }}>{[ev.venue, ev.region].filter(Boolean).join(' · ')}</div></td>
                  <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDay(ev.date_start)}</td>
                  <td style={{ fontSize: 12, color: '#9a9a9a' }}>
                    {ev.class_count ? `${ev.class_count} classes` : 'No results yet'}
                  </td>
                  <td style={{ minWidth: 130 }}>
                    <SearchSelect value={pbVal(ev)} clearable={false} placeholder="Pre-book"
                      options={[{ id: 'auto', label: 'Auto' }, { id: 'show', label: 'Show' }, { id: 'hide', label: 'Hide' }]}
                      onChange={(id) => setPrebook(ev, id)} />
                  </td>
                  <td style={{ minWidth: 170 }}>
                    <SearchSelect value={ev.organizer_id || ''} clearable={false} placeholder="Organizer"
                      options={[{ id: '', label: '— none —' }, ...orgs.map((o) => ({ id: o.id, label: o.name }))]}
                      onChange={(id) => link(ev, id)} />
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="st-btn-ghost" style={{ minHeight: 36 }} onClick={() => showQr(ev)} disabled={qrBusy}
                      title="Venue QR poster for spectator uploads">
                      {ev.upload_code ? 'Show QR' : 'Create QR'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager total={rows.length} limit={PAGE} offset={safe} onPage={setOffset} />
          <p style={{ color: '#777', fontSize: 12, padding: '0 0 12px' }}>
            Pre-book: Auto lists shows with online entries on EQEvents, Show pins any event, Hide removes it. Linking gives the organizer this event — no cloning, no name clashes.
          </p>
        </div>
      )}
      {qr && <QrPosterModal qr={qr} onClose={() => setQr(null)} />}
      {confirmUI}
    </>
  );
}

function NewEventForm({ onCreated }) {
  const notify = useNotify();
  const [f, setF] = useState({ name: '', venue: '', region: '', date_start: '', date_end: '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.date_start) { notify('Name and start date are required.', true); return; }
    try {
      const j = await studio.post('/admin/events', {
        name: f.name.trim(), venue: f.venue.trim(), region: f.region.trim(),
        date_start: f.date_start, date_end: f.date_end || f.date_start,
      });
      const ev = j.data || j;
      if (!ev?.id) throw new Error('Event created — refresh the list to see it.');
      setF({ name: '', venue: '', region: '', date_start: '', date_end: '' });
      notify(`“${ev.name}” created`);
      onCreated(ev);
    } catch (err) { notify(err.message, true); }
  }
  const input = { minHeight: 44, padding: '0 12px', color: '#fff', background: '#0b0b0b', border: '1px solid #333', outline: 0, fontSize: 13 };
  return (
    <form onSubmit={submit} className="st-card" style={{ marginBottom: 16, display: 'grid', gap: 10 }}>
      <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>New event</p>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.4fr 1fr 1fr 1fr auto', gap: 10 }}>
        <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Event name" aria-label="Event name" style={input} />
        <input value={f.venue} onChange={(e) => set('venue', e.target.value)} placeholder="Venue" aria-label="Venue" style={input} />
        <input value={f.region} onChange={(e) => set('region', e.target.value)} placeholder="Region" aria-label="Region" style={input} />
        <input type="date" value={f.date_start} onChange={(e) => set('date_start', e.target.value)} aria-label="Start date" style={{ ...input, colorScheme: 'dark' }} />
        <input type="date" value={f.date_end} onChange={(e) => set('date_end', e.target.value)} aria-label="End date" style={{ ...input, colorScheme: 'dark' }} />
        <button type="submit" className="st-btn" style={{ minHeight: 44, whiteSpace: 'nowrap' }}>Add event</button>
      </div>
    </form>
  );
}
