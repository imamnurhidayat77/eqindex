'use client';
// EQ365 home banner carousel (Imam 2026-12-09: the hero only shows a banner
// carousel, sponsor ads included). Slides: admin banners first (migration
// 156), then featured listings. All text is HTML, never baked into a photo.
// Baymard carousel rules: auto-advance only on desktop, pause on hover and
// focus, stop for good after any manual move, never on phones or with
// reduced motion; swipe, arrows and dots; one slide = static, no controls.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { isSponsorDeal, marketOf, priceLabel } from '../../lib/eq365.mjs';
import { ProductPhoto } from './ProductCard';
import css from './shop.module.css';

const ADVANCE_MS = 6000;
// Horizontal drag (px) that counts as a swipe.
const SWIPE_PX = 40;
const AUTO_QUERY = '(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

// One shape for both kinds of slide.
function fromListing(p) {
  const deal = isSponsorDeal(p);
  return {
    key: p.id, title: p.title, line: p.summary || priceLabel(p), href: `/eq365/p/${p.slug}`, photo: <ProductPhoto p={p} className={css.slideImg} />,
    eyebrow: deal ? 'Sponsor deal' : marketOf(p.market)?.name || 'EQ365', cta: deal ? 'View deal' : p.market === 'x' ? 'View horse' : 'Shop now',
  };
}
function fromBanner(b) {
  return {
    key: b.id, title: b.title, line: b.body, href: b.link_url, external: b.link_url.startsWith('https://'), sponsored: !!b.sponsor_name,
    eyebrow: b.sponsor_name || 'EQ365', cta: b.button_label,
    photo: <img src={b.image} alt="" className={`h-full w-full object-cover ${css.slideImg}`} />,
  };
}

export default function HeroCarousel({ banners = [], listings = [] }) {
  const slides = [...banners.map(fromBanner), ...listings.map(fromListing)];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const startX = useRef(null);
  const many = slides.length > 1;

  useEffect(() => {
    if (!many || paused || stopped || !window.matchMedia(AUTO_QUERY).matches) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % slides.length), ADVANCE_MS);
    return () => clearInterval(t);
  }, [many, paused, stopped, slides.length]);

  // Any manual move stops auto-advance for good.
  const go = (i) => { setStopped(true); setIndex((i + slides.length) % slides.length); };

  return (
    <section aria-roledescription="carousel" aria-label="Featured on EQ365" className={css.carousel}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false); }}
      onPointerDown={(e) => { if (e.pointerType !== 'mouse') startX.current = e.clientX; }}
      onPointerUp={(e) => {
        if (startX.current === null) return;
        const dx = e.clientX - startX.current;
        startX.current = null;
        if (many && Math.abs(dx) > SWIPE_PX) go(index + (dx < 0 ? 1 : -1));
      }}>
      {slides.map((sl, i) => {
        const on = i === index;
        // Sponsor sites open in a new tab and are marked as paid links.
        const away = sl.external ? { target: '_blank', rel: sl.sponsored ? 'sponsored noopener' : 'noopener' } : {};
        const Go = sl.external ? 'a' : Link;
        return (
          <div key={sl.key} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`}
            aria-hidden={!on} inert={!on} className={css.slide} data-on={on}>
            {sl.photo}
            <div className={css.slideText}>
              <span className="flex flex-wrap items-center gap-2">
                <span className={css.badge}>{sl.eyebrow}</span>
                {sl.sponsored && <span className={css.badgeQuiet}>Sponsored</span>}
              </span>
              <h2 className={css.slideTitle}>{sl.title}</h2>
              {sl.line && <p className={css.slideLine}>{sl.line}</p>}
              <Go href={sl.href} className={css.btn} {...away}>{sl.cta} <span aria-hidden="true">{sl.external ? '↗' : '→'}</span></Go>
            </div>
          </div>
        );
      })}
      {many && (
        <>
          <button type="button" className={`${css.arrow} right-[64px]`} aria-label="Previous slide" onClick={() => go(index - 1)}>←</button>
          <button type="button" className={`${css.arrow} right-4`} aria-label="Next slide" onClick={() => go(index + 1)}>→</button>
          <div className={css.dots}>
            {slides.map((sl, i) => (
              <button key={sl.key} type="button" className={css.dot} aria-label={`Show slide ${i + 1}`} aria-current={i === index}
                onClick={() => go(i)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
