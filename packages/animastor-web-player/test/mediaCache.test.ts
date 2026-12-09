// mediaCache — VBook 5 (web-player 0.2.0): the key is the FULL versioned URL.
// - a new version of a URL is a miss (→ the new file); storing it evicts the
//   older versions of the same element;
// - evictSceneMedia / evictChapterMedia / clearCache(book) by URL path.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the Cache API
const mockCacheStore = new Map<string, Response>();

function mockCacheKey(url: string): { url: string } {
  return { url };
}

vi.stubGlobal('caches', {
  open: vi.fn(async () => ({
    match: vi.fn(async (req: string | { url: string }) => {
      const key = typeof req === 'string' ? req : req.url;
      return mockCacheStore.get(key) ?? undefined;
    }),
    put: vi.fn(async (key: string, response: Response) => {
      mockCacheStore.set(key, response);
    }),
    delete: vi.fn(async (key: string | { url: string }) => {
      const k = typeof key === 'string' ? key : key.url;
      return mockCacheStore.delete(k);
    }),
    keys: vi.fn(async () => {
      return [...mockCacheStore.keys()].map(mockCacheKey);
    }),
  })),
});

import { clearCache, evictChapterMedia, evictSceneMedia, getMedia, putMedia } from '../src/mediaCache';

const H = 'http://animastor.media';
const u = (path: string) => `${H}${path}`;

describe('mediaCache — key = versioned URL', () => {
  beforeEach(() => { mockCacheStore.clear(); });

  it('a stored URL is a hit; another version of the same element is a miss', async () => {
    await putMedia('/api/v1/scene/b1/ch1/sc1/audio?v=a1', new Blob(['one']));
    expect(await getMedia('/api/v1/scene/b1/ch1/sc1/audio?v=a1')).toBeDefined();
    expect(await getMedia('/api/v1/scene/b1/ch1/sc1/audio?v=a2')).toBeUndefined();
  });

  it('storing a new version evicts the older versions of that element only', async () => {
    await putMedia('/api/v1/scene/b1/ch1/sc1/audio?v=a1', new Blob(['one']));
    await putMedia('/api/v1/scene/b1/ch1/sc2/audio?v=a1', new Blob(['other']));
    await putMedia('/api/v1/scene/b1/ch1/sc1/audio?v=a2', new Blob(['two']));
    expect([...mockCacheStore.keys()].sort()).toEqual([
      u('/api/v1/scene/b1/ch1/sc1/audio?v=a2'),
      u('/api/v1/scene/b1/ch1/sc2/audio?v=a1'),
    ]);
  });
});

describe('evictSceneMedia / evictChapterMedia / clearCache(book)', () => {
  beforeEach(() => {
    mockCacheStore.clear();
    mockCacheStore.set(u('/api/v1/scene/b1/ch1/sc1/audio?v=1'), new Response('a1'));
    mockCacheStore.set(u('/api/v1/iu-image/b1/ch1/sc1/u1?v=1'), new Response('i1'));
    mockCacheStore.set(u('/api/v1/scene/b1/ch1/sc2/audio?v=1'), new Response('a2'));
    mockCacheStore.set(u('/api/v1/scene/b1/ch2/sc3/audio?v=1'), new Response('a3'));
    mockCacheStore.set(u('/api/v1/scene/b1/_pages/pg-1/image?v=1'), new Response('p1'));
    mockCacheStore.set(u('/api/v1/scene/b2/ch1/sc1/audio?v=1'), new Response('x'));
  });

  it('evicts only the entries of one element of one book (audio + unit pictures)', async () => {
    expect(await evictSceneMedia('b1', 'ch1', 'sc1')).toBe(2);
    expect(mockCacheStore.has(u('/api/v1/scene/b1/ch1/sc2/audio?v=1'))).toBe(true);
    expect(mockCacheStore.has(u('/api/v1/scene/b2/ch1/sc1/audio?v=1'))).toBe(true);
  });

  it('evicts a page by its pair (_pages / page_id)', async () => {
    expect(await evictSceneMedia('b1', '_pages', 'pg-1')).toBe(1);
  });

  it('returns 0 when nothing matches', async () => {
    expect(await evictSceneMedia('b1', 'ch99', 'sc99')).toBe(0);
  });

  it('evicts every element of a chapter of that book', async () => {
    expect(await evictChapterMedia('b1', 'ch1')).toBe(3);
    expect(mockCacheStore.has(u('/api/v1/scene/b1/ch2/sc3/audio?v=1'))).toBe(true);
    expect(mockCacheStore.has(u('/api/v1/scene/b2/ch1/sc1/audio?v=1'))).toBe(true);
  });

  it('clearCache(book) drops one book; clearCache() drops everything', async () => {
    expect(await clearCache('b2')).toBe(1);
    expect(await clearCache()).toBe(5);
  });
});
