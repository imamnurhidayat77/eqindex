'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { MIN_SEARCH_CHARS, unrankedMatches } from '../lib/unranked-matches.mjs';

const SEARCH_DELAY_MS = 250;
const SEARCH_LIMIT = 20;

// Search hits that have results but are not on the ranking board yet.
// kind: 'horse' | 'rider'.
export default function UnrankedMatches({ kind, q, boardRows }) {
  const [hits, setHits] = useState([]);
  const term = q.trim();

  useEffect(() => {
    if (term.length < MIN_SEARCH_CHARS) { setHits([]); return undefined; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`${API}/api/${kind}s/search?q=${encodeURIComponent(term)}&limit=${SEARCH_LIMIT}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((j) => setHits(j.data || []))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [kind, term]);

  const extra = term.length < MIN_SEARCH_CHARS ? [] : unrankedMatches(hits, boardRows, `${kind}_id`);
  if (!extra.length) return null;
  return (
    <section className="mt-3 rounded-lg border border-line bg-card p-4" aria-label={`Other ${kind}s matching your search`}>
      <h2 className="text-[13px] font-medium text-white">Not ranked yet</h2>
      <p className="mt-0.5 text-[12px] text-muted">
        These {kind}s match “{term}” but aren’t on this ranking yet. Open one to see all their results.
      </p>
      <ul className="mt-2.5 flex flex-wrap gap-2">
        {extra.map((x) => (
          <li key={x.id}>
            <Link href={`/${kind}s/${x.slug || x.id}`}
              className="inline-flex rounded-md border border-line px-2.5 py-1 text-[13px] text-white no-underline hover:border-muted/50">
              {x.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
