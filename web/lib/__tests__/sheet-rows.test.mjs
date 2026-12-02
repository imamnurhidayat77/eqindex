import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSheetFile, csvGrid, gridObjects, sheetGrid } from '../sheet-rows.js';

const ID = 'Horse ID (do not edit)';
const asFile = (buf) => new Blob([buf]);

test('readSheetFile: xlsx picks the sheet with the header, keeps text and entities', async () => {
  const rows = await readSheetFile(asFile(readFileSync(new URL('./fixtures/breeder-sheet.xlsx', import.meta.url))), ID);
  assert.equal(rows.length, 3);
  assert.equal(rows[0][ID], '11111111-1111-4111-8111-111111111111');
  assert.equal(rows[0].Breeder, 'Waikato & Sons <Ltd>');
  assert.equal(rows[1].Breeder, '');
  assert.equal(rows[2].Breeder, 'Équipe Française');
  assert.equal(rows[0].Rounds, '3');
});

test('readSheetFile: csv with BOM, quotes and CRLF', async () => {
  const csv = '﻿"Horse ID (do not edit)",Breeder\r\nabc,"Smith, ""J"""\r\n\r\ndef,Waikato Stud\r\n';
  const rows = await readSheetFile(asFile(new TextEncoder().encode(csv)), ID);
  assert.deepEqual(rows, [{ [ID]: 'abc', Breeder: 'Smith, "J"' }, { [ID]: 'def', Breeder: 'Waikato Stud' }]);
});

test('readSheetFile: missing header column is a readable error', async () => {
  await assert.rejects(readSheetFile(asFile(readFileSync(new URL('./fixtures/breeder-sheet.xlsx', import.meta.url))), 'Nope'), /No sheet/);
});

test('sheetGrid: cells placed by column letter, gaps stay empty', () => {
  const xml = '<row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="C1"><v>5</v></c></row>';
  assert.deepEqual(sheetGrid(xml), [['a', '', '5']]);
  assert.deepEqual(gridObjects(csvGrid('x,y\n1,2')), [{ x: '1', y: '2' }]);
});
