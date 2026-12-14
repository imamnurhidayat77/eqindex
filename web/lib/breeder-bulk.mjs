// Admin > Missing breeders > Save all: one change per listed horse that has a
// breeder to save. A name typed or picked in the row wins over the suggestion.
// Shape matches POST /admin/breeders/import (old_breeder '' = still missing).
export function bulkBreederChanges(horses, picks = {}) {
  return horses.flatMap((h) => {
    const picked = String(picks[h.id] || '').trim();
    const breeder = picked || String(h.suggestion?.breeder || '').trim();
    if (!breeder) return [];
    return [{ id: h.id, horse: h.name, old_breeder: '', new_breeder: breeder, source: picked ? 'picked' : h.suggestion.source }];
  });
}
