// Media cache — equivalent of util/SimpleDiskCache.kt (audio/image blobs).
//
// VBook 5 (0.2.0, animastor-docs 05-frontend/VBOOK_V5_API.md §1): the key is
// the FULL server URL with its content version (`…/audio?v=<version>`). A
// regenerated element gets a new version → a new URL → a cache miss → the new
// file; the client never decides freshness by build id or scene key. When a
// new version of a URL is stored, the older versions of the same path are
// evicted (no stale blobs pile up).

const CACHE_NAME = 'animastor-media';

async function openCache(): Promise<Cache> {
  return await caches.open(CACHE_NAME);
}

/** Cache API needs an absolute request URL; the path stays the identity. */
function request(url: string): string {
  return new URL(url, 'http://animastor.media').toString();
}

/** The path of a URL without its query (`?v=`) — the identity of the element. */
function pathOf(url: string): string {
  const q = url.indexOf('?');
  return q < 0 ? url : url.slice(0, q);
}

export async function getMedia(url: string): Promise<Blob | undefined> {
  const cache = await openCache();
  const match = await cache.match(request(url));
  return match ? await match.blob() : undefined;
}

export async function putMedia(url: string, blob: Blob): Promise<void> {
  const cache = await openCache();
  const path = pathOf(request(url));
  const full = request(url);
  // Older versions of the same element go — only the current one is kept.
  for (const k of await cache.keys()) {
    if (k.url !== full && pathOf(k.url) === path) await cache.delete(k);
  }
  await cache.put(full, new Response(blob));
}

/** Wipe the media cache — all of it, or only one book's entries (URLs carry the book id). */
export async function clearCache(bookId?: string): Promise<number> {
  const cache = await openCache();
  const keys = await cache.keys();
  const seg = bookId ? `/${encodeURIComponent(bookId)}/` : null;
  const targets = seg ? keys.filter((k) => k.url.includes(seg)) : keys;
  await Promise.all(targets.map((k) => cache.delete(k)));
  return targets.length;
}

/** Evict the cached media of one element (scene or page pair) of a book. */
export async function evictSceneMedia(bookId: string, chapterId: string, sceneId: string): Promise<number> {
  const cache = await openCache();
  const keys = await cache.keys();
  const e = encodeURIComponent;
  const sceneSeg = `/${e(bookId)}/${e(chapterId)}/${e(sceneId)}/`;
  const targets = keys.filter((k) => k.url.includes(sceneSeg));
  await Promise.all(targets.map((k) => cache.delete(k)));
  return targets.length;
}

/** Evict the cached media of every element of a chapter. */
export async function evictChapterMedia(bookId: string, chapterId: string): Promise<number> {
  const cache = await openCache();
  const keys = await cache.keys();
  const e = encodeURIComponent;
  const chSeg = `/${e(bookId)}/${e(chapterId)}/`;
  const targets = keys.filter((k) => k.url.includes(chSeg));
  await Promise.all(targets.map((k) => cache.delete(k)));
  return targets.length;
}
