// The fern drawing, shared by the inline fern and its tooltip. No hooks, so
// server and client components can both render it.
// A curved midrib with tapered leaflets that point toward the tip and shorten
// from base to tip, in a 24x24 box, filled so it reads even at 14px.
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

// A dark-coloured fern (the Black Fern) sits on a light rounded tile so it
// stays visible on the dark site; the others are drawn bare.
export default function FernIcon({ level, size = 18 }) {
  const tile = level.tile;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      {tile && <rect width="24" height="24" rx="6" fill={tile} />}
      <g transform={tile ? 'translate(2.4 2.4) scale(0.8)' : undefined}>
        <path d={FERN.leaves} fill={level.color} />
        <path d={FERN.rib} fill="none" stroke={level.color} strokeWidth="1.3" strokeLinecap="round" />
      </g>
    </svg>
  );
}
