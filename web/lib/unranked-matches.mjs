// Name search on the ranking pages covers ranked rows only. Horses/riders with
// results but no ranked rounds still need to be findable, so the page also asks
// the API name search and lists the hits that are not on the board.
export const BOARD_LIMIT = 20000;
export const MIN_SEARCH_CHARS = 2;

export function unrankedMatches(hits, boardRows, idKey) {
  const onBoard = new Set((boardRows || []).map((row) => row[idKey]));
  return (hits || []).filter((hit) => !onBoard.has(hit.id));
}
