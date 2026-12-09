'use client';
// EQ365 home banner carousel (Imam 2026-12-09: the hero only shows a banner
// carousel). Slides are real listings; all text is HTML over the photo.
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

function slideText(p) {
  if (isSponsorDeal(p)) return { eyebrow: 'Sponsor deal', cta: 'View deal' };
  return { eyebrow: marketOf(p.market)?.name || 'EQ365', cta: p.market === 'x' ? 'View horse' : 'Shop now' };
}

export default function HeroCarousel({ slides }) {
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
      {slides.map((p, i) => {
        const { eyebrow, cta } = slideText(p);
        const on = i === index;
        return (
          <div key={p.id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`}
            aria-hidden={!on} inert={!on} className={css.slide} data-on={on}>
            <ProductPhoto p={p} className={css.slideImg} />
            <div className={css.slideText}>
              <span className={css.badge}>{eyebrow}</span>
              <h2 className={css.slideTitle}>{p.title}</h2>
              <p className={css.slideLine}>{p.summary || priceLabel(p)}</p>
              <Link href={`/eq365/p/${p.slug}`} className={css.btn}>{cta} <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        );
      })}
      {many && (
        <>
          <button type="button" className={`${css.arrow} right-[64px]`} aria-label="Previous slide" onClick={() => go(index - 1)}>←</button>
          <button type="button" className={`${css.arrow} right-4`} aria-label="Next slide" onClick={() => go(index + 1)}>→</button>
          <div className={css.dots}>
            {slides.map((p, i) => (
              <button key={p.id} type="button" className={css.dot} aria-label={`Show slide ${i + 1}`} aria-current={i === index}
                onClick={() => go(i)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
