// Unit: sire helpers (lib/sires.js) and AI sire suggestions (lib/sireSuggest.js). No DB, AI is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sireKey, sireCanon, planSireImport } = require('./src/lib/sires.js');
const { buildAiPrompt, parseAiSuggestions, suggestSiresWithAi } = require('./src/lib/sireSuggest.js');

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';

const aliases = [{ alias: 'Pennsylvania', canonical_name: 'Eurocommerce Pennsylvania' }];
const spellings = [{ sire: 'Kannan', n: 9 }, { sire: 'KANNAN', n: 1 }, { sire: "Cornet's Air", n: 3 }];
const canon = sireCanon(aliases, spellings);

test('sireKey matches SQL sire_key(): letters and digits, lower case', () => {
  assert.equal(sireKey("Cornet’s  Air"), 'cornetsair');
  assert.equal(sireKey(' - '), null);
});

test('sireCanon: alias first, then the most used spelling, else the input cleaned', () => {
  assert.equal(canon('pennsylvania'), 'Eurocommerce Pennsylvania');
  assert.equal(canon('eurocommerce  pennsylvania'), 'Eurocommerce Pennsylvania');
  assert.equal(canon('kannan'), 'Kannan');
  assert.equal(canon('Cornets Air'), "Cornet's Air");
  assert.equal(canon('  New   Sire '), 'New Sire');
});

test('planSireImport fills blanks, skips same sire and blanks, flags new names and bad rows', () => {
  const horses = new Map([
    [ID1, { id: ID1, name: 'Alpha', sire: null }],
    [ID2, { id: ID2, name: 'Bravo', sire: 'Eurocommerce Pennsylvania' }],
    [ID3, { id: ID3, name: 'Charlie', sire: null }],
  ]);
  const known = new Set(spellings.map((s) => sireKey(s.sire)).concat(sireKey('Eurocommerce Pennsylvania')));
  const { out, problems } = planSireImport([
    { id: ID1, sire: 'KANNAN' },
    { id: ID2, sire: 'Pennsylvania' },          // alias of what it has: no change
    { id: ID3, sire: 'Brand New' },
    { id: ID3.toUpperCase(), sire: '' },        // blank never clears
    { id: 'nope', sire: 'Kannan' },
    { id: '44444444-4444-4444-8444-444444444444', sire: 'Kannan' },
  ], horses, canon, known);
  assert.deepEqual(out.map((c) => [c.horse, c.old_sire, c.new_sire, c.new_to_list]), [
    ['Alpha', '', 'Kannan', ''],
    ['Charlie', '', 'Brand New', 'yes'],
  ]);
  assert.equal(problems.length, 2);
});

test('AI prompt lists horse facts and the sire list; reply is kept only for sent horses and listed sires', () => {
  const { prompt, sent } = buildAiPrompt([{ ref: 'H1', name: 'Alpha "x"', year_of_birth: 2015, dam: 'Bella' }], ['Kannan', 'Cornet\'s Air'], 5000);
  assert.match(prompt, /H1: "Alpha 'x'" \(born 2015, dam "Bella"\)/);
  assert.deepEqual(sent, ['Kannan', "Cornet's Air"]);
  const out = parseAiSuggestions('ok [{"horse":"H1","sire":"kannan","reason":"FEI record"},{"horse":"H1","sire":"Kannan"},{"horse":"H9","sire":"Kannan"},{"horse":"H2","sire":"Invented"}]',
    new Set(['H1', 'H2']), sent);
  assert.deepEqual(out, [{ ref: 'H1', sire: 'Kannan', reason: 'FEI record' }]);
});

test('suggestSiresWithAi maps refs back to horse ids', async () => {
  const ask = async () => ({ text: '[{"horse":"H2","sire":"Kannan","reason":"known"}]' });
  const out = await suggestSiresWithAi([{ id: ID1, name: 'A' }, { id: ID2, name: 'B' }], ['Kannan'],
    { env: { AI_SCAN_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'x' }, ask });
  assert.deepEqual(out, [{ id: ID2, sire: 'Kannan', source: 'ai', confidence: 'medium', reason: 'known' }]);
});
