// ESNZ talent squads -> fern colours (Charles 2026-12-03). Highest level
// first; the black fern gets a light outline so it shows on the dark site. Keys match the API's talent_squad_members.level allowlist.
export const TALENT_LEVELS = [
  { key: 'squad', squad: 'High Performance Squad', fern: 'Silver Fern', color: '#D4D9E0' },
  { key: 'futures', squad: 'High Performance Futures Squad', fern: 'Black Fern', color: '#0A0A0A', outline: '#C3CAD4' },
  { key: 'potential', squad: 'High Performance Potential', fern: 'Blue Fern', color: '#3B82F6' },
  { key: 'development', squad: 'Talent Development Squad', fern: 'Green Fern', color: '#22A559' },
  { key: 'identification', squad: 'Talent Identification Squad', fern: 'Yellow Fern', color: '#FACC15' },
];

export const talentLevel = (key) => TALENT_LEVELS.find((l) => l.key === key) || null;

// GET /talent-squads body -> the level of one rider or horse, or null.
export function talentFor(talent, kind, id) {
  if (!talent || !id) return null;
  const map = kind === 'horse' ? talent.horses : talent.riders;
  return talentLevel(map?.[id]);
}

// "ESNZ High Performance Squad 2026/27" for tooltips and screen readers.
export const talentText = (level, season) =>
  `ESNZ ${level.squad}${season?.label ? ` ${season.label}` : ''}`;
