'use client';
// Categories per marketplace: the filter chips shoppers see. A hidden
// category stays on its products but is not offered as a filter.
import { useEffect, useState } from 'react';
import { CARD, H1, H2, SUB, TABLE, TABLEWRAP, TD, TH, BTN, BTN_PRIMARY } from '../../../../lib/admin-tokens';
import { FIELD, FormNotice } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { AdminCardsSk } from '../../../../components/Skeletons';
import Switch from '../../../../components/Switch';
import { MARKETS } from '../../../../lib/eq365.mjs';

function Row({ c, onSaved }) {
  const call = useAdminApi();
  const [name, setName] = useState(c.name);
  const [sort, setSort] = useState(String(c.sort));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dirty = name !== c.name || sort !== String(c.sort);
  async function save(patch = {}) {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      onSaved(await call(`/admin/eq365/categories/${c.id}`, { method: 'PUT', body: JSON.stringify({ market: c.market, slug: c.slug, name, sort, active: c.active, ...patch }) }));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <tr>
      <td className={TD}><input className={`${FIELD} w-full min-w-[180px]`} aria-label="Category name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />{err && <span role="alert" className="mt-1 block text-[12px] text-blood">{err}</span>}</td>
      <td className={TD}><input className={`${FIELD} w-20`} aria-label={`Order of ${c.name}`} inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} /></td>
      <td className={`${TD} tabular-nums`}>{c.products}</td>
      <td className={TD}><span className="flex items-center gap-2 text-[13px] text-muted"><Switch on={c.active} onFlip={() => save({ active: !c.active })} label={`Show ${c.name} in the shop`} />{c.active ? 'Shown' : 'Hidden'}</span></td>
      <td className={TD}>{dirty && <button className={BTN} disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>}</td>
    </tr>
  );
}

export default function Eq365Categories() {
  const call = useAdminApi();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState({ market: 'market', name: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { call('/admin/eq365/categories').then(setRows).catch((e) => setErr(e.message)); }, []);
  const saved = (c) => setRows((list) => list.map((x) => (x.id === c.id ? { ...x, ...c } : x)));

  async function create(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const sort = Math.max(0, ...rows.filter((c) => c.market === add.market).map((c) => c.sort)) + 1;
      const c = await call('/admin/eq365/categories', { method: 'POST', body: JSON.stringify({ ...add, sort }) });
      setRows((list) => [...list, { ...c, products: 0 }]);
      setAdd({ ...add, name: '' });
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  return (
    <>
      <h1 className={H1}>Shop categories</h1>
      <p className={SUB}>The filters shoppers use in each marketplace. Lower order numbers come first.</p>
      <FormNotice>{err}</FormNotice>
      <section className={CARD}>
        <h2 className={H2}>Add a category</h2>
        <form onSubmit={create} className="mt-3 flex flex-wrap gap-2">
          <select className={FIELD} aria-label="Marketplace" value={add.market} onChange={(e) => setAdd({ ...add, market: e.target.value })}>
            {MARKETS.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
          </select>
          <input className={`${FIELD} w-[min(260px,100%)]`} aria-label="New category name" placeholder="e.g. Saddle pads" required maxLength={60} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
          <button className={BTN_PRIMARY} disabled={busy || !rows}>{busy ? 'Adding…' : 'Add'}</button>
        </form>
      </section>
      {!rows ? <AdminCardsSk n={3} /> : MARKETS.map((m) => (
        <section key={m.key} className={CARD}>
          <h2 className={H2}>{m.name}</h2>
          <div className={TABLEWRAP}>
            <table className={TABLE}>
              <thead><tr><th className={TH}>Name</th><th className={TH}>Order</th><th className={TH}>Products</th><th className={TH}>In shop</th><th className={TH}><span className="sr-only">Save</span></th></tr></thead>
              <tbody>{rows.filter((c) => c.market === m.key).sort((a, b) => a.sort - b.sort).map((c) => <Row key={c.id} c={c} onSaved={saved} />)}</tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
