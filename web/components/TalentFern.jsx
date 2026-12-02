import { talentText } from '../lib/talent';

// Fern frond, computed once: a curved midrib with tapered leaflets that point
// toward the tip and shorten from base to tip. 24x24 box, filled so it reads
// as a fern even at 14px.
const LEAFLETS = 8;
const P0 = [3.5, 21.5];
const P1 = [6.5, 8];
const P2 = [20.5, 2.5];
const at = (t) => [0, 1].map((i) => (1 - t) ** 2 * P0[i] + 2 * (1 - t) * t * P1[i] + t ** 2 * P2[i]);
const f2 = (n) => n.toFixed(2);
const FERN = (() => {
  let leaves = '';
  for (let i = 0; i < LEAFLETS; i += 1) {
    const t = 0.12 + (i / LEAFLETS) * 0.82;
    const [x, y] = at(t);
    const [x2, y2] = at(t + 0.01);
    const step = Math.hypot(x2 - x, y2 - y);
    const tx = (x2 - x) / step, ty = (y2 - y) / step; // along the midrib
    const len = 7.2 * (1 - t) + 1.6;
    const half = 1.05 * (1 - t) + 0.4; // half the blade's width at its base
    for (const side of [1, -1]) {
      const dx = tx * 0.64 - ty * side * 0.77, dy = ty * 0.64 + tx * side * 0.77; // ~50deg off the rib
      const nx = -dy * half, ny = dx * half;
      const mx = x + dx * len * 0.45, my = y + dy * len * 0.45;
      leaves += `M${f2(x + nx)} ${f2(y + ny)}Q${f2(mx + nx * 1.2)} ${f2(my + ny * 1.2)} ${f2(x + dx * len)} ${f2(y + dy * len)}`
        + `Q${f2(mx - nx * 1.2)} ${f2(my - ny * 1.2)} ${f2(x - nx)} ${f2(y - ny)}Z`;
    }
  }
  return { leaves, rib: `M${P0[0]} ${P0[1]}Q${P1[0]} ${P1[1]} ${P2[0]} ${P2[1]}` };
})();

// Coloured fern for an ESNZ squad member. `tooltip` shows the hover/focus
// card (profile headers); lists use the native title so a table's overflow
// can't clip it.
export default function TalentFern({ level, season, size = 18, tooltip = false }) {
  if (!level) return null;
  const text = talentText(level, season);
  const svg = (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {level.halo && (
        <g fill={level.halo} stroke={level.halo} strokeWidth="1.1" strokeLinejoin="round">
          <path d={FERN.leaves} />
          <path d={FERN.rib} fill="none" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      <path d={FERN.leaves} fill={level.color} />
      <path d={FERN.rib} fill="none" stroke={level.color} strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
  if (!tooltip) {
    return <span role="img" aria-label={`${level.fern}: ${text}`} title={`${level.fern} · ${text}`} className="inline-flex shrink-0 align-[-3px]">{svg}</span>;
  }
  return (
    <span tabIndex={0} role="img" aria-label={`${level.fern}: ${text}`} className="group relative inline-flex shrink-0 cursor-default rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">
      {svg}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-card2 px-2.5 py-1.5 text-center opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-hover:delay-150 group-focus-within:opacity-100 motion-reduce:transition-none">
        <span className="block text-[12px] font-semibold text-white">{level.fern}</span>
        <span className="block text-[11px] font-normal tracking-normal text-muted">{text}</span>
      </span>
    </span>
  );
}
