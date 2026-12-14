'use client';
import { useMemo, useState } from 'react';
import Modal, { BTN_OUTLINE } from '../../../../components/Modal';
import { useAdminApi } from '../../../../components/useAdminApi';
import { BTN_PRIMARY } from '../../../../lib/admin-tokens';
import { likelihood, breederCounts } from '../../../../lib/breeder-bulk.mjs';

const MINI_TH = 'sticky top-0 bg-card text-left text-[12px] text-muted font-medium px-2 py-2 border-b border-line';
const MINI_TD = 'px-2 py-1.5 border-b border-rowline align-top';
const n = (x, one, many = `${one}s`) => `${x.toLocaleString('en-NZ')} ${x === 1 ? one : many}`;

// Admin > Missing breeders > Save all: review every listed breeder (untick the
// wrong ones), then write them in one call. Uses the sheet import endpoint, so
// a horse that got a breeder meanwhile is left alone. AI guesses start
// unticked: they have no evidence from our data, so the admin opts in.
function LikelihoodCell({ l }) {
  return (
    <td className={`${MINI_TD} text-muted`}>
      <span className="text-body whitespace-nowrap">{l.label}</span>
      {l.evidence && <div className={`text-[12px] ${l.isNew ? 'text-gold' : 'text-moss'}`}>{l.evidence}</div>}
      {l.detail && <div className="text-faint text-[11px] break-words">{l.detail}</div>}
    </td>
  );
}

export default function SaveAll({ changes, breeders, onClose, onSaved }) {
  const call = useAdminApi();
  const counts = useMemo(() => breederCounts(breeders), [breeders]);
  const aiIds = useMemo(() => changes.filter((c) => c.source === 'ai').map((c) => c.id), [changes]);
  const [off, setOff] = useState(() => new Set(aiIds));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const chosen = changes.filter((c) => !off.has(c.id));
  const allOn = off.size === 0;
  const aiOn = aiIds.length > 0 && aiIds.every((id) => !off.has(id));
  const setAi = (on) => setOff((cur) => {
    const next = new Set(cur);
    for (const id of aiIds) { if (on) next.delete(id); else next.add(id); }
    return next;
  });

  const flip = (id) => setOff((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  async function save() {
    setBusy(true); setErr('');
    try {
      const body = chosen.map(({ id, old_breeder, new_breeder }) => ({ id, old_breeder, new_breeder }));
      const out = await call('/admin/breeders/import', { method: 'POST', body: JSON.stringify({ changes: body }) });
      onSaved(out);
    } catch (e) { setErr(e.message); setBusy(false); }
  }

  return (
    <Modal wide title={`Save ${n(changes.length, 'breeder')}`} onClose={busy ? () => {} : onClose}
      sub="Each listed horse gets the breeder shown: the one picked in its row, otherwise the suggestion. Likeliest first; the % is the share of horses with that name pattern bred there. AI guesses start unticked. Untick any that look wrong."
      footer={[
        <button key="cancel" type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>,
        <button key="go" type="button" className={`${BTN_PRIMARY} disabled:opacity-60`} disabled={busy || !chosen.length} onClick={save}>
          {busy ? 'Saving…' : chosen.length ? `Save ${n(chosen.length, 'breeder')}` : 'Save'}
        </button>,
      ]}>
      {aiIds.length > 0 && (
        <div className="mb-3 flex justify-end">
          <button type="button" className={BTN_OUTLINE} onClick={() => setAi(!aiOn)} disabled={busy}>
            {aiOn ? 'Untick' : 'Tick'} {n(aiIds.length, 'AI guess', 'AI guesses')}
          </button>
        </div>
      )}
      <div className="max-h-[400px] overflow-auto rounded-md border border-line">
        <table className="w-full border-collapse text-[13px]">
          <thead><tr>
            <th className={`${MINI_TH} w-8`}>
              <input type="checkbox" className="h-4 w-4 accent-gold" aria-label="Select all horses" checked={allOn}
                onChange={() => setOff(allOn ? new Set(changes.map((c) => c.id)) : new Set())} disabled={busy} />
            </th>
            <th className={MINI_TH}>Horse</th><th className={MINI_TH}>Breeder</th><th className={MINI_TH}>Likelihood</th>
          </tr></thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.id} className={off.has(c.id) ? 'opacity-50' : undefined}>
                <td className={`${MINI_TD} w-8`}>
                  <input type="checkbox" className="h-4 w-4 accent-gold" aria-label={`Save ${c.new_breeder} for ${c.horse}`}
                    checked={!off.has(c.id)} onChange={() => flip(c.id)} disabled={busy} />
                </td>
                <td className={`${MINI_TD} font-medium break-words`}>{c.horse}</td>
                <td className={`${MINI_TD} break-words`}>{c.new_breeder}</td>
                <LikelihoodCell l={likelihood(c, counts)} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {err && <p className="mt-3 text-blood text-[13px]" role="alert">{err}</p>}
    </Modal>
  );
}
