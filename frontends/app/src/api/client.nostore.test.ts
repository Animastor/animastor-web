// О1 (reports/2026-11-07/orch-v2-image-scene-run.md): polling / restore GETs
// must never be answered from the browser HTTP cache. Pure path predicate +
// boundary test on the real getJson()/sse() → fetch() init.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isNoStorePath, defaultGetCache, getJson, postJson, sse, POLL_REQUEST_TIMEOUT_MS, ApiError, observeRequests,
} from './client';
import type { RequestObservation } from './client';

const POLL_PATHS = [
  '/book/ba_1/progress-stream',
  '/book/ba_1/assets-state',
  '/book/ba_1/status',
  '/book/ba_1/agent-status',
  '/book/ba_1/layer-config',
  '/book/ba_1/events',
  '/book/ba_1/version',
  '/book/ba_1/image-states',
  '/book/ba%201/assets-state?x=1',
  '/scene/ba_1/ch-1/sc-1/status',
  '/scene/ba_1/ch-1/sc-1/status?build_id=b1',
  '/worker/counts',
  '/generate/commands/abc',
  '/generate',
  '/book/ba_1/heroes/yura/voice/candidates',
  // generate API v2, book-scoped (2026-11-27)
  '/book/X/generate/progress',
  '/book/X/generate/stream',
  '/book/X/generate/progress?t=1',
  // book structure (2026-12-02, book-structure-refresh)
  '/book/ba_1',
  '/book/ba_1/',
  '/book/ba_1?x=1',
  '/book/ba%201',
  // AI assistant history (2026-12-12, assistant-chat-history-fix)
  '/ai/sessions?book_id=ba_1',
  '/ai/sessions/ai-session-1/messages',
];
const CACHEABLE_PATHS = [
  // removed 2026-11-28 (ORCHESTRATION_V2 §11.3) — no longer polling paths
  '/book/ba_1/progress-panel',
  '/book/ba_1/generation-state',
  // media / downloads under /book/:id/ keep the browser default
  '/book/ba_1/cover',
  '/book/ba_1/audio',
  '/book/ba_1/download',
  '/book/ba_1/export?format=zip',
  '/book/ba_1/source',
  '/book/ba_1/storyboard',
  '/books',
  '/scene/ba_1/ch-1/sc-1/waveform?build_id=b1',
  '/scene/ba_1/ch-1/sc-1/storyboard',
  '/scene/ba_1/ch-1/sc-1/timings',
  '/connectors/x/status-page',
  '/worker/counts-history',
  '/generated/x',
  '/book/X/generate-next',
  '/ai/sessions-history',
];

describe('isNoStorePath', () => {
  it.each(POLL_PATHS)('no-store: %s', (p) => {
    expect(isNoStorePath(p)).toBe(true);
    expect(defaultGetCache(p)).toBe('no-store');
  });
  it.each(CACHEABLE_PATHS)('browser default: %s', (p) => {
    expect(isNoStorePath(p)).toBe(false);
    expect(defaultGetCache(p)).toBeUndefined();
  });
});

function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('getJson → fetch (boundary)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('polling paths go out with cache: no-store, without any caller option', async () => {
    const fetchMock = vi.fn(async () => okJson({ tasks: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await getJson('/book/ba_1/generate/progress');
    await getJson('/worker/counts');
    await getJson('/book/ba_1/assets-state');
    await getJson('/scene/b/ch/sc/status');
    for (const call of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(call[1].cache).toBe('no-store');
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('GET /book/:id (book structure) goes out with cache: no-store', async () => {
    const fetchMock = vi.fn(async () => okJson({ chapters: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await getJson('/book/ba_1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/book/ba_1');
    expect(init.cache).toBe('no-store');
  });

  it('other GETs keep the browser default (no cache key in init)', async () => {
    const fetchMock = vi.fn(async () => okJson({}));
    vi.stubGlobal('fetch', fetchMock);
    await getJson('/book/ba_1/cover');
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect('cache' in init).toBe(false);
  });

  it('an explicit cache option wins', async () => {
    const fetchMock = vi.fn(async () => okJson({}));
    vi.stubGlobal('fetch', fetchMock);
    await getJson('/book/ba_1', { cache: 'no-store' });
    await getJson('/worker/counts', { cache: 'no-cache' });
    const inits = (fetchMock.mock.calls as unknown as [string, RequestInit][]).map((c) => c[1].cache);
    expect(inits).toEqual(['no-store', 'no-cache']);
  });

  it('progress-stream SSE is opened with cache: no-store', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const it = sse('/book/ba_1/progress-stream');
    await it.next();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].cache).toBe('no-store');
  });

  it('a hung poll request is aborted after POLL_REQUEST_TIMEOUT_MS (408)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    })));
    const p = getJson('/book/ba_1/generate/progress', { timeoutMs: POLL_REQUEST_TIMEOUT_MS });
    const assertion = expect(p).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(POLL_REQUEST_TIMEOUT_MS);
    await assertion;
    expect(POLL_REQUEST_TIMEOUT_MS).toBe(10_000);
    expect(ApiError).toBeDefined();
  });
});

describe('observeRequests (book-structure-refresh)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('reports method, path, status and body of finished requests; unsubscribe stops it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okJson({ parsedChapters: 2 })));
    const seen: RequestObservation[] = [];
    const off = observeRequests((o) => seen.push(o));
    await getJson('/book/b1/status');
    await postJson('/book/b1/bootstrap');
    off();
    await getJson('/book/b1/status');
    expect(seen.map((o) => [o.method, o.path, o.status, o.ok])).toEqual([
      ['GET', '/book/b1/status', 200, true],
      ['POST', '/book/b1/bootstrap', 200, true],
    ]);
    expect(seen[0].body).toEqual({ parsedChapters: 2 });
  });

  it('reports failures with their status, and an observer error never breaks the request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'x' }), { status: 409 })));
    const seen: RequestObservation[] = [];
    const offBad = observeRequests(() => { throw new Error('observer bug'); });
    const off = observeRequests((o) => seen.push(o));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(postJson('/book/b1/bootstrap')).rejects.toMatchObject({ status: 409 });
    offBad(); off(); err.mockRestore();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'POST', status: 409, ok: false });
  });
});
