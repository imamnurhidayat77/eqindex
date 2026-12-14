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

const nameKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// Breeders list -> lookup of horse counts by name (case and spacing ignored).
export function breederCounts(breeders = []) {
  return new Map(breeders.map((b) => [nameKey(b.name), b.horses]));
}

// Dialog text for how likely a change is right: label + optional detail.
// AI has no share to show, so it gets evidence from our own data instead:
// whether the breeder already exists (and with how many horses) or is new.
export function likelihood(c, counts = new Map()) {
  if (c.source === 'picked') return { label: 'Picked', detail: '' };
  if (c.source === 'ai') {
    const horses = counts.get(nameKey(c.new_breeder));
    const evidence = horses ? `Known breeder · ${horses} horse${horses === 1 ? '' : 's'}` : 'New name, check it';
    return { label: 'AI guess', detail: c.reason || '', evidence, isNew: !horses };
  }
  const label = c.share != null ? `${c.share}%` : c.confidence === 'high' ? 'High' : 'Medium';
  return { label, detail: c.reason || '' };
}
