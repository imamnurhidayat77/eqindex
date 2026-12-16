// PIX6 push messages (migration 172). Pure: who gets which words. The
// database work and the once-only marks are in routes/pickSix.js.

// "Locks soon" goes out this long before a featured class's estimated start
// (start time + the ring's delay, NZ time).
const SOON_MINUTES = 15;
// A push that arrives after the moment has passed is noise: the push service
// drops it after this long.
const SOON_TTL_SECONDS = SOON_MINUTES * 60;
const RESULTS_TTL_SECONDS = 12 * 60 * 60;

const dayUrl = (eventId, date) => `/picks/${encodeURIComponent(eventId)}/${encodeURIComponent(date)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Who hears that a class locks soon: for the day's first featured class,
// every subscribed player (the game day is starting); for later classes only
// those who already play that day.
function soonRecipients({ firstOfDay, subscribers, dayPlayers }) {
  if (firstOfDay) return [...new Set(subscribers)];
  const playing = new Set(dayPlayers);
  return [...new Set(subscribers)].filter((u) => playing.has(u));
}

function soonMessage(game, hasTeam) {
  return {
    title: `PIX6 · ${game.name} locks in ${SOON_MINUTES} min`,
    body: hasTeam
      ? 'Your team is in. Last chance to change it before the first horse goes.'
      : 'Pick your five horses and your White Knight before the first horse goes.',
    url: dayUrl(game.event_id, game.game_date),
    tag: `pix6-soon-${game.id}`,
  };
}

function resultsMessage(game, points) {
  return {
    title: `PIX6 · ${game.name} results are in`,
    body: `You scored ${plural(points, 'point')}. See where you stand on the day's leaderboard.`,
    url: dayUrl(game.event_id, game.game_date),
    tag: `pix6-results-${game.id}`,
  };
}

module.exports = { SOON_MINUTES, SOON_TTL_SECONDS, RESULTS_TTL_SECONDS, soonRecipients, soonMessage, resultsMessage };
