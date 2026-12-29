import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeHunks, computeHunksCached, hunkId, invalidateHunkCache } from '../diffEngine';

describe('computeHunks', () => {
  it('returns empty for identical content', () => {
    assert.deepEqual(computeHunks('a\nb\n', 'a\nb\n'), []);
  });

  it('returns empty for both empty', () => {
    assert.deepEqual(computeHunks('', ''), []);
  });

  it('detects a single line addition', () => {
    const hunks = computeHunks('a\nb\n', 'a\nb\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.deepEqual(hunks[0].addedContent, ['c']);
    assert.deepEqual(hunks[0].removedContent, []);
  });

  it('detects a single line removal', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nb\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 0);
    assert.equal(hunks[0].oldLines, 1);
    assert.deepEqual(hunks[0].removedContent, ['c']);
  });

  it('detects a line replacement', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nX\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 1);
    assert.equal(hunks[0].oldLines, 1);
    assert.deepEqual(hunks[0].addedContent, ['X']);
    assert.deepEqual(hunks[0].removedContent, ['b']);
  });

  it('detects multiple separate hunks', () => {
    const baseline = 'a\nb\nc\nd\ne\n';
    const current  = 'A\nb\nc\nd\nE\n';
    const hunks = computeHunks(baseline, current);
    assert.equal(hunks.length, 2);
    assert.deepEqual(hunks[0].addedContent, ['A']);
    assert.deepEqual(hunks[1].addedContent, ['E']);
  });

  it('treats entire new content as one hunk when baseline is empty', () => {
    const hunks = computeHunks('', 'hello\nworld\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.equal(hunks[0].newLines, 2);
    assert.equal(hunks[0].newStart, 1);
  });

  it('treats entire deletion as one hunk when current is empty', () => {
    const hunks = computeHunks('hello\nworld\n', '');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 0);
    assert.equal(hunks[0].oldLines, 2);
  });

  // ── null baseline tests (file did not exist before) ──────────────────────
  it('null baseline with content treats as new file (same as empty baseline)', () => {
    const hunks = computeHunks(null, 'hello\nworld\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.equal(hunks[0].newLines, 2);
    assert.equal(hunks[0].newStart, 1);
  });

  it('null baseline with empty current returns no hunks', () => {
    const hunks = computeHunks(null, '');
    assert.equal(hunks.length, 0);
  });

  it('null baseline behaves identically to empty string baseline for diff', () => {
    const content = 'line1\nline2\nline3\n';
    const hunksNull = computeHunks(null, content);
    const hunksEmpty = computeHunks('', content);
    assert.deepEqual(hunksNull, hunksEmpty);
  });

  it('computes correct newStart line numbers', () => {
    const baseline = 'a\nb\nc\n';
    const current  = 'a\nb\nX\n';
    const hunks = computeHunks(baseline, current);
    assert.equal(hunks[0].newStart, 3);
    assert.equal(hunks[0].oldStart, 3);
  });

  it('adjacent changes are merged into one hunk', () => {
    const hunks = computeHunks('a\nb\n', 'X\nY\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 2);
    assert.equal(hunks[0].newLines, 2);
  });

  it('content without trailing newline', () => {
    const hunks = computeHunks('a\nb', 'a\nX');
    assert.equal(hunks.length, 1);
    assert.deepEqual(hunks[0].removedContent, ['b']);
    assert.deepEqual(hunks[0].addedContent, ['X']);
  });

  it('insertion at the beginning', () => {
    const hunks = computeHunks('b\nc\n', 'a\nb\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newStart, 1);
    assert.equal(hunks[0].oldStart, 1);
    assert.equal(hunks[0].newLines, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.deepEqual(hunks[0].addedContent, ['a']);
  });

  it('deletion at the beginning', () => {
    const hunks = computeHunks('a\nb\nc\n', 'b\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newStart, 1);
    assert.equal(hunks[0].newLines, 0);
    assert.deepEqual(hunks[0].removedContent, ['a']);
  });

  it('insertion at the end', () => {
    const hunks = computeHunks('a\nb\n', 'a\nb\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.deepEqual(hunks[0].addedContent, ['c']);
  });

  it('deletion at the end', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nb\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].newLines, 0);
    assert.equal(hunks[0].oldLines, 1);
    assert.deepEqual(hunks[0].removedContent, ['c']);
  });

  it('multiple non-adjacent hunks preserve correct line numbers', () => {
    // Change line 1 and line 5; lines 2-4 are context
    const baseline = '1\n2\n3\n4\n5\n';
    const current  = 'X\n2\n3\n4\nY\n';
    const hunks = computeHunks(baseline, current);
    assert.equal(hunks.length, 2);
    assert.equal(hunks[0].newStart, 1);
    assert.equal(hunks[0].oldStart, 1);
    assert.equal(hunks[1].newStart, 5);
    assert.equal(hunks[1].oldStart, 5);
  });

  it('pure insertion (no removed lines) in the middle', () => {
    const hunks = computeHunks('a\nc\n', 'a\nb\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 0);
    assert.equal(hunks[0].newLines, 1);
    assert.deepEqual(hunks[0].addedContent, ['b']);
  });

  it('pure deletion (no added lines) in the middle', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nc\n');
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 1);
    assert.equal(hunks[0].newLines, 0);
    assert.deepEqual(hunks[0].removedContent, ['b']);
  });

  it('large block replacement', () => {
    const baseline = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join('\n') + '\n';
    const current  = 'NEW\n';
    const hunks = computeHunks(baseline, current);
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].oldLines, 10);
    assert.equal(hunks[0].newLines, 1);
  });
});  // end computeHunks

describe('hunkId', () => {
  it('produces stable id from hunk fields', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nX\nc\n');
    const id = hunkId(hunks[0]);
    assert.equal(typeof id, 'string');
    assert.ok(id.length > 0);
    // Same hunk always produces the same id
    assert.equal(hunkId(hunks[0]), id);
  });

  it('different hunks have different ids', () => {
    const baseline = 'a\nb\nc\nd\ne\n';
    const current  = 'A\nb\nc\nd\nE\n';
    const hunks = computeHunks(baseline, current);
    assert.notEqual(hunkId(hunks[0]), hunkId(hunks[1]));
  });

  it('id format is newStart:newLines:oldStart:oldLines:contentDigest', () => {
    const hunks = computeHunks('a\nb\nc\n', 'a\nX\nc\n');
    const h = hunks[0];
    assert.match(hunkId(h), new RegExp(`^${h.newStart}:${h.newLines}:${h.oldStart}:${h.oldLines}:[0-9a-f]{16}$`));
  });

  it('id changes when the hunk content changes at the same position (audit L-1)', () => {
    const shown = computeHunks('a\nb\nc\n', 'a\nsafe()\nc\n')[0];
    const swapped = computeHunks('a\nb\nc\n', 'a\ndrain()\nc\n')[0];
    assert.equal(`${shown.newStart}:${shown.newLines}`, `${swapped.newStart}:${swapped.newLines}`);
    assert.notEqual(hunkId(shown), hunkId(swapped));
  });
});

describe('computeHunksCached', () => {
  it('returns the same hunks as computeHunks', () => {
    invalidateHunkCache();
    const baseline = 'a\nb\nc\n';
    const current = 'a\nX\nc\nd\n';
    assert.deepEqual(computeHunksCached('/w/f1.ts', baseline, current), computeHunks(baseline, current));
  });

  it('cache hit returns the identical array instance (no re-diff)', () => {
    invalidateHunkCache();
    const first = computeHunksCached('/w/f2.ts', 'a\n', 'a\nb\n');
    const second = computeHunksCached('/w/f2.ts', 'a\n', 'a\nb\n');
    assert.equal(first, second);
  });

  it('recomputes when the current content changes', () => {
    invalidateHunkCache();
    const first = computeHunksCached('/w/f3.ts', 'a\n', 'a\nb\n');
    const second = computeHunksCached('/w/f3.ts', 'a\n', 'a\nc\n');
    assert.notEqual(first, second);
    assert.deepEqual(second, computeHunks('a\n', 'a\nc\n'));
  });

  it('recomputes when the baseline changes', () => {
    invalidateHunkCache();
    const first = computeHunksCached('/w/f4.ts', 'a\n', 'a\nb\n');
    const second = computeHunksCached('/w/f4.ts', 'x\n', 'a\nb\n');
    assert.notEqual(first, second);
    assert.deepEqual(second, computeHunks('x\n', 'a\nb\n'));
  });

  it('distinguishes a null baseline from an empty-string baseline', () => {
    invalidateHunkCache();
    const withNull = computeHunksCached('/w/f5.ts', null, 'a\n');
    const withEmpty = computeHunksCached('/w/f5.ts', '', 'a\n');
    // Both diff as '' vs 'a\n', but they are different review states; either way
    // the returned hunks must be correct for the requested baseline.
    assert.deepEqual(withNull, computeHunks(null, 'a\n'));
    assert.deepEqual(withEmpty, computeHunks('', 'a\n'));
  });

  it('keeps entries for different files separate', () => {
    invalidateHunkCache();
    const a = computeHunksCached('/w/fa.ts', 'a\n', 'a\nb\n');
    const b = computeHunksCached('/w/fb.ts', 'a\n', 'a\nb\n');
    assert.notEqual(a, b);
    assert.equal(computeHunksCached('/w/fa.ts', 'a\n', 'a\nb\n'), a);
    assert.equal(computeHunksCached('/w/fb.ts', 'a\n', 'a\nb\n'), b);
  });

  it('invalidateHunkCache(file) forces a recompute for that file only', () => {
    invalidateHunkCache();
    const a1 = computeHunksCached('/w/f6.ts', 'a\n', 'a\nb\n');
    const b1 = computeHunksCached('/w/f7.ts', 'a\n', 'a\nb\n');
    invalidateHunkCache('/w/f6.ts');
    assert.notEqual(computeHunksCached('/w/f6.ts', 'a\n', 'a\nb\n'), a1);
    assert.equal(computeHunksCached('/w/f7.ts', 'a\n', 'a\nb\n'), b1);
  });

  it('invalidateHunkCache() clears every entry', () => {
    invalidateHunkCache();
    const a1 = computeHunksCached('/w/f8.ts', 'a\n', 'a\nb\n');
    invalidateHunkCache();
    assert.notEqual(computeHunksCached('/w/f8.ts', 'a\n', 'a\nb\n'), a1);
  });

  it('evicts the oldest entry beyond the 512-file cap', () => {
    invalidateHunkCache();
    const first = computeHunksCached('/w/cap0.ts', 'a\n', 'a\nb\n');
    for (let i = 1; i <= 512; i++) {
      computeHunksCached(`/w/cap${i}.ts`, 'a\n', 'a\nb\n');
    }
    // cap0 was the oldest and is evicted; the newest entry still hits
    assert.notEqual(computeHunksCached('/w/cap0.ts', 'a\n', 'a\nb\n'), first);
    const newest = computeHunksCached('/w/cap512.ts', 'a\n', 'a\nb\n');
    assert.equal(computeHunksCached('/w/cap512.ts', 'a\n', 'a\nb\n'), newest);
    invalidateHunkCache();
  });
});
