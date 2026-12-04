import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_SEASONS, pickSeason, loadSeasonProfile, seasonStats, profileSeriesKeys,
  seriesPositions, markCounted, tableFor, multiplierFor, pointsWhy, roundsCounted,
} from '../profile-season.mjs';

const SEASONS = [{ key: '2026-2027', is_current: true }, { key: '2025-2026' }];

test('pickSeason keeps a season with rounds, else the newest one', () => {
  assert.equal(pickSeason(SEASONS, '2025-2026'), '2025-2026');
  assert.equal(pickSeason(SEASONS, '2027-2028'), '2026-2027');
  assert.equal(pickSeason(SEASONS, ALL_SEASONS), ALL_SEASONS);
  assert.equal(pickSeason([], '2026-2027'), ALL_SEASONS);
});

test('loadSeasonProfile asks once when the current season has rounds', async () => {
  const asked = [];
  const fetch = async (s) => { asked.push(s); return { season: s, seasons: SEASONS, history: [] }; };
  const p = await loadSeasonProfile(fetch, undefined, '2026-2027');
  assert.equal(p.season, '2026-2027');
  assert.deepEqual(asked, ['2026-2027']);
});

test('loadSeasonProfile falls back to the newest season the profile rode in', async () => {
  const asked = [];
  const fetch = async (s) => { asked.push(s); return { season: s, seasons: [{ key: '2025-2026' }] }; };
  const p = await loadSeasonProfile(fetch, 'bad', '2026-2027');
  assert.equal(p.season, '2025-2026');
  assert.deepEqual(asked, ['2026-2027', '2025-2026']);
});

test('loadSeasonProfile shows everything for ?season=all and for an older API', async () => {
  const all = await loadSeasonProfile(async (s) => ({ season: s, seasons: SEASONS }), 'all', '2026-2027');
  assert.equal(all.season, ALL_SEASONS);
  const old = await loadSeasonProfile(async () => ({ history: [] }), undefined, '2026-2027');
  assert.equal(old.season, ALL_SEASONS);
  assert.equal(await loadSeasonProfile(async () => null, undefined, '2026-2027'), null);
});

test('seasonStats counts the season rounds', () => {
  const s = seasonStats([
    { clear_round: true, total_faults: '0', finish_place: 1, horse_id: 'a' },
    { clear_round: false, total_faults: '8', finish_place: 4, horse_id: 'b' },
    { clear_round: false, total_faults: '4', finish_place: null, horse_id: 'a' },
    { clear_round: true, total_faults: 0, finish_place: 2, horse_id: 'a' },
  ]);
  assert.deepEqual(s, { starts: 4, clear_pct: 50, avg_faults: 3, wins: 1, horses_ridden: 2, best_place: 1 });
  assert.equal(seasonStats([]).starts, 0);
});

const standings = [
  { rider: 'Ann', rider_id: 'r1', horse: 'Torben', horse_id: 'h1', total: 6, dropped: 0 },
  { rider: 'Ben', rider_id: 'r2', horse: 'Torben', horse_id: 'h1', total: 8, dropped: 1 },
  { rider: 'Ann', rider_id: 'r1', horse: 'Carla', horse_id: 'h2', total: 20, dropped: 0 },
  { rider: 'Cat', rider_id: 'r3', horse: 'Dot', horse_id: 'h3', total: 30, dropped: 0 },
];

test('rider page: own place in rider series, horse places in young horse series', () => {
  const hist = [{ series_key: 'five-yo-series', horse_id: 'h1' }, { series_key: 'five-yo-series', horse_id: 'h2' }];
  const own = seriesPositions({ seriesKey: 'junior-rider-series', standings, profile: 'rider', id: 'r1', history: hist });
  assert.deepEqual(own.map((p) => [p.name, p.rank, p.of, p.total, p.own]), [['Ann', 2, 3, 26, true]]);
  const yh = seriesPositions({ seriesKey: 'five-yo-series', standings, profile: 'rider', id: 'r1', history: hist });
  assert.deepEqual(yh.map((p) => [p.name, p.rank, p.total, p.own]), [['Carla', 2, 20, false], ['Torben', 3, 14, false]]);
  assert.deepEqual(yh[1].drops, [{ id: 'r2', name: 'Ben', dropped: 1 }, { id: 'r1', name: 'Ann', dropped: 0 }]);
});

test('horse page: own place in young horse series, rider places elsewhere', () => {
  const hist = [{ series_key: 'junior-rider-series', rider_id: 'r1' }, { series_key: 'junior-rider-series', rider_id: 'r2' }];
  const own = seriesPositions({ seriesKey: 'five-yo-series', standings, profile: 'horse', id: 'h1', history: hist });
  assert.deepEqual(own.map((p) => [p.name, p.rank, p.total]), [['Torben', 3, 14]]);
  const riders = seriesPositions({ seriesKey: 'junior-rider-series', standings, profile: 'horse', id: 'h1', history: hist });
  assert.deepEqual(riders.map((p) => [p.name, p.rank]), [['Ann', 2], ['Ben', 3]]);
  assert.deepEqual(profileSeriesKeys([...hist, { series_key: null }, { series_key: 'a' }]), ['a', 'junior-rider-series']);
});

test('markCounted drops the lowest scores per combination', () => {
  const rows = [
    { horse_id: 'h1', pts: 10, class_date: '2026-10-01' },
    { horse_id: 'h1', pts: 4, class_date: '2026-10-02' },
    { horse_id: 'h1', pts: 0, class_date: '2026-10-03' },
    { horse_id: 'h2', pts: 6, class_date: '2026-09-01' },
  ];
  const out = markCounted(rows, (r) => r.horse_id, (b) => (b === 'h1' ? 1 : 0));
  assert.deepEqual(out.map((r) => [r.pts, r.counted]), [[6, true], [10, true], [4, true], [0, false]]);
  const two = markCounted(rows, (r) => r.horse_id, (b) => (b === 'h1' ? 2 : 0));
  assert.deepEqual(two.filter((r) => r.horse_id === 'h1').map((r) => r.counted), [true, false, false]);
});

const ESNZ = {
  scales: { premier: [20, 17, 14, 11, 8, 4], grand_prix: [10, 8, 6, 4, 2, 1] },
  defaultScale: 'grand_prix', zeroFaultThreshold: 12,
  youngHorse: { firstClear: 4, doubleClearTotal: 6, seriesKeys: ['five-yo-series'] },
  series: {
    'junior-rider-series': { scale: 'show_rating', bestOf: 12 },
    'amateur-rider-series': { scale: 'grand_prix', scaleOverride: [{ scale: 'premier', eventKinds: ['hoy'] }] },
    'five-yo-series': { scale: 'none', bestOf: 7, clearRound: true, majorScale: 'grand_prix' },
    'world-cup-series': { scale: 'none', table: [20, 17, 15], zeroFaultThreshold: null,
      multipliers: [{ mult: 1.5, eventKinds: [], eventNameContains: ['final'] }] },
    'premier-league-series': { scale: 'premier', sliding: [[15, 10], [4, 4], [8, 6]] },
  },
};

test('tableFor follows the show tier, overrides and own tables', () => {
  assert.equal(tableFor({ tier: 'Premier' }, 'junior-rider-series', ESNZ), 'premier');
  assert.equal(tableFor({ tier: 'Grand Prix' }, 'junior-rider-series', ESNZ), 'grand_prix');
  assert.equal(tableFor({ tier: 'Premier', event_kind: 'regular' }, 'amateur-rider-series', ESNZ), 'grand_prix');
  assert.equal(tableFor({ event_kind: 'hoy' }, 'amateur-rider-series', ESNZ), 'premier');
  assert.equal(tableFor({ event_kind: 'regular' }, 'five-yo-series', ESNZ), null);
  assert.equal(tableFor({ event_kind: 'hoy' }, 'five-yo-series', ESNZ), 'grand_prix');
  assert.equal(tableFor({}, 'world-cup-series', ESNZ), 'series');
  assert.equal(multiplierFor({ event: 'Takapoto WC Final' }, 'world-cup-series', ESNZ), 1.5);
  assert.equal(multiplierFor({ event: 'Taupo WC' }, 'world-cup-series', ESNZ), 1);
});

test('pointsWhy names the rule behind each round', () => {
  assert.equal(pointsWhy({ pts: 17, place: 2, tier: 'Premier' }, 'junior-rider-series', ESNZ), '2nd on the Premier show table = 17');
  assert.equal(pointsWhy({ pts: 6, place: 3, tier: 'Grand Prix' }, 'junior-rider-series', ESNZ), '3rd on the Grand Prix show table = 6');
  assert.equal(pointsWhy({ pts: 6, place: 1, clear_round: true, jumpoff_faults: '0' }, 'five-yo-series', ESNZ), 'Double clear 6');
  assert.equal(pointsWhy({ pts: 4, place: 9, clear_round: true }, 'five-yo-series', ESNZ), 'Clear round 4');
  assert.equal(pointsWhy({ pts: 30, place: 1, event: 'WC Final' }, 'world-cup-series', ESNZ), '1st on the Series table = 20, × 1.5');
  assert.equal(pointsWhy({ pts: 0, place: 3, total_faults: '12' }, 'junior-rider-series', ESNZ), '12 or more faults score nothing');
  assert.equal(pointsWhy({ pts: 0, place: 3, total_faults: '16' }, 'world-cup-series', ESNZ), 'Outside the points');
  assert.equal(pointsWhy({ pts: 0, place: 2, total_faults: '4', clear_round: false, event_kind: 'regular' }, 'five-yo-series', ESNZ), 'Not clear: only clear rounds score');
  assert.equal(pointsWhy({ pts: 0, status: 'eliminated' }, 'junior-rider-series', ESNZ), 'Eliminated');
  assert.equal(pointsWhy({ pts: 0, note: 'not nominated' }, 'junior-rider-series', ESNZ), 'Not the nominated horse');
});

test('roundsCounted reads bestOf or the sliding table', () => {
  assert.equal(roundsCounted('junior-rider-series', ESNZ, 3), 12);
  assert.equal(roundsCounted('premier-league-series', ESNZ, 9), 6);
  assert.equal(roundsCounted('premier-league-series', ESNZ, 2), 2);
  assert.equal(roundsCounted('amateur-rider-series', ESNZ, 5), null);
});
