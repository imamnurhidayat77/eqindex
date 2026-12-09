'use client';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { talentFor } from '../lib/talent';
import { eqxStatusFor } from '../lib/eqx.mjs';
import TalentFern from './TalentFern';
import EqxTag from './EqxTag';

// One read per page load of each list, shared by every badge on the page.
const once = (path) => {
  let p = null;
  return () => {
    p ||= fetch(`${API}${path}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return p;
  };
};
const loadTalent = once('/talent-squads');
const loadEqx = once('/api/eqx/marks');

// Badges after any rider or horse name on the site: the ESNZ squad fern, and
// for horses the EQX tag (for sale, lease, syndication). Renders nothing
// until the lists load, or when there is nothing to show.
export default function Fern({ kind, id, size = 15 }) {
  const [talent, setTalent] = useState(null);
  const [eqx, setEqx] = useState(null);
  useEffect(() => {
    let live = true;
    if (id) loadTalent().then((t) => { if (live) setTalent(t); });
    if (id && kind === 'horse') loadEqx().then((m) => { if (live) setEqx(m?.data || null); });
    return () => { live = false; };
  }, [id, kind]);
  const level = talentFor(talent, kind, id);
  const status = kind === 'horse' ? eqxStatusFor(eqx, id) : null;
  if (!level && !status) return null;
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 align-middle">
      {level && <TalentFern level={level} season={talent.season} size={size} />}
      {status && <EqxTag status={status} size={size} />}
    </span>
  );
}
