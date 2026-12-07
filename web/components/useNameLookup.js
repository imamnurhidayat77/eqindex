'use client';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';

const LOOKUP_DELAY_MS = 200;

// Riders or horses EQIndex already knows whose name matches what is typed
// (2+ letters), as Combobox options. Picking one keeps results on one profile;
// a name not found is typed in as it is.
export function useNameLookup(type, value) {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) { setOptions([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/entries/lookup?type=${type}&q=${encodeURIComponent(q)}`, { cache: 'no-store' });
        if (r.ok) setOptions(((await r.json()).data || []).map((x) => ({ value: x.name, label: x.name, meta: x.meta || undefined })));
      } catch { /* keep the last list */ }
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [type, value]);
  return options;
}
