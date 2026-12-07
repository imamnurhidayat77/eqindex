import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, readClassCsv, readDay, readSeries, classTemplate, CLASS_COLUMNS } from '../class-import.mjs';

const show = { date_start: '2027-01-22', date_end: '2027-01-24' };

test('parseCsv handles quotes, doubled quotes, CRLF, BOM and semicolons', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('readDay accepts ISO, NZ dates and day numbers inside the show', () => {
  assert.equal(readDay('2027-01-23', show).day, '2027-01-23');
  assert.equal(readDay('23/01/2027', show).day, '2027-01-23');
  assert.equal(readDay('Day 3', show).day, '2027-01-24');
  assert.match(readDay('2027-02-01', show).error, /outside/);
  assert.match(readDay('31/02/2027', show).error, /Day must be/);
});

test('the template reads back with no errors', () => {
  const { rows, error } = readClassCsv(classTemplate(show), show);
  assert.equal(error, '');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.flatMap((r) => r.errors), []);
  const gp = rows.find((r) => r.name === '1.30m Grand Prix').body;
  assert.equal(gp.class_date, '2027-01-23');
  assert.equal(gp.format, 'jump_off');
  assert.equal(gp.entry_fee_cents, 12000);
  assert.equal(gp.max_entries, 30);
  assert.equal(gp.entries_open, true);
  assert.equal(rows.find((r) => r.name === 'Invitation class').body.entries_open, false);
});

test('bad rows say what is wrong, columns can be in any order', () => {
  const csv = 'Class name,Start time,Day,Format,Entry fee NZD\nA,9:5,Day 1,Speedy,abc\nB,07:45,22/01/2027,,';
  const { rows } = readClassCsv(csv, show);
  assert.equal(rows[0].line, 2);
  assert.equal(rows[0].errors.length, 3);
  assert.deepEqual(rows[1].errors, []);
  assert.equal(rows[1].body.starts_at, '07:45');
  assert.equal(rows[1].body.format, 'none');
  assert.equal(rows[1].body.interval_seconds, 120);
});

test('missing required columns are reported up front', () => {
  assert.match(readClassCsv('Ring,Class name\nX,Y', show).error, /Missing columns: Day, Start time/);
  assert.match(readClassCsv('', show).error, /no classes/);
  assert.equal(CLASS_COLUMNS.length, 13);
});

test('series cell: blank guesses, No opts out, names and keys match the list', () => {
  const list = [{ key: 'grand-prix-series', name: 'Grand Prix Series' }];
  assert.deepEqual(readSeries('', list), { key: '' });
  assert.deepEqual(readSeries('No', list), { key: 'none' });
  assert.deepEqual(readSeries('grand prix series', list), { key: 'grand-prix-series' });
  assert.deepEqual(readSeries('grand-prix-series', list), { key: 'grand-prix-series' });
  assert.match(readSeries('Mystery Cup', list).error, /Unknown series/);
  const { rows } = readClassCsv(classTemplate(show, list), show, list);
  assert.equal(rows.find((r) => r.name === '1.30m Grand Prix').body.series_key, 'grand-prix-series');
  assert.equal(rows.find((r) => r.name === 'Invitation class').body.series_key, 'none');
  assert.deepEqual(rows.flatMap((r) => r.errors), []);
});

test('sponsor cell: must name a sponsor from the show list, blank = none', () => {
  const sponsors = [{ id: 's1', name: 'Farmlands' }];
  const head = CLASS_COLUMNS.map(([, l]) => l).join(',');
  const row = (sp) => `2027-01-22,Main arena,1,1.10m,110,One round,09:00,90,45,,Yes,No,${sp}`;
  const { rows } = readClassCsv(`${head}\n${row('farmlands')}\n${row('')}\n${row('Nope Ltd')}`, { date_start: '2027-01-22', date_end: '2027-01-23' }, [], sponsors);
  assert.equal(rows[0].body.sponsor_id, 's1');
  assert.equal(rows[1].body.sponsor_id, null);
  assert.match(rows[2].errors.join(' '), /Unknown sponsor/);
});
