// Admin > Missing breeders > Save all: one change per listed horse that has a
// breeder to save. A name typed or picked in the row wins over the suggestion.
// Shape matches POST /admin/breeders/import (old_breeder '' = still missing).
// Most likely first: picked, then name matches by share, then AI guesses.
export function bulkBreederChanges(horses, picks = {}) {
  const rank = (c) => (c.source === 'picked' ? 101 : c.share ?? (c.confidence === 'high' ? 90 : c.source === 'name' ? 50 : -1));
  return horses.flatMap((h) => {
    const picked = String(picks[h.id] || '').trim();
    const breeder = picked || String(h.suggestion?.breeder || '').trim();
    if (!breeder) return [];
    const s = picked ? {} : h.suggestion;
    return [{ id: h.id, horse: h.name, old_breeder: '', new_breeder: breeder, source: picked ? 'picked' : s.source,
      share: s.share, confidence: s.confidence, reason: s.reason }];
  }).sort((a, b) => rank(b) - rank(a));
}

// Dialog text for how likely a change is right: label + optional detail.
export function likelihood(c) {
  if (c.source === 'picked') return { label: 'Picked', detail: '' };
  if (c.source === 'ai') return { label: 'AI guess', detail: c.reason || '' };
  const label = c.share != null ? `${c.share}%` : c.confidence === 'high' ? 'High' : 'Medium';
  return { label, detail: c.reason || '' };
}
