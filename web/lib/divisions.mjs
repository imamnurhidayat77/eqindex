// Division summary helpers shared by the horse, rider and breeder pages.
// World Cup rounds count inside Gold (Charles 2026-12-03), same as the
// Standings page, so no page shows a separate World Cup division.

export const WORLD_CUP_KEY = 'world_cup';
export const GOLD_KEY = 'gold';

// v0.3 fallback divisions when no active scoring version is published.
export const DEFAULT_DIVS = [
  { key: 'development', label: 'Development', min: null, max: 100, color: '#6E7681' },
  { key: 'copper', label: 'Copper', min: 100, max: 120, color: '#D9643A' },
  { key: 'bronze', label: 'Bronze', min: 120, max: 130, color: '#9A7A3A' },
  { key: 'silver', label: 'Silver', min: 130, max: 145, color: '#C9CED6' },
  { key: 'gold', label: 'Gold', min: 145, max: null, color: '#FFD700' },
];

// Height band lookup, min included, max not (matches api/src/scoring/calc.js).
export function divisionFor(heightCm, divs) {
  if (heightCm === null || heightCm === undefined || heightCm === '' || Number.isNaN(Number(heightCm))) return null;
  const hgt = Number(heightCm);
  return (divs || []).find((d) =>
    (d.min === null || d.min === undefined || hgt >= d.min) &&
    (d.max === null || d.max === undefined || hgt < d.max)) || null;
}

// Active scoring divisions minus World Cup (its rounds go to Gold).
export function summaryDivisions(scoringDivs) {
  const divs = Array.isArray(scoringDivs) && scoringDivs.length ? scoringDivs : DEFAULT_DIVS;
  return divs.filter((d) => d.key !== WORLD_CUP_KEY);
}

// Division key for one round: a World Cup class is Gold at any height.
export function roundDivisionKey(round, divs) {
  if (round?.is_world_cup) return GOLD_KEY;
  return divisionFor(round?.height_cm, divs)?.key || '';
}

const isZero = (v) => v !== null && v !== undefined && v !== '' && Number(v) === 0;
const hasValue = (v) => v !== null && v !== undefined && v !== '';

// Rounds and clears one class result adds to the division summary. A class
// with a second phase (jump-off or round 2) is two rounds, so a double clear
// counts as two clear rounds (Charles 2026-12-03).
export function roundTally(r) {
  const second = hasValue(r?.jumpoff_faults) || hasValue(r?.round2_faults);
  const secondClear = isZero(r?.jumpoff_faults) || isZero(r?.round2_faults);
  const firstClear = !!r?.clear_round;
  return {
    rounds: second ? 2 : 1,
    clears: (firstClear ? 1 : 0) + (firstClear && secondClear ? 1 : 0),
  };
}
