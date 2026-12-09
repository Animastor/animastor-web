// ═══════════════════════════════════════════════════════════════
//  bookStructure — the session's copy of GET /book/:id (book structure)
// ═══════════════════════════════════════════════════════════════
//  reports/2026-12-02/book-structure-refresh.md: after TXT import →
//  bootstrap the Navigator showed «Книга не загружена» although the server
//  already had 2 chapters / 5 scenes. GET /book/:id carried only a weak ETag
//  and no Cache-Control, so the browser kept answering it with the
//  pre-bootstrap copy (0 chapters) — no request reached nginx.
//
//  This module is the ONE place that knows when the book structure may be
//  stale and refetches it:
//   - every write to the server (any non-GET JSON request) marks it stale;
//   - a successful POST /book/:id/{bootstrap,bootstrap-next-window,
//     resume-bootstrap} refetches it at once and announces the change;
//   - a /book/:id/status answer reporting more chapters than the copy has
//     marks it stale;
//   - a book-bundle invalidation (AI patch, editor save) marks it stale;
//   - a copy without chapters is never reused (a RAW_IMPORTED book is
//     expected to grow), and no copy is reused after MAX_AGE_MS.
//  Otherwise a screen that re-enters (the mobile Navigator remounts on every
//  tab switch) gets the held copy without a request.
//
//  The fetch itself always goes over the network (GET /book/:id is no-store
//  in api/client and on the backend). Screens that must read the canonical
//  JSON right after their own write (Editor) keep calling getJson directly.
// ═══════════════════════════════════════════════════════════════

import { getJson, observeRequests } from '../api/client';
import type { RequestObservation } from '../api/client';
import type { BookData, BookStatus } from '../api/models';
import { BOOK_RESOURCE_PREFIX, onResourceInvalidated } from './resourceInvalidations';

/** A held copy is never reused after this age, whatever else happened. */
export const BOOK_STRUCTURE_MAX_AGE_MS = 30_000;

interface Entry {
  bookId: string;
  data: BookData;
  fetchedAt: number;
  fingerprint: string;
  stale: boolean;
}

let entry: Entry | null = null;
// Bumped by every stale mark: a fetch that was already in flight when a write
// happened must not present its (possibly pre-write) answer as fresh.
let staleEpoch = 0;
const inflight = new Map<string, Promise<BookData>>();
const changeListeners = new Set<(bookId: string) => void>();

/** Structural fingerprint: chapter/scene ids, titles and unit counts.
 *  Pure — exported for tests. */
export function structureFingerprint(data: BookData | null | undefined): string {
  const chapters = data?.chapters ?? [];
  return JSON.stringify(chapters.map((ch) => [
    ch.chapter_id ?? null,
    ch.title ?? null,
    ch.display_label ?? null,
    (ch.scenes ?? []).map((sc) => [sc.scene_id ?? null, sc.scene_title ?? null, sc.units?.length ?? 0]),
  ]));
}

/** Number of chapters in a structure copy. Pure. */
export function chapterCount(data: BookData | null | undefined): number {
  return data?.chapters?.length ?? 0;
}

/** May the held copy be served for `bookId` at `now` without a request?
 *  Pure — exported for tests. */
export function isReusable(
  e: Pick<Entry, 'bookId' | 'data' | 'fetchedAt' | 'stale'> | null,
  bookId: string,
  now: number,
  maxAgeMs: number = BOOK_STRUCTURE_MAX_AGE_MS,
): boolean {
  if (!e || e.bookId !== bookId || e.stale) return false;
  if (chapterCount(e.data) === 0) return false;
  return now - e.fetchedAt < maxAgeMs;
}

/** Path → book id for the exact structure path `/book/:id` (query ignored),
 *  null otherwise. Pure — exported for tests. */
export function structurePathBookId(path: string): string | null {
  const m = /^\/book\/([^/?]+)\/?(?:\?|$)/.exec(path);
  return m ? decodeURIComponent(m[1]) : null;
}

const BOOTSTRAP_RE = /^\/book\/([^/?]+)\/(?:bootstrap|bootstrap-next-window|resume-bootstrap)(?:[/?]|$)/;
// Writes that never touch the book structure: the "opened" bookkeeping that
// runs alongside import/open, and auth. Every other write marks the copy stale.
const NON_STRUCTURAL_WRITE_RE = /^\/(?:auth\/|book\/[^/?]+\/opened(?:[/?]|$))/;
const STATUS_RE = /^\/book\/([^/?]+)\/status(?:[?]|$)/;

/** Book id of a successful bootstrap-family POST, null otherwise. Pure. */
export function bootstrapBookId(o: Pick<RequestObservation, 'method' | 'path' | 'ok'>): string | null {
  if (o.method !== 'POST' || !o.ok) return null;
  const m = BOOTSTRAP_RE.exec(o.path);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Subscribe to "the structure of book X changed" (fresh copy differs from
 *  the previous one). Returns the unsubscribe function. */
export function onBookStructureChanged(fn: (bookId: string) => void): () => void {
  changeListeners.add(fn);
  return () => { changeListeners.delete(fn); };
}

function announce(bookId: string): void {
  changeListeners.forEach((fn) => {
    try { fn(bookId); } catch (e) { console.error('[bookStructure] listener failed', e); }
  });
}

/** Always fetch GET /book/:id from the server, hold the result, and announce
 *  a change when the structure differs from the previous copy of that book.
 *  Concurrent calls for the same book share one request. */
export function refreshBookStructure(bookId: string): Promise<BookData> {
  const pending = inflight.get(bookId);
  if (pending) return pending;
  const startEpoch = staleEpoch;
  const p = (async () => {
    try {
      const data = await getJson<BookData>(`/book/${encodeURIComponent(bookId)}`);
      const fingerprint = structureFingerprint(data);
      const prev = entry && entry.bookId === bookId ? entry : null;
      entry = { bookId, data, fetchedAt: Date.now(), fingerprint, stale: staleEpoch !== startEpoch };
      if (prev && prev.fingerprint !== fingerprint) announce(bookId);
      return data;
    } finally {
      inflight.delete(bookId);
    }
  })();
  inflight.set(bookId, p);
  return p;
}

/** The structure of `bookId`: the held copy when it cannot be stale,
 *  otherwise a fresh fetch (see the header for the rules). */
export function getBookStructure(bookId: string): Promise<BookData> {
  if (isReusable(entry, bookId, Date.now())) return Promise.resolve(entry!.data);
  return refreshBookStructure(bookId);
}

/** Mark the held copy stale (all books when `bookId` is omitted). */
export function markBookStructureStale(bookId?: string): void {
  staleEpoch++;
  if (entry && (!bookId || entry.bookId === bookId)) entry.stale = true;
}

/** Test hook: drop everything. */
export function resetBookStructureForTests(): void {
  entry = null;
  inflight.clear();
  changeListeners.clear();
}

/** Read-only view of the held copy (tests / diagnostics). */
export function peekBookStructure(): { bookId: string; data: BookData; stale: boolean } | null {
  return entry ? { bookId: entry.bookId, data: entry.data, stale: entry.stale } : null;
}

// ── Freshness triggers (wired once from the composition root, main.tsx) ──

/** Handle one finished JSON request. Exported for tests. */
export function handleRequestObservation(o: RequestObservation): void {
  if (o.method !== 'GET') {
    if (NON_STRUCTURAL_WRITE_RE.test(o.path)) return;
    // Any write may change the book on the server (generation commands,
    // editor saves, AI patches, layer config …): never reuse the held copy.
    markBookStructureStale();
    const bid = bootstrapBookId(o);
    if (bid) {
      // A bootstrap window finished: the server has new chapters NOW —
      // refetch and let open screens (Navigator) rebuild.
      void refreshBookStructure(bid).catch((e) => {
        console.warn('bookStructure: refresh after bootstrap failed:', (e as Error).message);
      });
    }
    return;
  }
  if (o.ok && entry) {
    const m = STATUS_RE.exec(o.path);
    if (m && decodeURIComponent(m[1]) === entry.bookId) {
      const parsed = (o.body as BookStatus | undefined)?.parsedChapters;
      if (typeof parsed === 'number' && parsed > chapterCount(entry.data)) markBookStructureStale(entry.bookId);
    }
  }
}

let wired: (() => void) | null = null;

/** Subscribe the store to the request pipeline and the invalidation bus.
 *  Idempotent; returns the unwire function (tests). Called once from main.tsx. */
export function wireBookStructureFreshness(): () => void {
  if (wired) return wired;
  const offRequests = observeRequests(handleRequestObservation);
  const offInvalidations = onResourceInvalidated((e) => {
    if (e.resource.startsWith(BOOK_RESOURCE_PREFIX)) {
      markBookStructureStale(e.resource.slice(BOOK_RESOURCE_PREFIX.length));
    }
  });
  wired = () => { offRequests(); offInvalidations(); wired = null; };
  return wired;
}
