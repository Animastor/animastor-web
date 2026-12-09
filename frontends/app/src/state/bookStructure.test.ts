// @vitest-environment happy-dom
// reports/2026-12-02/book-structure-refresh.md — the session's copy of
// GET /book/:id must follow the server after bootstrap: a book imported from
// TXT has 0 chapters until POST /bootstrap, then the Navigator must see them.
// Runs against the REAL api/client (fetch stubbed as a tiny fake server).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getJson, postJson, postJsonLong } from '../api/client';
import {
  BOOK_STRUCTURE_MAX_AGE_MS, bootstrapBookId, getBookStructure, isReusable, onBookStructureChanged,
  peekBookStructure, refreshBookStructure, resetBookStructureForTests, structureFingerprint,
  structurePathBookId, wireBookStructureFreshness,
} from './bookStructure';
import { bookResource, emitExternal, emitLocal } from './resourceInvalidations';
import type { BookData } from '../api/models';

const EMPTY: BookData = { manifest: { book_id: 'b1' } as BookData['manifest'], chapters: [] };
const BOOTSTRAPPED: BookData = {
  manifest: { book_id: 'b1' } as BookData['manifest'],
  chapters: [
    { chapter_id: 'ch-1', type: 'chapter', display_label: 'Глава первая', scenes: [{ scene_id: 'sc-1', units: [{ id: 'iu-1' }] }] },
    {
      chapter_id: 'ch-pro', type: 'prologue', display_label: 'Пролог',
      scenes: [1, 2, 3, 4].map((i) => ({ scene_id: `sc-p${i}`, units: [{ id: `iu-p${i}` }] })),
    },
  ] as BookData['chapters'],
};

/** Fake server: GET /book/b1 answers the current model; POST /bootstrap
 *  turns the empty model into the bootstrapped one. */
function fakeServer() {
  let model: BookData = EMPTY;
  const calls: { method: string; url: string; cache?: RequestCache }[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push({ method, url, cache: init.cache });
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (method === 'GET' && url === '/api/v1/book/b1') return json(model);
    if (method === 'GET' && url === '/api/v1/book/b1/status') {
      return json({ ready: true, parsedChapters: model.chapters?.length ?? 0 });
    }
    if (method === 'POST' && url === '/api/v1/book/b1/bootstrap') { model = BOOTSTRAPPED; return json({ ok: true }); }
    if (method === 'PUT') return json({ ok: true });
    return json({ error: 'nf' }, 404);
  });
  return {
    fetchMock,
    calls,
    setModel: (m: BookData) => { model = m; },
    bookGets: () => calls.filter((c) => c.method === 'GET' && c.url === '/api/v1/book/b1'),
  };
}

let server: ReturnType<typeof fakeServer>;
let unwire: () => void;

beforeEach(() => {
  resetBookStructureForTests();
  server = fakeServer();
  vi.stubGlobal('fetch', server.fetchMock);
  unwire = wireBookStructureFreshness();
});
afterEach(() => {
  unwire();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pure helpers', () => {
  it('structurePathBookId matches only the exact structure path', () => {
    expect(structurePathBookId('/book/b1')).toBe('b1');
    expect(structurePathBookId('/book/b1/')).toBe('b1');
    expect(structurePathBookId('/book/ba%201?x=1')).toBe('ba 1');
    expect(structurePathBookId('/book/b1/status')).toBeNull();
    expect(structurePathBookId('/book/b1/cover')).toBeNull();
    expect(structurePathBookId('/books')).toBeNull();
  });

  it('bootstrapBookId: successful bootstrap-family POSTs only', () => {
    for (const p of ['/book/b1/bootstrap', '/book/b1/bootstrap-next-window', '/book/b1/resume-bootstrap']) {
      expect(bootstrapBookId({ method: 'POST', path: p, ok: true })).toBe('b1');
      expect(bootstrapBookId({ method: 'POST', path: p, ok: false })).toBeNull();
    }
    expect(bootstrapBookId({ method: 'GET', path: '/book/b1/bootstrap', ok: true })).toBeNull();
    expect(bootstrapBookId({ method: 'POST', path: '/book/b1/generate', ok: true })).toBeNull();
  });

  it('isReusable: same book, not stale, has chapters, younger than max age', () => {
    const e = { bookId: 'b1', data: BOOTSTRAPPED, fetchedAt: 1_000, stale: false };
    expect(isReusable(e, 'b1', 1_000 + BOOK_STRUCTURE_MAX_AGE_MS - 1)).toBe(true);
    expect(isReusable(e, 'b1', 1_000 + BOOK_STRUCTURE_MAX_AGE_MS)).toBe(false);
    expect(isReusable(e, 'b2', 1_000)).toBe(false);
    expect(isReusable({ ...e, stale: true }, 'b1', 1_000)).toBe(false);
    expect(isReusable({ ...e, data: EMPTY }, 'b1', 1_000)).toBe(false);
    expect(isReusable(null, 'b1', 1_000)).toBe(false);
  });

  it('structureFingerprint changes with chapters / scenes / unit counts', () => {
    expect(structureFingerprint(EMPTY)).not.toBe(structureFingerprint(BOOTSTRAPPED));
    expect(structureFingerprint(BOOTSTRAPPED)).toBe(structureFingerprint(JSON.parse(JSON.stringify(BOOTSTRAPPED))));
  });
});

describe('book structure store — model without chapters → bootstrap → chapters', () => {
  it('the scenario: empty model, bootstrap POST, the store refetches and announces the change', async () => {
    const changed: string[] = [];
    onBookStructureChanged((id) => changed.push(id));

    // Import: structure taken BEFORE bootstrap — 0 chapters.
    expect((await refreshBookStructure('b1')).chapters).toEqual([]);
    // Re-entering a screen with an empty copy never reuses it.
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(2);

    // Bootstrap window (the real transport the generator uses).
    await postJsonLong('/book/b1/bootstrap');
    await flush();

    expect(server.bookGets()).toHaveLength(3);
    expect(peekBookStructure()?.data.chapters).toHaveLength(2);
    expect(changed).toEqual(['b1']);
    // Every structure GET bypassed the browser HTTP cache.
    expect(server.bookGets().every((c) => c.cache === 'no-store')).toBe(true);

    // Navigator (re)enters: served from the held fresh copy, no extra request.
    const nav = await getBookStructure('b1');
    expect(nav.chapters).toHaveLength(2);
    expect(server.bookGets()).toHaveLength(3);
  });

  it('tab switches without changes do not refetch; any write does', async () => {
    server.setModel(BOOTSTRAPPED);
    await getBookStructure('b1');
    await getBookStructure('b1');
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(1);

    await postJson('/book/b1/layer-config').catch(() => {});
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(2);
  });

  it('bookkeeping writes (/opened, /auth/*) do not invalidate the copy', async () => {
    server.setModel(BOOTSTRAPPED);
    await getBookStructure('b1');
    await postJson('/book/b1/opened').catch(() => {});
    await postJson('/auth/logout').catch(() => {});
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(1);
  });

  it('a /status answer with more chapters than the copy marks it stale', async () => {
    // The copy holds 1 chapter …
    server.setModel({ ...BOOTSTRAPPED, chapters: BOOTSTRAPPED.chapters!.slice(0, 1) });
    await refreshBookStructure('b1');
    // … the server grows without this client writing (another device).
    server.setModel(BOOTSTRAPPED);
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(1); // reused: nothing said it changed

    await getJson('/book/b1/status'); // parsedChapters: 2 > 1
    expect((await getBookStructure('b1')).chapters).toHaveLength(2);
    expect(server.bookGets()).toHaveLength(2);
  });

  it('book invalidations (EXTERNAL and LOCAL) mark the copy stale', async () => {
    server.setModel(BOOTSTRAPPED);
    await getBookStructure('b1');
    emitExternal(bookResource('b1'));
    await getBookStructure('b1');
    emitLocal(bookResource('b1'));
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(3);
  });

  it('the copy expires after BOOK_STRUCTURE_MAX_AGE_MS', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    server.setModel(BOOTSTRAPPED);
    await getBookStructure('b1');
    vi.setSystemTime(Date.now() + BOOK_STRUCTURE_MAX_AGE_MS + 1);
    await getBookStructure('b1');
    expect(server.bookGets()).toHaveLength(2);
  });

  it('concurrent reads share one request', async () => {
    server.setModel(BOOTSTRAPPED);
    await Promise.all([getBookStructure('b1'), refreshBookStructure('b1'), getBookStructure('b1')]);
    expect(server.bookGets()).toHaveLength(1);
  });

  it('a write during an in-flight fetch leaves the result stale', async () => {
    server.setModel(BOOTSTRAPPED);
    const p = refreshBookStructure('b1');
    await postJson('/book/b1/snapshot').catch(() => {});
    await p;
    expect(peekBookStructure()?.stale).toBe(true);
  });
});

describe('Navigator through the host ports (navigatorAdapters)', () => {
  // The Navigator package (NavigatePage.loadBook) reads http.getJson('/book/:id')
  // on mount and again on an EXTERNAL invalidation of its book. Drive the real
  // host ports exactly that way (the package itself may only be imported by
  // main.tsx / AppShell / navigatorAdapters — contour guard).
  it('after bootstrap the Navigator is told to reload and reads the chapters without a reload of the page', async () => {
    const { navigatorPorts } = await import('../app/navigatorAdapters');
    const { bookId } = await import('./generateStore');
    const { loadBook } = await import('@animastor/web-book-session');
    loadBook('b1', '');
    expect(bookId.value).toBe('b1');

    // Mount before bootstrap: empty structure.
    const first = await navigatorPorts.http.getJson<BookData>('/book/b1');
    expect(first.chapters).toEqual([]);

    const reloads: BookData[] = [];
    const off = navigatorPorts.invalidations.onResourceInvalidated((e) => {
      if (e.kind === 'EXTERNAL' && e.resource === navigatorPorts.invalidations.bookResource(bookId.value)) {
        void navigatorPorts.http.getJson<BookData>('/book/b1').then((d) => reloads.push(d));
      }
    });

    await postJsonLong('/book/b1/bootstrap');
    await vi.waitFor(() => expect(reloads).toHaveLength(1));
    expect(reloads[0].chapters).toHaveLength(2);
    // mount + post-bootstrap refresh; the Navigator's reload reused that copy.
    expect(server.bookGets()).toHaveLength(2);

    // Tab switch back to the Navigator (remount): no request.
    expect((await navigatorPorts.http.getJson<BookData>('/book/b1')).chapters).toHaveLength(2);
    expect(server.bookGets()).toHaveLength(2);
    // Other paths still go straight to the API.
    await navigatorPorts.http.getJson('/book/b1/status');
    expect(server.calls.at(-1)?.url).toBe('/api/v1/book/b1/status');

    off();
    loadBook('', '');
  });
});
