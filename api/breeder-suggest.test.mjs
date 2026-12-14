// Unit: breeder suggestions (lib/breederSuggest.js). No DB, the AI is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { nameAffixes, learnAffixes, suggestFromName, buildAiPrompt, parseAiSuggestions, suggestWithAi } = require('./src/lib/breederSuggest.js');

const known = [
  ...['Keepsake NZPH', 'Ultimate NZPH', 'Casino NZPH', 'Amira NZPH', 'Zoom NZPH', 'Rio NZPH'].map((name) => ({ name, breeder: 'NZPH' })),
  { name: 'Lady NZPH', breeder: 'Jane Doe' },
  ...['Kiwi Ironman', 'Kiwi Doolittle', 'Kiwi Ace'].map((name) => ({ name, breeder: 'Fernhill Stud' })),
  // A sponsor prefix: every horse has a different breeder, so no suggestion.
  ...['Dynavyte A', 'Dynavyte B', 'Dynavyte C', 'Dynavyte D'].map((name, i) => ({ name, breeder: `Breeder ${i}` })),
];

test('nameAffixes takes first, first two and last word, skips one-word names', () => {
  assert.deepEqual(nameAffixes('Cassini').map((a) => a.key), []);
  assert.deepEqual(nameAffixes('Kiwi Ironman').map((a) => a.key), ['first:kiwi', 'last:ironman']);
  assert.deepEqual(nameAffixes('Double J  Flash (NZ)').map((a) => a.key), ['first:double', 'first2:double j', 'last:nz']);
});

test('a strong suffix suggests its breeder with high confidence', () => {
  const s = suggestFromName('Bellagio NZPH', learnAffixes(known));
  assert.equal(s.breeder, 'NZPH');
  assert.equal(s.confidence, 'high');
  assert.equal(s.share, 86); // 6 of 7
  assert.match(s.reason, /6 of 7 “NZPH” horses/);
});

test('a smaller pattern is medium, a mixed or unknown affix gives nothing', () => {
  const learned = learnAffixes(known);
  assert.equal(suggestFromName('Kiwi Star', learned).confidence, 'medium');
  assert.equal(suggestFromName('Dynavyte Z', learned), null);
  assert.equal(suggestFromName('Plain Name', learned), null);
});

test('variant spellings of one breeder count together (breederNorm)', () => {
  const learned = learnAffixes([{ name: 'A GNZ', breeder: 'Goldengrove Stud' }, { name: 'B GNZ', breeder: 'goldengrove  stud' }, { name: 'C GNZ', breeder: 'GOLDENGROVE STUD' }]);
  assert.equal(learned.get('last:gnz').matches, 3);
});

test('AI prompt keeps the most used breeders when the list is cut', () => {
  const { prompt, sent } = buildAiPrompt([{ ref: 'H1', name: 'Kiwi "Ace"' }], ['Big Stud', 'Rare Stud'], 1200 + 140);
  assert.match(prompt, /H1: "Kiwi 'Ace'"/);
  assert.ok(sent.length >= 1 && sent[0] === 'Big Stud');
});

test('parseAiSuggestions only keeps sent horses and listed breeders', () => {
  const text = 'ok [{"horse":"H1","breeder":"nzph","reason":"suffix"},{"horse":"H1","breeder":"NZPH"},'
    + '{"horse":"H2","breeder":"Made Up Stud"},{"horse":"H9","breeder":"NZPH"}]';
  assert.deepEqual(parseAiSuggestions(text, new Set(['H1', 'H2']), ['NZPH']), [{ ref: 'H1', breeder: 'NZPH', reason: 'suffix' }]);
  assert.throws(() => parseAiSuggestions('nothing', new Set(['H1']), ['NZPH']), /JSON array/);
});

test('suggestWithAi maps answers back to horse ids', async () => {
  const ask = async ({ prompt }) => {
    assert.match(prompt, /H2: "Starlight Gem"/);
    return { text: '[{"horse":"H2","breeder":"Starlight Farm","reason":"Starlight prefix"}]' };
  };
  const out = await suggestWithAi([{ id: 'a', name: 'Solo' }, { id: 'b', name: 'Starlight Gem' }], ['Starlight Farm'],
    { env: { ANTHROPIC_API_KEY: 'test' }, ask });
  assert.deepEqual(out, [{ id: 'b', breeder: 'Starlight Farm', source: 'ai', confidence: 'medium', reason: 'Starlight prefix' }]);
});
