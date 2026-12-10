// Scene without ready audio → placeholder, not an error
// (docs/05-frontend/PLAYER_STATE_MACHINE_DESIGN.md §«Сцена без готового аудио»;
// reports/2026-12-05/player-placeholder-fallback.md).
//
// VBook 5 (web-player 0.2.0, решение 21): an element whose audio is NOT ready
// is not in the queue at all (GET /playback-queue playable:false → skipped,
// no silence). The placeholder path below is left only for an element whose
// READY audio fails to download — and for pages: one picture for duration_sec,
// no picture → curtains.
//
// Fact 05.12 (book ba_1796217350210): the voiced chapter ended, the player
// entered the next, unvoiced chapter and stopped with
//   "Error: Scene ch-476d0704:sc-c52e7399: Audio not ready for …".
// Expected: a scene whose audio is pending / failed / missing plays as a
// placeholder — silence, units on their server duration_ms with subtitles —
// and the player moves on. Only a scene with nothing at all (no audio, no
// text, no image) is reported, and it is skipped, not a stop.
//
// Fixtures shared with the Android JVM test (PlayerSceneFallbackTest.kt).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackQueue, SceneRef } from '../src/models';
import { queueRefs } from '../src/models';
import { pageRef, sceneRef } from './v5Refs';
import type { PlayerPorts } from '../src/ports';
import {
  NOTHING_TO_PLAY_SKIP_MS,
  isPlayableUnit,
  nothingToPlayMessage,
  resolveScenePlayback,
} from '../src/sceneFallback';

// ── Fake backend: per-scene status / storyboard / audio ─────────────────────
interface FakeScene {
  /** The download of the ready audio fails. */
  audioOk?: boolean;
  ius: Array<{ unit_id: string; duration_ms: number; text: string | null }>;
  /** IU images exist. */
  images?: boolean;
}
let backend: Record<string, FakeScene> = {};

function sceneOf(url: string): FakeScene {
  const m = /\/scene\/[^/]+\/([^/]+)\/([^/]+)\//.exec(url) ?? /\/iu-image\/[^/]+\/([^/]+)\/([^/]+)\//.exec(url);
  const key = `${decodeURIComponent(m![1])}:${decodeURIComponent(m![2])}`;
  const sc = backend[key];
  if (!sc) throw new Error(`no fake scene ${key}`);
  return sc;
}

const fakePorts = {
  generation: { onPlaybackPrepared: vi.fn() },
  position: { navigateTo: vi.fn() },
  invalidations: {
    onResourceInvalidated: vi.fn(),
    isBookResource: vi.fn((resource: string) => resource.startsWith('book:')),
  },
  http: {
    getJson: vi.fn(async (url: string) => {
      const sc = sceneOf(url);
      const m = /\/scene\/[^/]+\/([^/]+)\/([^/]+)\//.exec(url)!;
      if (url.includes('/storyboard')) {
        return { ius: sc.ius.map((iu) => ({
          ...iu, start_ms: null,
          image: sc.images ? { url: `/api/v1/iu-image/book/${m[1]}/${m[2]}/${iu.unit_id}?v=1`, state: 'ready' } : { url: '', state: 'pending' },
        })) };
      }
      throw new Error(`unexpected url: ${url}`);
    }),
    getBlob: vi.fn(async (url: string) => {
      if (url.includes('/_pages/')) {
        if (url.includes('/image')) return new Blob([new Uint8Array([7])]);
        if (url.includes('/audio')) return new Blob([new Uint8Array([1, 2])]);
      }
      const sc = sceneOf(url);
      if (url.includes('/iu-image/')) {
        if (!sc.images) throw new Error('404');
        return new Blob([new Uint8Array([1])]);
      }
      if (url.includes('/audio')) {
        if (sc.audioOk === false) throw new Error('404');
        return new Blob([new Uint8Array([1, 2, 3])]);
      }
      throw new Error(`unexpected blob url: ${url}`);
    }),
    retryWithBackoff: vi.fn(async (fn: () => Promise<unknown>) => fn()),
    videoUrl: vi.fn((path: string) => 'http://test' + path),
  },
};
vi.mock('../src/mediaCache', () => ({
  getMedia: vi.fn(async () => undefined),
  putMedia: vi.fn(async () => {}),
  clearCache: vi.fn(async () => 0),
  evictSceneMedia: vi.fn(async () => {}),
  evictChapterMedia: vi.fn(async () => {}),
}));

import {
  getCurrentSceneKey,
  getPlayerState,
  handlePlayButton,
  layerVideo,
  playSceneQueue,
  preparePlayback,
  stopAll,
  subtitleText,
  iuMissing,
  pageCurtains,
  currentIuBlobUrl,
  uiState,
  wirePlaybackCoordination,
} from '../src/playbackStore';

/** Minimal media element with a listener registry. */
class FakeMedia {
  preload = 'auto';
  src: string | null = null;
  currentTime = 0;
  duration = NaN;
  volume = 1;
  readyState = 0;
  paused = true;
  ended = false;
  buffered = { length: 0, start: () => 0, end: () => 0 };
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, fn: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void { this.listeners.get(type)?.delete(fn); }
  emit(type: string): void { for (const fn of [...(this.listeners.get(type) ?? [])]) fn(); }
  play(): Promise<void> { this.paused = false; return Promise.resolve(); }
  pause(): void { this.paused = true; }
  load(): void {}
  remove(): void {}
  removeAttribute(attr: string): void { if (attr === 'src') this.src = null; }
}

// Manual timer queue for window.setTimeout (silent cycling + skip).
interface Timer { id: number; fn: () => void; ms: number }
let timers: Timer[] = [];
let nextTimerId = 1;
/** Fire the oldest pending timer; returns its delay. */
function fireNextTimer(): number {
  const t = timers.shift();
  if (!t) throw new Error('no pending timer');
  t.fn();
  return t.ms;
}

let audios: FakeMedia[] = [];

const ch = (c: string, s: string): SceneRef => sceneRef(c, s);

describe('sceneFallback — pure decision (fixtures shared with Android)', () => {
  it('audio bytes → AUDIO regardless of units', () => {
    expect(resolveScenePlayback(3, [])).toBe('AUDIO');
  });
  it('no audio + a unit with text → PLACEHOLDER (pending / failed / placeholder / no file)', () => {
    expect(resolveScenePlayback(0, [{ text: 'Глава вторая.', status: 'NOT_GENERATED' }])).toBe('PLACEHOLDER');
  });
  it('no audio + a ready image without text → PLACEHOLDER', () => {
    expect(resolveScenePlayback(0, [{ text: null, status: 'READY' }])).toBe('PLACEHOLDER');
  });
  it('no audio + no units → NOTHING', () => {
    expect(resolveScenePlayback(0, [])).toBe('NOTHING');
  });
  it('no audio + units with blank text and no image → NOTHING', () => {
    expect(resolveScenePlayback(0, [{ text: '  ', status: 'NOT_GENERATED' }, { text: null, status: 'FAILED' }])).toBe('NOTHING');
  });
  it('isPlayableUnit / message', () => {
    expect(isPlayableUnit({ text: 'a', status: 'FAILED' })).toBe(true);
    expect(isPlayableUnit({ text: '', status: 'NOT_GENERATED' })).toBe(false);
    expect(nothingToPlayMessage('ch:sc')).toBe('Scene ch:sc: nothing to play (no audio and no text) — skipping');
    expect(NOTHING_TO_PLAY_SKIP_MS).toBe(2000);
  });
});

describe('player — VBook 5 queue: skipped elements, placeholder only on a failed download, pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend = {};
    timers = [];
    audios = [];
    wirePlaybackCoordination(fakePorts as unknown as PlayerPorts);
    layerVideo.value = false;
    vi.stubGlobal('window', {
      setTimeout: (fn: () => void, ms: number) => { const id = nextTimerId++; timers.push({ id, fn, ms }); return id; },
      clearTimeout: (id: number) => { timers = timers.filter((t) => t.id !== id); },
    });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() });
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag === 'audio') { const a = new FakeMedia(); audios.push(a); return a; }
        return { style: {}, appendChild: () => {} };
      },
      body: { appendChild: () => {} },
    });
    vi.stubGlobal('Audio', function (this: unknown) { const a = new FakeMedia(); audios.push(a); return a; } as unknown as typeof Audio);
  });
  afterEach(() => {
    stopAll();
    layerVideo.value = true;
    vi.unstubAllGlobals();
  });

  async function start(scenes: SceneRef[]): Promise<void> {
    stopAll();
    preparePlayback('book', 'build', scenes);
    playSceneQueue();
  }

  it('pre-0.4 server (no `mode`): queueRefs keeps only playable:true elements, in order, with their versioned URLs', () => {
    const q = {
      book_id: 'book', build_id: 'b', total: 4, playable: 2, background: { image: null },
      items: [
        { index: 0, kind: 'page', label: 'Обложка', chapter_id: null, gen_chapter_id: '_pages', gen_scene_id: 'pg-1',
          state: { audio: 'none', image: 'ready', video: 'none' }, playable: true, duration_sec: 8,
          audio: null, page_id: 'pg-1', image: '/api/v1/scene/book/_pages/pg-1/image?v=d1', hold_seconds: 8 },
        { index: 1, kind: 'scene', label: 'Сцена 1', chapter_id: 'ch', gen_chapter_id: 'ch', gen_scene_id: 'sc-1',
          state: { audio: 'stale', image: 'pending', video: 'pending' }, playable: false, duration_sec: null,
          audio: null, storyboard: '/api/v1/scene/book/ch/sc-1/storyboard?v=0.0', video: null },
        { index: 2, kind: 'scene', label: 'Сцена 2', chapter_id: 'ch', gen_chapter_id: 'ch', gen_scene_id: 'sc-2',
          state: { audio: 'pending', image: 'pending', video: 'pending' }, playable: false, duration_sec: null,
          audio: null, storyboard: '/api/v1/scene/book/ch/sc-2/storyboard?v=0.0', video: null },
        { index: 3, kind: 'scene', label: 'Сцена 3', chapter_id: 'ch', gen_chapter_id: 'ch', gen_scene_id: 'sc-3',
          state: { audio: 'ready', image: 'ready', video: 'pending' }, playable: true, duration_sec: 25.176,
          audio: { url: '/api/v1/scene/book/ch/sc-3/audio?v=a1', version: 'a1' },
          storyboard: '/api/v1/scene/book/ch/sc-3/storyboard?v=a1.b1', video: null },
      ],
    } as PlaybackQueue;
    const refs = queueRefs(q);
    expect(refs.map((r) => `${r.chapterId}:${r.sceneId}`)).toEqual(['_pages:pg-1', 'ch:sc-3']);
    expect(refs[0]).toMatchObject({ kind: 'page', index: 0, imageUrl: '/api/v1/scene/book/_pages/pg-1/image?v=d1', audioUrl: null, durationSec: 8 });
    expect(refs[1]).toMatchObject({ kind: 'scene', index: 3, audioUrl: '/api/v1/scene/book/ch/sc-3/audio?v=a1', durationSec: 25.176 });
  });

  it('ready audio that fails to download → placeholder (storyboard on its timeline), no error', async () => {
    backend = { 'ch:sc': { audioOk: false, ius: [{ unit_id: 'u1', duration_ms: 3000, text: 'Текст сцены.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Текст сцены.'));
    expect(uiState.value.errorMessage).toBeNull();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(audios.length).toBe(0);
    expect(timers.at(-1)!.ms).toBe(3000);
  });

  it('a voiced scene plays its audio; the next voiced scene gets its own', async () => {
    backend = {
      'ch:sc-1': { images: true, ius: [{ unit_id: 'a', duration_ms: 1000, text: 'Раз.' }] },
      'ch:sc-3': { images: true, ius: [{ unit_id: 'c', duration_ms: 1000, text: 'Три.' }] },
    };
    await start([ch('ch', 'sc-1'), ch('ch', 'sc-3')]);
    await vi.waitFor(() => expect(audios.length).toBeGreaterThan(0));
    expect(iuMissing.value).toBe(false);
    const before = audios.length;
    audios[0].emit('ended');
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc-3'));
    await vi.waitFor(() => expect(audios.length).toBeGreaterThanOrEqual(before));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('a page without audio holds its picture for duration_sec, then the next element plays', async () => {
    backend = { 'ch:sc': { images: true, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'После эпиграфа.' }] } };
    await start([pageRef('pg-epi', { image: true, durationSec: 8 }), ch('ch', 'sc')]);
    await vi.waitFor(() => expect(currentIuBlobUrl.value).toBe('blob:mock'));
    expect(getCurrentSceneKey()).toBe('_pages:pg-epi');
    expect(pageCurtains.value).toBe(false);
    expect(audios.length).toBe(0);
    expect(subtitleText.value).toBeNull(); // the text is on the picture — no subtitle
    expect(fireNextTimer()).toBe(8000);
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc'));
    await vi.waitFor(() => expect(audios.length).toBe(1));
  });

  it('a page with audio and no picture plays its audio over the curtains (решение 15)', async () => {
    await start([pageRef('pg-part', { audio: true, image: false, durationSec: 3.25 })]);
    await vi.waitFor(() => expect(audios.length).toBe(1));
    await vi.waitFor(() => expect(pageCurtains.value).toBe(true));
    expect(iuMissing.value).toBe(false);
    expect(currentIuBlobUrl.value).toBeNull();
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('nothing to play (download failed, no text, no image) → message, then skip to the next element', async () => {
    backend = {
      'ch:empty': { audioOk: false, ius: [] },
      'ch:next': { audioOk: false, ius: [{ unit_id: 'n', duration_ms: 1000, text: 'Дальше.' }] },
    };
    await start([ch('ch', 'empty'), ch('ch', 'next')]);
    await vi.waitFor(() => expect(uiState.value.errorMessage).toBe(nothingToPlayMessage('ch:empty')));
    expect(uiState.value.phase).toBe('PLAYING'); // not a stop
    expect(fireNextTimer()).toBe(NOTHING_TO_PLAY_SKIP_MS);
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:next'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Дальше.'));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('the play button pauses and resumes a silent element (no restart, no re-fetch)', async () => {
    await start([pageRef('pg-epi', { image: true, durationSec: 5 })]);
    await vi.waitFor(() => expect(currentIuBlobUrl.value).toBe('blob:mock'));
    const calls = fakePorts.http.getBlob.mock.calls.length;
    handlePlayButton();
    expect(uiState.value.phase).toBe('PAUSED');
    expect(getPlayerState()).toBe('PAUSED');
    handlePlayButton();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(fakePorts.http.getBlob.mock.calls.length).toBe(calls);
  });

  it('no GET /status: the element is fetched by its versioned URLs only', async () => {
    backend = { 'ch:sc': { images: true, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'Т.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(audios.length).toBe(1));
    const urls = [...fakePorts.http.getJson.mock.calls, ...fakePorts.http.getBlob.mock.calls].map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/status'))).toBe(false);
    expect(urls).toContain('/scene/book/ch/sc/storyboard?v=1');
    expect(urls).toContain('/scene/book/ch/sc/audio?v=1');
    expect(urls).toContain('/iu-image/book/ch/sc/u1?v=1');
  });
});
