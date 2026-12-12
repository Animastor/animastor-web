// Draft (preview) mode — web-player 0.3.0 (animastor-docs VBOOK_FORMAT_V5
// решение 21, поправка 10.12; решение 23: no silent mp3 placeholders).
//
// «Готово» и «можно показать» — разные вещи: GET /playback-queue gives every
// element a `mode`; the player shows ready AND preview elements:
//   - a scene in preview: silence on a client timer — the storyboard units for
//     their server duration_ms (≈ preview_duration_sec), subtitles, the unit
//     picture or «Не сгенерировано», then the next element; no audio request;
//   - a page in preview: the curtains + preview_text large in the centre for
//     preview_duration_sec, then the next element;
//   - `none` is skipped; `playable` (navigator / generator) is not used for it;
//   - the position of a preview element = the start of its unit on its draft
//     timeline; saved / restored by the element pair.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackQueue, PlaybackQueueItem, SceneRef } from '../src/models';
import { itemMode, queueRefs } from '../src/models';
import type { PlayerPorts } from '../src/ports';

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
  handlePlayButton,
  layerVideo,
  playSceneQueue,
  preparePlayback,
  stopAll,
  subtitleText,
  iuMissing,
  pageCurtains,
  pageText,
  currentIuBlobUrl,
  uiState,
  sceneQueue,
  silentUnitAt,
  silentUnitStartMs,
  seekToPosition,
  checkPendingExternalSeek,
  pendingExternalSeek,
  missingIuPosition,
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

function qScene(index: number, id: string, mode: 'ready' | 'preview' | 'none', previewSec: number | null = null): PlaybackQueueItem {
  const ready = mode === 'ready';
  return {
    index, kind: 'scene', label: `Сцена ${index}`, chapter_id: 'ch', gen_chapter_id: 'ch', gen_scene_id: id,
    state: { audio: ready ? 'ready' : 'pending', image: 'pending', video: 'pending' },
    playable: ready, duration_sec: ready ? 4 : null, mode, preview_duration_sec: previewSec,
    audio: ready ? { url: `/api/v1/scene/book/ch/${id}/audio?v=1`, version: '1' } : null,
    scene_id: id, storyboard: `/api/v1/scene/book/ch/${id}/storyboard?v=0.0`, video: null,
  };
}
function qPage(index: number, id: string, mode: 'ready' | 'preview' | 'none', o: { text?: string; previewSec?: number; image?: boolean } = {}): PlaybackQueueItem {
  const ready = mode === 'ready';
  return {
    index, kind: 'page', label: `Страница ${index}`, chapter_id: null, gen_chapter_id: '_pages', gen_scene_id: id,
    state: { audio: 'pending', image: o.image ? 'ready' : 'pending', video: 'none' },
    playable: ready, duration_sec: ready ? 5 : null, mode,
    preview_duration_sec: mode === 'preview' ? (o.previewSec ?? 5) : null,
    preview_text: mode === 'preview' ? (o.text ?? null) : null,
    audio: null, page_id: id, has_audio: false, hold_seconds: 5,
    image: o.image ? `/api/v1/scene/book/_pages/${id}/image?v=1` : null,
  };
}
function queueOf(items: PlaybackQueueItem[]): PlaybackQueue {
  return {
    book_id: 'book', build_id: 'build', total: items.length, background: { image: null },
    playable: items.filter((x) => x.playable).length,
    preview: items.filter((x) => x.mode === 'preview').length,
    items,
  };
}

describe('queueRefs — mode ready | preview | none (0.3.0)', () => {
  it('ready and preview elements are shown in order; none is skipped; playable is not the filter', () => {
    const q = queueOf([
      qPage(0, 'pg-cover', 'preview', { text: 'Повесть\n\nИван Петров', previewSec: 5 }),
      qPage(1, 'pg-title', 'none'),
      qScene(2, 'sc-1', 'preview', 3.9),
      qScene(3, 'sc-2', 'ready'),
      qScene(4, 'sc-3', 'none'),
    ]);
    const refs = queueRefs(q);
    expect(refs.map((r) => r.sceneId)).toEqual(['pg-cover', 'sc-1', 'sc-2']);
    expect(refs[0]).toMatchObject({ kind: 'page', preview: true, previewText: 'Повесть\n\nИван Петров', durationSec: 5, audioUrl: null });
    expect(refs[1]).toMatchObject({ kind: 'scene', preview: true, durationSec: 3.9, audioUrl: null, storyboardUrl: '/api/v1/scene/book/ch/sc-1/storyboard?v=0.0' });
    expect(refs[2]).toMatchObject({ kind: 'scene', preview: false, durationSec: 4, audioUrl: '/api/v1/scene/book/ch/sc-2/audio?v=1' });
    expect(q.playable).toBe(1);
  });

  it('a draft never requests audio even if the server sent a URL; no mode → by playable (pre-0.4 server)', () => {
    const it0 = { ...qScene(0, 'sc', 'preview', 2), audio: { url: '/api/v1/scene/book/ch/sc/audio?v=9', version: '9' } };
    expect(queueRefs(queueOf([it0]))[0].audioUrl).toBeNull();
    const legacy = { ...qScene(1, 'sc-old', 'ready') } as PlaybackQueueItem;
    delete legacy.mode;
    expect(itemMode(legacy)).toBe('ready');
    expect(itemMode({ ...legacy, playable: false })).toBe('none');
  });
});

describe('player — draft (preview) elements', () => {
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

  function start(items: PlaybackQueueItem[]): SceneRef[] {
    stopAll();
    const refs = queueRefs(queueOf(items));
    preparePlayback('book', 'build', refs);
    playSceneQueue();
    return refs;
  }
  const audioRequests = () => fakePorts.http.getBlob.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/audio'));

  it('scene preview: timer by the storyboard duration_ms, subtitles per unit, «Не сгенерировано» on a unit without a picture, then the next element', async () => {
    backend = {
      'ch:sc-1': { ius: [
        { unit_id: 'u1', duration_ms: 1500, text: 'Первый юнит.' },
        { unit_id: 'u2', duration_ms: 2400, text: 'Второй юнит.' },
      ] },
      'ch:sc-2': { images: true, ius: [{ unit_id: 'r1', duration_ms: 1000, text: 'Озвучено.' }] },
    };
    start([qScene(0, 'sc-1', 'preview', 3.9), qScene(1, 'sc-2', 'ready')]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Первый юнит.'));
    expect(iuMissing.value).toBe(true);          // the unit has no picture → the badge
    expect(uiState.value.phase).toBe('PLAYING');
    expect(uiState.value.errorMessage).toBeNull();
    expect(audios.length).toBe(0);
    expect(audioRequests().filter((u) => u.includes('sc-1'))).toEqual([]);  // no audio request for a draft
    expect(fireNextTimer()).toBe(1500);
    expect(subtitleText.value).toBe('Второй юнит.');
    expect(fireNextTimer()).toBe(2400);           // 1500 + 2400 = 3.9 s = preview_duration_sec
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc-2'));
    await vi.waitFor(() => expect(audios.length).toBe(1));   // the ready scene plays its audio
    expect(sceneQueue.value[1].preview).toBe(false);
  });

  it('page preview: curtains + its text in the centre (not a subtitle) for preview_duration_sec, then the next element', async () => {
    backend = { 'ch:sc': { ius: [{ unit_id: 'u', duration_ms: 1000, text: 'Сцена.' }] } };
    start([qPage(0, 'pg-ch1', 'preview', { text: 'Глава первая\nУтро', previewSec: 6.5 }), qScene(1, 'sc', 'preview', 2)]);
    await vi.waitFor(() => expect(pageText.value).toBe('Глава первая\nУтро'));
    expect(pageCurtains.value).toBe(true);
    expect(subtitleText.value).toBeNull();
    expect(iuMissing.value).toBe(false);
    expect(currentIuBlobUrl.value).toBeNull();
    expect(audios.length).toBe(0);
    expect(fireNextTimer()).toBe(6500);
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Сцена.'));
    expect(pageText.value).toBeNull();
    expect(pageCurtains.value).toBe(false);
  });

  it('a book right after parsing: cover text, title text, a scene with subtitles — all as drafts, none skipped silently', async () => {
    backend = { 'ch:sc': { ius: [{ unit_id: 'u', duration_ms: 2000, text: 'Он шёл долго.' }] } };
    start([
      qPage(0, 'pg-cover', 'preview', { text: 'Повесть\n\nИван Петров', previewSec: 5 }),
      qPage(1, 'pg-title', 'preview', { text: 'Пролог', previewSec: 5 }),
      qScene(2, 'sc', 'preview', 2),
    ]);
    await vi.waitFor(() => expect(pageText.value).toBe('Повесть\n\nИван Петров'));
    fireNextTimer();
    await vi.waitFor(() => expect(pageText.value).toBe('Пролог'));
    fireNextTimer();
    await vi.waitFor(() => expect(subtitleText.value).toBe('Он шёл долго.'));
    expect(audioRequests()).toEqual([]);
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('pause / resume a draft: the timer waits, nothing is re-fetched', async () => {
    backend = { 'ch:sc': { ius: [{ unit_id: 'u', duration_ms: 3000, text: 'Пауза.' }] } };
    start([qScene(0, 'sc', 'preview', 3)]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Пауза.'));
    const calls = fakePorts.http.getJson.mock.calls.length;
    handlePlayButton();
    expect(uiState.value.phase).toBe('PAUSED');
    handlePlayButton();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(fakePorts.http.getJson.mock.calls.length).toBe(calls);
  });

  it('position on a draft: by its unit timeline; an external unit seek lands on that unit, paused', async () => {
    const ius = [{ durationMs: 1500 }, { durationMs: 2400 }, { durationMs: 1000 }];
    expect(silentUnitStartMs(ius, 0)).toBe(0);
    expect(silentUnitStartMs(ius, 2)).toBe(3900);
    expect(silentUnitAt(ius, 0)).toBe(0);
    expect(silentUnitAt(ius, 1499)).toBe(0);
    expect(silentUnitAt(ius, 1500)).toBe(1);
    expect(silentUnitAt(ius, 99999)).toBe(2);

    backend = { 'ch:sc': { ius: [
      { unit_id: 'u1', duration_ms: 1500, text: 'Один.' },
      { unit_id: 'u2', duration_ms: 2400, text: 'Два.' },
      { unit_id: 'u3', duration_ms: 1000, text: 'Три.' },
    ] } };
    start([qScene(0, 'sc', 'preview', 4.9)]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Один.'));
    await seekToPosition('ch', 'sc', 1, 'u2');
    expect(pendingExternalSeek.value).not.toBeNull();
    checkPendingExternalSeek();
    await vi.waitFor(() => expect(subtitleText.value).toBe('Два.'));
    expect(uiState.value.currentUnitIndex).toBe(1);
    expect(uiState.value.phase).toBe('PAUSED');
    expect(audios.length).toBe(0);
  });

  // The editor carousel seeks by the media pair of a page (_pages / page_id).
  it('external seek to a page: a draft page shows its text, a ready one its picture, back to a scene unit; `none` leaves the engine alone', async () => {
    backend = { 'ch:sc': { ius: [{ unit_id: 'u1', duration_ms: 1500, text: 'Один.' }, { unit_id: 'u2', duration_ms: 1500, text: 'Два.' }] } };
    const items = [
      qScene(0, 'sc', 'preview', 3),
      qPage(1, 'pg-draft', 'preview', { text: 'Глава первая', previewSec: 5 }),
      qPage(2, 'pg-ready', 'ready', { image: true }),
      qPage(3, 'pg-none', 'none'),
    ];
    start(items);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Один.'));

    await seekToPosition('_pages', 'pg-draft', 0, null);
    checkPendingExternalSeek();
    await vi.waitFor(() => expect(pageText.value).toBe('Глава первая'));
    expect(getCurrentSceneKey()).toBe('_pages:pg-draft');
    expect(uiState.value.phase).toBe('PAUSED');

    await seekToPosition('_pages', 'pg-ready', 0, null);
    checkPendingExternalSeek();
    await vi.waitFor(() => expect(currentIuBlobUrl.value).toBe('blob:mock'));
    expect(getCurrentSceneKey()).toBe('_pages:pg-ready');
    expect(pageText.value).toBeNull();

    await seekToPosition('ch', 'sc', 1, 'u2');
    checkPendingExternalSeek();
    await vi.waitFor(() => expect(subtitleText.value).toBe('Два.'));
    expect(pageCurtains.value).toBe(false);

    fakePorts.http.getJson.mockImplementationOnce(async () => queueOf(items) as never);
    await seekToPosition('_pages', 'pg-none', 0, null);
    expect(pendingExternalSeek.value).toBeNull();
    expect(missingIuPosition.value).toMatchObject({ chapterId: '_pages', sceneId: 'pg-none' });
    expect(getCurrentSceneKey()).toBe('ch:sc');
    missingIuPosition.value = null;
    expect(audios.length).toBe(0);
  });
});
