// VBook 5 (web-player 0.2.0): the engine's queue is GET /playback-queue only.
// - the prepared event names the book → the engine reads the queue itself;
//   non-playable elements are skipped (решение 21);
// - background.image → the cover picture before the start; none → curtains;
// - a soft refresh (generation progress) keeps the current element and takes
//   the new versioned URLs;
// - the saved position is restored by the element pair (a page included).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackQueue, PlaybackQueueItem } from '../src/models';
import type { PlaybackPreparedEvent, PlayerPorts } from '../src/ports';

let queue: PlaybackQueue;
let onPrepared: ((e: PlaybackPreparedEvent) => void) | null = null;
const fakePorts = {
  generation: { onPlaybackPrepared: vi.fn((fn: (e: PlaybackPreparedEvent) => void) => { onPrepared = fn; return () => {}; }) },
  position: { navigateTo: vi.fn() },
  invalidations: { onResourceInvalidated: vi.fn(), isBookResource: vi.fn(() => false) },
  http: {
    getJson: vi.fn(async (url: string) => {
      if (url.endsWith('/playback-queue')) return queue;
      throw new Error(`unexpected url: ${url}`);
    }),
    getBlob: vi.fn(async () => new Blob([new Uint8Array([9])])),
    retryWithBackoff: vi.fn(async (fn: () => Promise<unknown>) => fn()),
    videoUrl: vi.fn((p: string) => p),
  },
};
vi.mock('../src/mediaCache', () => ({
  getMedia: vi.fn(async () => undefined),
  putMedia: vi.fn(async () => {}),
  clearCache: vi.fn(async () => 0),
  evictSceneMedia: vi.fn(async () => 0),
  evictChapterMedia: vi.fn(async () => 0),
}));

import {
  closeBook, coverImage, currentSceneIndex, ensureInitialized, getCurrentSceneKey, refreshQueueIfChanged,
  restoreSavedPositionIfAny, sceneQueue, uiState, wirePlaybackCoordination,
} from '../src/playbackStore';

function page(index: number, id: string, o: { playable: boolean; image?: boolean; audio?: boolean; dur?: number }): PlaybackQueueItem {
  return {
    index, kind: 'page', label: `Страница ${index}`, chapter_id: null, gen_chapter_id: '_pages', gen_scene_id: id,
    state: { audio: o.audio ? 'ready' : 'none', image: o.image ? 'ready' : 'pending', video: 'none' },
    playable: o.playable, duration_sec: o.playable ? (o.dur ?? 5) : null,
    audio: o.audio ? { url: `/api/v1/scene/bk/_pages/${id}/audio?v=1`, version: '1' } : null,
    page_id: id, has_audio: !!o.audio, hold_seconds: null,
    image: o.image ? `/api/v1/scene/bk/_pages/${id}/image?v=1` : null,
  };
}
function scene(index: number, id: string, playable: boolean, v = '1'): PlaybackQueueItem {
  return {
    index, kind: 'scene', label: `Сцена ${index}`, chapter_id: 'ch', gen_chapter_id: 'ch', gen_scene_id: id,
    state: { audio: playable ? 'ready' : 'pending', image: 'pending', video: 'pending' },
    playable, duration_sec: playable ? 4 : null,
    audio: playable ? { url: `/api/v1/scene/bk/ch/${id}/audio?v=${v}`, version: v } : null,
    scene_id: id, storyboard: `/api/v1/scene/bk/ch/${id}/storyboard?v=${v}`, video: null,
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('web-player 0.2.0 — queue from GET /playback-queue', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:bg'), revokeObjectURL: vi.fn() });
    wirePlaybackCoordination(fakePorts as unknown as PlayerPorts);
    closeBook();
    queue = {
      book_id: 'bk', build_id: 'build_bk', total: 5, playable: 3,
      background: { image: '/api/v1/scene/bk/_pages/pg-cover/image?v=1' },
      items: [
        page(0, 'pg-cover', { playable: true, image: true, audio: true, dur: 3.25 }),
        page(1, 'pg-title', { playable: false }),
        scene(2, 'sc-1', true),
        scene(3, 'sc-2', false),
        page(4, 'pg-epi', { playable: true, image: true, dur: 8 }),
      ],
    };
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('the prepared event → the engine reads the queue; only playable elements; background loaded', async () => {
    onPrepared!({ bookId: 'bk', buildId: 'build_bk' });
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    expect(fakePorts.http.getJson).toHaveBeenCalledWith('/book/bk/playback-queue');
    expect(sceneQueue.value.map((r) => `${r.chapterId}:${r.sceneId}`)).toEqual(['_pages:pg-cover', 'ch:sc-1', '_pages:pg-epi']);
    expect(uiState.value.sceneCount).toBe(3);
    await vi.waitFor(() => expect(coverImage.value).toBe('blob:bg'));
    expect(fakePorts.http.getBlob).toHaveBeenCalledWith('/scene/bk/_pages/pg-cover/image?v=1');
  });

  it('no background.image → no cover picture (curtains)', async () => {
    queue.background.image = null;
    await ensureInitialized('bk', 'build_bk');
    await flush();
    expect(coverImage.value).toBeNull();
  });

  it('a soft refresh keeps the current element and takes the new versions / newly playable elements', async () => {
    await ensureInitialized('bk', 'build_bk');
    // position on sc-1 (index 1 of the playable queue)
    onPrepared!({ bookId: 'bk', buildId: 'build_bk' });
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    queue.items[3] = scene(3, 'sc-2', true, '2');      // sc-2 got generated
    queue.items[2] = scene(2, 'sc-1', true, '2');      // sc-1 regenerated → new version
    onPrepared!({ bookId: 'bk', buildId: 'build_bk', softRefresh: true });
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(4));
    expect(sceneQueue.value.find((r) => r.sceneId === 'sc-1')!.audioUrl).toBe('/api/v1/scene/bk/ch/sc-1/audio?v=2');
    expect(sceneQueue.value.map((r) => r.sceneId)).toEqual(['pg-cover', 'sc-1', 'sc-2', 'pg-epi']);
  });

  // reports/2026-12-19/voice-pin-not-applied.md: a scene regenerated while the
  // Generator page was closed — no prepared event reached the engine, the Play
  // screen kept the old versioned audio URL and played the old voice from the
  // media cache. Showing Play again re-reads the queue.
  it('Play shown again: a regenerated scene (new ?v=) without the prepared event → the queue takes the new version', async () => {
    await ensureInitialized('bk', 'build_bk');
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    expect(sceneQueue.value.find((r) => r.sceneId === 'sc-1')!.audioUrl).toBe('/api/v1/scene/bk/ch/sc-1/audio?v=1');
    queue.items[2] = scene(2, 'sc-1', true, '2');      // regenerated with the pinned voice
    fakePorts.http.getJson.mockClear();
    expect(await refreshQueueIfChanged('bk', 'build_bk')).toBe(true);
    expect(fakePorts.http.getJson).toHaveBeenCalledWith('/book/bk/playback-queue');
    const sc1 = sceneQueue.value.find((r) => r.sceneId === 'sc-1')!;
    expect(sc1.audioUrl).toBe('/api/v1/scene/bk/ch/sc-1/audio?v=2');
    expect(sc1.storyboardUrl).toBe('/api/v1/scene/bk/ch/sc-1/storyboard?v=2');
  });

  // reports/2026-12-19/apk-0.8.15-and-manual-timings.md: a manual PUT /timings in the
  // editor changes ONLY the storyboard ?v= (@animastor/player 0.5.2 timings token);
  // the audio URL stays. Showing Play again must still take the new storyboard.
  it('Play shown again after a manual timings edit (only the storyboard ?v= changed) → refreshed', async () => {
    await ensureInitialized('bk', 'build_bk');
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    const sc = scene(2, 'sc-1', true, '1');
    sc.storyboard = `${sc.storyboard}.t0123456789ab`;
    queue.items[2] = sc;
    expect(await refreshQueueIfChanged('bk', 'build_bk')).toBe(true);
    const sc1 = sceneQueue.value.find((r) => r.sceneId === 'sc-1')!;
    expect(sc1.audioUrl).toBe('/api/v1/scene/bk/ch/sc-1/audio?v=1');
    expect(sc1.storyboardUrl).toBe('/api/v1/scene/bk/ch/sc-1/storyboard?v=1.t0123456789ab');
  });

  it('Play shown again with an unchanged queue: nothing is refreshed (position and phase stay)', async () => {
    await ensureInitialized('bk', 'build_bk');
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    const before = sceneQueue.value;
    const phase = uiState.value.phase;
    expect(await refreshQueueIfChanged('bk', 'build_bk')).toBe(false);
    expect(sceneQueue.value).toBe(before);
    expect(uiState.value.phase).toBe(phase);
  });

  it('Play shown for another book than the engine holds → initialized for that book', async () => {
    expect(await refreshQueueIfChanged('bk', 'build_bk')).toBe(false);
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    expect(fakePorts.http.getJson).toHaveBeenCalledWith('/book/bk/playback-queue');
  });

  it('a saved position on a PAGE is restored by its pair, not by a stale index', async () => {
    store.set('animastor:playbackPosition', JSON.stringify({ bookId: 'bk', buildId: 'build_bk', index: 0, posMs: 0, chapterId: '_pages', sceneId: 'pg-epi' }));
    restoreSavedPositionIfAny();
    await vi.waitFor(() => expect(sceneQueue.value.length).toBe(3));
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('_pages:pg-epi'));
    expect(currentSceneIndex()).toBe(2);
  });
});
