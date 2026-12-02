// Unit/guard: admin + coach state-machine fixes stay in place.
// Source assertions (repo precedent: qa-critical.test.mjs in web-bossmedia).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (p) => readFileSync(join(root, p), 'utf8');

describe('corrections inbox: no stale rows, no dead ends', () => {
  const s = src('app/admin/corrections/page.jsx');
  test('late responses cannot overwrite the current filter', () => {
    assert.match(s, /seq\.current === my/);
  });
  test('one decision at a time per row', () => {
    assert.match(s, /if \(busyId\) return/);
    assert.match(s, /disabled=\{busyId === r\.id\}/);
  });
  test('actions follow the row status, not the filter tab', () => {
    assert.match(s, /r\.status === 'open' \|\| r\.status === 'in_review'/);
    assert.match(s, /r\.status === 'open' && <button[\s\S]*?>Take up<\/button>/);
  });
  test('notes survive a 409 but clear on success', () => {
    assert.match(s, /delete c\[id\]/);
  });
});

describe('scoring versions: one mutation at a time', () => {
  const s = src('app/admin/scoring/page.jsx');
  test('every mutating path refuses while busy', () => {
    const hits = s.match(/busy\) return/g) || [];
    assert.ok(hits.length >= 6, `want ≥6 busy guards ("Start blank" removed 2026-12-02), got ${hits.length}`);
  });
  test('save still refuses non-drafts (guard kept, not replaced)', () => {
    assert.match(s, /sel\.status !== 'draft'/);
  });
});


describe('import assistant: a chat is always active', () => {
  const s = src('app/admin/assistant/page.jsx');
  test('deleting chats never leaves activeId pointing at nothing', () => {
    // Bug seen live: deleting the last chat set activeId to null, so the
    // send button looked enabled but send() returned silently.
    assert.ok(!/setActiveId\([^)]*\|\|\s*null\)/.test(s), 'no setActiveId(... || null)');
    assert.match(s, /!chats\.some\(\(c\) => c\.id === activeId\)\) setActiveId\(chats\[0\]\.id\)/, 'self-heal effect present');
  });
});

describe('import assistant: acks and edits keep the Validate preview', () => {
  const s = src('app/admin/assistant/page.jsx');
  test('the preview reset effect does not depend on the ack checkboxes', () => {
    const effect = s.match(/useEffect\(\(\) => \{\n    if \(keepStalePreview\.current\)[\s\S]*?\}, \[([^\]]*)\]\);/);
    assert.ok(effect, 'reset effect found');
    assert.doesNotMatch(effect[1], /seriesAck|namesAck/);
  });
  test('row edits mark the preview stale', () => {
    assert.match(s, /setRecords\([\s\S]*?\{ edit: true \}\)/);
  });
});

describe('results go through review before they are public', () => {
  test('the assistant and CSV import send drafts, never commit', () => {
    for (const page of ['app/admin/assistant/page.jsx', 'app/admin/import/page.jsx']) {
      const s = src(page);
      assert.match(s, /\/admin\/result-drafts/, `${page} sends to review`);
      assert.doesNotMatch(s, /dry: false|dry_run: false|Commit import/, `${page} has no direct commit`);
    }
  });
  test('publish waits for a fresh check and every confirmation', () => {
    const s = src('app/admin/results/review/[id]/page.jsx');
    // stale → locked is unit-tested in importReview.test.mjs (commitLockReason)
    assert.match(s, /commitLockReason\(\{[\s\S]*?preview,/);
    // Publish stays locked until checked, and asks for a confirmation first.
    assert.match(s, /disabled=\{!!busy \|\| !!lockReason\} onClick=\{async \(\) => \{\s*if \(await confirm\([\s\S]*?\)\) publish\(0\);/);
  });
});
