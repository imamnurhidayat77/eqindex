// Public sponsor line for a show: naming sponsor first and larger, then the
// rest. Logos sit on a light tile (most sponsor logos are dark on clear) and
// stay grey until hovered, so the page keeps its calm look.
import { TIER_LABEL, logoSrc } from '../lib/sponsors.mjs';

function Logo({ s, big }) {
  const src = logoSrc(s.logo_url);
  const box = big ? 'h-16 w-44' : 'h-12 w-32';
  const inner = src
    ? <img src={src} alt={s.name} loading="lazy" className="h-full w-full object-contain grayscale transition duration-200 ease-out group-hover:grayscale-0" />
    : <span className="px-2 text-center text-[13px] font-semibold leading-tight text-black [overflow-wrap:anywhere]">{s.name}</span>;
  const tile = <span className={`flex ${box} items-center justify-center bg-white p-2`}>{inner}</span>;
  return s.link_url
    ? <a href={s.link_url} target="_blank" rel="noopener noreferrer sponsored" title={s.name} className="group block">{tile}</a>
    : <span title={s.name} className="group block">{tile}</span>;
}

export default function SponsorStrip({ sponsors, className = '' }) {
  if (!sponsors?.length) return null;
  const naming = sponsors.filter((s) => s.tier === 'naming');
  const rest = sponsors.filter((s) => s.tier !== 'naming');
  return (
    <section aria-label="Show sponsors" className={className}>
      <p className="eyebrow mb-3">{naming.length && !rest.length ? TIER_LABEL.naming : 'Sponsors'}</p>
      <div className="flex flex-wrap items-center gap-3">
        {naming.map((s) => <Logo key={s.name} s={s} big />)}
        {rest.map((s) => <Logo key={s.name} s={s} />)}
      </div>
    </section>
  );
}
