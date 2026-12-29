import * as Diff from 'diff';
import { createHash } from 'crypto';
import { normalizePath } from './pathNormalize';

export interface ParsedHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  removedContent: string[];  // lines from baseline that were removed
  addedContent: string[];    // lines in current content that were added
}

// Stable id derived from hunk position AND content. Accept/discard re-resolve the id against the
// current text at click time; binding the content means a hunk that changed after it was
// displayed (e.g. an agent wrote again) no longer matches, so unseen content is never accepted
// (audit L-1: upstream ids were position-only).
export function hunkId(hunk: ParsedHunk): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([hunk.removedContent, hunk.addedContent]))
    .digest('hex')
    .slice(0, 16);
  return `${hunk.newStart}:${hunk.newLines}:${hunk.oldStart}:${hunk.oldLines}:${digest}`;
}

export function computeHunks(baseline: string | null, current: string): ParsedHunk[] {
  const changes = Diff.diffLines(baseline ?? '', current);

  const hunks: ParsedHunk[] = [];
  let oldLine = 1;
  let newLine = 1;
  let i = 0;

  while (i < changes.length) {
    const change = changes[i];

    if (!change.added && !change.removed) {
      // Context lines — advance line counters using count field
      const lineCount = change.count ?? 0;
      oldLine += lineCount;
      newLine += lineCount;
      i++;
      continue;
    }

    // Start of a changed region — collect consecutive added/removed blocks
    const hunkOldStart = oldLine;
    const hunkNewStart = newLine;
    const removed: string[] = [];
    const added: string[] = [];

    while (i < changes.length && (changes[i].added || changes[i].removed)) {
      const c = changes[i];
      // Split into lines; the value ends with \n for most lines
      const lines = c.value.endsWith('\n')
        ? c.value.slice(0, -1).split('\n')
        : c.value.split('\n');

      if (c.removed) {
        removed.push(...lines);
        oldLine += lines.length;
      } else if (c.added) {
        added.push(...lines);
        newLine += lines.length;
      }
      i++;
    }

    if (removed.length > 0 || added.length > 0) {
      hunks.push({
        oldStart: hunkOldStart,
        oldLines: removed.length,
        newStart: hunkNewStart,
        newLines: added.length,
        removedContent: removed,
        addedContent: added,
      });
    }
  }

  return hunks;
}

// ── Memoized per-file lookup ─────────────────────────────────────────────────
//
// computeHunks is pure in (baseline, current), so caching by exact content can
// never return a wrong result — the cache key IS the input. The win is that a
// single accept/discard (or keystroke) currently re-diffs the same (baseline,
// current) pair 3-5 times across reviewPanel, decorationManager, CodeLens and
// the file watcher; with this cache only the first lookup pays for the diff.
//
// One entry per file (latest pair wins) keeps memory bounded by the number of
// pending files, plus a hard cap as a backstop. Invalidation is only needed for
// memory hygiene, never for correctness.

interface HunkCacheEntry {
  baseline: string | null;
  current: string;
  hunks: ParsedHunk[];
}

const hunkCache = new Map<string, HunkCacheEntry>();

/** Backstop bound on cached files; per-file entries self-overwrite on change. */
const MAX_CACHED_FILES = 512;

/**
 * Cached computeHunks for a file. Returns the previous result when both the
 * baseline and the current content are unchanged (string equality), otherwise
 * recomputes and replaces the file's entry.
 */
export function computeHunksCached(filePath: string, baseline: string | null, current: string): ParsedHunk[] {
  const key = normalizePath(filePath);
  const entry = hunkCache.get(key);
  if (entry && entry.baseline === baseline && entry.current === current) {
    return entry.hunks;
  }
  const hunks = computeHunks(baseline, current);
  if (!hunkCache.has(key) && hunkCache.size >= MAX_CACHED_FILES) {
    // Evict the oldest-inserted entry (Map preserves insertion order)
    const oldest = hunkCache.keys().next().value;
    if (oldest !== undefined) hunkCache.delete(oldest);
  }
  hunkCache.set(key, { baseline, current, hunks });
  return hunks;
}

/** Drop one file's entry (path changed / file left review), or the whole cache. */
export function invalidateHunkCache(filePath?: string): void {
  if (filePath === undefined) {
    hunkCache.clear();
  } else {
    hunkCache.delete(normalizePath(filePath));
  }
}

