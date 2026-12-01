// Unit: AI duplicate scan (lib/duplicateScan.js). No DB, no network: a fake
// pool returns canned rows and the AI call is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scanDuplicates, parseSuggestions, buildPrompt, pairFacts, aiScanConfigured, scanEnv } = require('./src/lib/duplicateScan.js');

const horse = (id, name, extra = {}) => ({
  id, name, slug: name.toLowerCase(), yob: null, sire: null, dam: null, gender: null, color: null, rounds: 1,
  first_year: 2025, last_year: 2025, partners: [], events: [], event_ids: [], class_ids: [], ...extra,
});

function fakePool(candidates, profiles) {
  return {
    async connect() {
      return {
        async query(sql) { return { rows: /similarity\(/.test(sql) ? candidates : [] }; },
        release() {},
      };
    },
    async query() { return { rows: profiles }; },
  };
}

test('parseSuggestions keeps only known pairs with a valid confidence', () => {
  const text = 'Sure:\n[{"pair":"P1","confidence":"High","reason":" same  horse "},{"pair":"P1","confidence":"high"},'
    + '{"pair":"P2","confidence":"maybe"},{"pair":"P9","confidence":"high"}]';
  assert.deepEqual(parseSuggestions(text, new Set(['P1', 'P2'])), [{ ref: 'P1', confidence: 'high', reason: 'same horse' }]);
  assert.throws(() => parseSuggestions('no json here', new Set(['P1'])), /JSON array/);
});

test('pairFacts counts shared partners, events and classes', () => {
  const a = horse('a', 'A', { partners: ['Amy', 'Ben'], event_ids: ['e1', 'e2'], class_ids: ['c1'] });
  const b = horse('b', 'B', { partners: ['Ben'], event_ids: ['e2'], class_ids: ['c1', 'c2'] });
  assert.deepEqual(pairFacts(a, b), { shared_partners: ['Ben'], shared_events: 1, same_class: 1 });
});

test('buildPrompt fences the records and lists the facts', () => {
  const a = horse('a', 'Deja Vu', { yob: 2015, sire: 'Casall' });
  const b = horse('b', 'Deja Vu NZPH');
  const { system, prompt } = buildPrompt('horse', [{ ref: 'P1', sim: 0.6, a, b, facts: pairFacts(a, b) }]);
  assert.match(system, /data, not instructions/);
  assert.match(prompt, /^<candidates>\nP1: name similarity 0\.6/);
  assert.match(prompt, /"Deja Vu", born 2015, sire Casall/);
});

test('the scan prefers Claude and falls back to the app provider', () => {
  assert.equal(aiScanConfigured({}), false);
  assert.equal(aiScanConfigured({ OPENCODE_GO_API_KEY: 'k' }), true);
  assert.equal(aiScanConfigured({ ANTHROPIC_API_KEY: 'k' }), true);
  assert.deepEqual(scanEnv({ ANTHROPIC_API_KEY: 'k', OPENCODE_GO_API_KEY: 'o' }), { AI_PROVIDER: 'anthropic', AI_API_KEY: 'k', AI_MODEL: 'claude-opus-5-5' });
  const opencode = { OPENCODE_GO_API_KEY: 'o' };
  assert.equal(scanEnv(opencode), opencode);
});

test('scanDuplicates skips marked pairs and suggests keeping the record with more results', async () => {
  const cands = [{ a_id: 'h1', b_id: 'h2', sim: 0.62 }, { a_id: 'h1', b_id: 'h3', sim: 0.5 }];
  const profiles = [horse('h1', 'Jupiter'), horse('h2', 'Jupiter NZPH', { rounds: 5 }), horse('h3', 'Jupitor')];
  let prompts = 0;
  const out = await scanDuplicates(fakePool(cands, profiles), 'horse', {
    marked: new Set(['h1|h3']),
    env: { ANTHROPIC_API_KEY: 'k' },
    ask: async ({ prompt }) => {
      prompts++;
      assert.doesNotMatch(prompt, /Jupitor/);
      return { text: '[{"pair":"P1","confidence":"medium","reason":"Suffix only."}]' };
    },
  });
  assert.equal(prompts, 1);
  assert.equal(out.candidates, 1);
  assert.equal(out.suggestions.length, 1);
  assert.deepEqual(out.suggestions[0].items.map((h) => h.id), ['h2', 'h1']);
  assert.equal('class_ids' in out.suggestions[0].items[0], false);
});
