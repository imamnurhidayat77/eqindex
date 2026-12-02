'use client';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { talentFor } from '../lib/talent';
import TalentFern from './TalentFern';

// One /talent-squads read per page load, shared by every fern on the page.
let talentPromise = null;
const loadTalent = () => {
  talentPromise ||= fetch(`${API}/talent-squads`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return talentPromise;
};

// ESNZ squad fern for a rider or horse id, for any name on the site.
// Renders nothing until the squads load, or when they are not in a squad.
export default function Fern({ kind, id, size = 15, tooltip = false }) {
  const [talent, setTalent] = useState(null);
  useEffect(() => {
    let live = true;
    if (id) loadTalent().then((t) => { if (live) setTalent(t); });
    return () => { live = false; };
  }, [id]);
  const level = talentFor(talent, kind, id);
  if (!level) return null;
  return <span className="ml-1.5 inline-flex align-middle"><TalentFern level={level} season={talent.season} size={size} tooltip={tooltip} /></span>;
}
