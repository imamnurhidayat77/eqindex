'use client';
// "Main Events → EQIndex" bookmarklet link. main-events.com blocks servers
// (Cloudflare), so the admin runs public/main-events-export.js in their own
// browser and uploads the CSV it downloads. The href is set through the DOM:
// React refuses javascript: URLs as props.
import { useEffect, useRef, useState } from 'react';

const SCRIPT_URL = '/main-events-export.js';

export default function MainEventsBookmark() {
  const link = useRef(null);
  const [ready, setReady] = useState(false);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(SCRIPT_URL).then((r) => (r.ok ? r.text() : Promise.reject())).then((src) => {
      if (!live || !link.current) return;
      link.current.setAttribute('href', `javascript:${encodeURIComponent(src)}`);
      setReady(true);
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  return (
    <div className="mt-6 w-full max-w-[640px] rounded-xl border border-line bg-card p-3.5 text-left">
      <div className="text-[14px] font-semibold text-white">Main Events shows</div>
      <p className="text-[12px] text-muted mt-0.5">
        Drag this button to your bookmarks bar once. Then open the show&apos;s Classes page on main-events.com,
        click the bookmark, and upload the CSV it downloads here.
      </p>
      <a ref={link} draggable={ready} aria-disabled={!ready}
        onClick={(e) => { e.preventDefault(); setHint(true); }}
        className={`mt-2.5 inline-flex items-center rounded-lg border border-gold/60 px-3 py-1.5 text-[13px] font-semibold text-gold no-underline cursor-grab ${ready ? '' : 'opacity-50 pointer-events-none'}`}>
        Main Events → EQIndex
      </a>
      {hint && <p className="text-[12px] text-faint mt-1.5" role="status">Drag it to the bookmarks bar instead. It only works on main-events.com.</p>}
    </div>
  );
}
