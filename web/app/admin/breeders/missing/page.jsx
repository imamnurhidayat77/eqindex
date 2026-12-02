'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN, BTN_PRIMARY, LINK } from '../../../../lib/admin-tokens';
import { FIELD } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { TableRowsSk } from '../../../../components/Skeletons';
import Dropdown from '../../../../components/Dropdown';
import { Pagination } from '../../../../components/list-controls';
import { usePaged } from '../../../../components/usePaged';
import { fmtDay } from '../../../../lib/dates';
import ImportSheet from './ImportSheet';

// Same window as NEW_HORSE_DAYS in api/src/routes/breeders.js.
const NEW_DAYS = 30;
const SCOPES = [
  { value: 'new', label: `Added: Last ${NEW_DAYS} days` },
  { value: 'all', label: 'Added: Any time' },
];

function BreederCell({ horse, onSaved }) {
  const call = useAdminApi();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    const breeder = value.trim();
    if (!breeder) return;
    setBusy(true); setErr('');
    try {
      await call(`/admin/horses/${horse.id}`, { method: 'PATCH', body: JSON.stringify({ breeder }) });
      onSaved(horse, breeder);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={save} className="flex items-center gap-2 min-w-[260px]">
      <input className={`${FIELD} flex-1`} value={value} onChange={(e) => setValue(e.target.value)} list="breeder-names"
        placeholder="Type or pick a breeder" aria-label={`Breeder for ${horse.name}`} maxLength={200} autoComplete="off" disabled={busy} />
      <button type="submit" className={`${BTN_PRIMARY} disabled:opacity-60`} disabled={busy || !value.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      {err && <span className="text-blood text-[12px]" role="alert">{err}</span>}
    </form>
  );
}

export default function MissingBreeders() {
  const call = useAdminApi();
  const [scope, setScope] = useState('new');
  const [rows, setRows] = useState([]);
  const [breeders, setBreeders] = useState([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    call('/admin/breeders').then((b) => setBreeders((b || []).map((x) => x.name))).catch(() => {});
  }, [reload]);
  useEffect(() => {
    (async () => {
      setLoading(true); setErr('');
      try { setRows(await call(`/admin/breeders/missing?scope=${scope}`) || []); }
      catch (e) { setErr(e.message); }
      setLoading(false);
    })();
  }, [scope, reload]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? rows.filter((r) => r.name.toLowerCase().includes(needle)) : rows;
  }, [rows, q]);
  const { view, pager } = usePaged(shown);

  function saved(horse, breeder) {
    setRows((cur) => cur.filter((r) => r.id !== horse.id));
    if (!breeders.some((b) => b.toLowerCase() === breeder.toLowerCase())) setBreeders((cur) => [...cur, breeder]);
    setNotice(`${horse.name}: breeder set to “${breeder}”.`);
  }

  return (
    <>
      <h1 className={H1}>Missing breeders</h1>
      <p className={SUB}>Horses with no breeder, newest first. Type a breeder and press Enter or Save, and the horse leaves the list.
        To fill many at once, use Import sheet with a filled-in horses export.
        A name that is not in <Link className={LINK} href="/admin/breeders">Breeders</Link> yet is added there.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm" role="status">{notice}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search horse…"
          aria-label="Search horses" style={{ maxWidth: 320, width: '100%' }} />
        <Dropdown variant="input" ariaLabel="When the horse was added" value={scope} options={SCOPES} onSelect={(o) => setScope(o.value)} />
        <button type="button" className={`${BTN} sm:ml-auto`} onClick={() => { setNotice(''); setImporting(true); }}>Import sheet</button>
      </div>
      {importing && <ImportSheet onClose={() => setImporting(false)} onImported={() => setReload((x) => x + 1)} />}
      <datalist id="breeder-names">{breeders.map((b) => <option key={b} value={b} />)}</datalist>
      <section className={CARD}>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>Horse</th><th className={TH}>Added</th><th className={`${TH} ${NUM}`}>Starts</th>
              <th className={TH}>Last seen</th><th className={TH}>Breeder</th>
            </tr></thead>
            <tbody>
              {!loading && view.map((h) => (
                <tr key={h.id}>
                  <td className={`${TD} max-w-[280px]`}>
                    <a className="font-semibold break-words hover:underline" href={`/horses/${h.slug || h.id}`} target="_blank" rel="noopener noreferrer">{h.name}</a>
                    {(h.sire || h.dam || h.year_of_birth) && (
                      <div className="text-faint text-[11px]">{[h.year_of_birth, [h.sire, h.dam].filter(Boolean).join(' x ')].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>{fmtDay(h.created_at)}</td>
                  <td className={`${TD} ${NUM}`}>{h.starts}</td>
                  <td className={`${TD} text-muted text-[12px] max-w-[240px]`}>
                    {h.last_event ? <>{h.last_event}{h.last_rider && <div className="text-faint">{h.last_rider}</div>}</> : '—'}
                  </td>
                  <td className={TD}><BreederCell horse={h} onSaved={saved} /></td>
                </tr>
              ))}
              {!view.length && !loading && (
                <tr><td colSpan={5} className={EMPTY}>
                  {rows.length ? 'No horses match.' : scope === 'new' ? `Every horse added in the last ${NEW_DAYS} days has a breeder.` : 'Every horse has a breeder.'}
                </td></tr>
              )}
              {loading && <TableRowsSk rows={6} />}
            </tbody>
          </table>
        </div>
        <Pagination {...pager} />
      </section>
    </>
  );
}
