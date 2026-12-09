'use client';
// Heart that saves a listing (useSaved). Instant, no animation beyond the fill.
import { useSaved } from './useSaved';

export default function SaveButton({ p, className = '' }) {
  const { saved, toggle } = useSaved();
  const on = saved.has(p.id);
  return (
    <button type="button" onClick={() => toggle(p.id)} aria-pressed={on} aria-label={on ? `Remove ${p.title} from saved` : `Save ${p.title}`}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-[#101010]/80 text-white backdrop-blur transition-[border-color,transform] duration-150 ease-out hover:border-white active:scale-[0.94] motion-reduce:active:scale-100 ${className}`}>
      <svg viewBox="0 0 24 24" className={`h-[18px] w-[18px] ${on ? 'fill-[#ffc400] text-[#ffc400]' : 'fill-transparent'}`} stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
      </svg>
    </button>
  );
}
