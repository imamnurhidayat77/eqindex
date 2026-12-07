// Show files (migration 147): title and type checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('./src/lib/showDocuments.js');

test('cleanTitle: uses the title, else the file name without extension', () => {
  assert.equal(D.cleanTitle('  Prize   list ', 'x.pdf'), 'Prize list');
  assert.equal(D.cleanTitle('', 'Takapoto_prize-list.pdf'), 'Takapoto prize list');
  assert.throws(() => D.cleanTitle('', ''), /title/);
  assert.throws(() => D.cleanTitle('x'.repeat(121)), /too long/);
});

test('checkFile: real PDF passes, text renamed .pdf and big files are refused', async () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  assert.equal(await D.checkFile({ buffer: pdf }), 'application/pdf');
  await assert.rejects(D.checkFile({ buffer: Buffer.from('not a pdf') }), /Upload a PDF/);
  await assert.rejects(D.checkFile({ buffer: Buffer.alloc(D.MAX_BYTES + 1) }), /too big/);
  await assert.rejects(D.checkFile({}), /Choose a file/);
});

test('safeName: strips header-breaking characters', () => {
  assert.equal(D.safeName('a"b\r\nc.pdf'), 'a_b_c.pdf');
});
