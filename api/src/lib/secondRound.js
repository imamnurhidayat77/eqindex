// Where a class's second round belongs, read from its name / article.
// PDF and CSV sources (EvoEvents, organiser sheets) only say "Round 2", so
// the article decides: a two-phase round counts towards the total
// (round2_*), a jump-off only splits the clears (jumpoff_*).
// Equipe imports do not need this: Equipe names its rounds (see equipe.js).

function secondKindFromName(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (/\b274\s*\.|\btwo[ -]?phase\b|\b2[ -]?phase\b/i.test(t)) return 'two_phase';
  if (/\b238\s*[. ]\s*2\s*[. ]\s*[23]\b|\b261\s*\.|\bIJO\b|\bAM5\b|\bjump[ -]?off\b/i.test(t)) return 'jump_off';
  return null;
}

const has = (v) => v !== null && v !== undefined && v !== '';

// Put the second round of one import record in the right columns and set
// the format. Unknown articles: a round the source marked as a jump-off
// (or held in jumpoff_*) stays a jump-off, so the total is not changed by a
// guess. Mutates and returns rec.
function placeSecondRound(rec, kind = secondKindFromName(`${rec.class_name || ''} ${rec.class_raw || ''} ${rec.rules || ''}`)) {
  const hasR2 = has(rec.round2_faults) || has(rec.round2_time);
  const hasJo = has(rec.jumpoff_faults) || has(rec.jumpoff_time);
  const failedNote = typeof rec.notes === 'string' && /^(Round 2|Phase II|Jump-off): /.test(rec.notes);
  if (!hasR2 && !hasJo && !failedNote) {
    // No second round for this rider, but the class still has one: a
    // two-phase article wins over the reader's "Jump-off" default.
    if (kind === 'two_phase' && rec.format === 'Jump-off') rec.format = 'Two-phase';
    return rec;
  }
  const to = kind === 'two_phase' ? 'round2'
    : kind === 'jump_off' ? 'jumpoff'
      : (hasJo || rec.format === 'Jump-off') ? 'jumpoff' : 'round2';
  const from = to === 'round2' ? 'jumpoff' : 'round2';
  for (const f of ['faults', 'time']) {
    if (has(rec[`${from}_${f}`]) && !has(rec[`${to}_${f}`])) rec[`${to}_${f}`] = rec[`${from}_${f}`];
    delete rec[`${from}_${f}`];
  }
  if (kind === 'two_phase') rec.format = 'Two-phase';
  else if (kind === 'jump_off' || to === 'jumpoff') rec.format = 'Jump-off';
  else if (rec.format === 'Jump-off') delete rec.format;
  if (failedNote) {
    const label = to === 'jumpoff' ? 'Jump-off' : kind === 'two_phase' ? 'Phase II' : 'Round 2';
    rec.notes = rec.notes.replace(/^(Round 2|Phase II|Jump-off): /, `${label}: `);
  }
  return rec;
}

module.exports = { secondKindFromName, placeSecondRound };
