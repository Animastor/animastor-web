// Scene without ready audio → placeholder, not an error
// (docs/05-frontend/PLAYER_STATE_MACHINE_DESIGN.md §«Сцена без готового аудио»;
// reports/2026-12-05/player-placeholder-fallback.md).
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
import type { SceneRef } from '../src/models';
import type { PlayerPorts } from '../src/ports';
import {
  NOTHING_TO_PLAY_SKIP_MS,
  isPlayableUnit,
  nothingToPlayMessage,
  resolveScenePlayback,
} from '../src/sceneFallback';

// ── Fake backend: per-scene status / storyboard / audio ─────────────────────
interface FakeScene {
  audioReady: boolean;
  /** GET …/audio answers (only asked when audioReady). */
  audioOk?: boolean;
  ius: Array<{ unit_id: string; duration_ms: number; text: string | null }>;
  /** IU images exist. */
  images?: boolean;
}
let backend: Record<string, FakeScene> = {};
let statusDown = false;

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
      if (url.includes('/status')) {
        if (statusDown) throw new Error('network down');
        return { audio_ready: sc.audioReady, video_ready: false, image_ready: !!sc.images };
      }
      if (url.includes('/storyboard')) return { ius: sc.ius.map((iu) => ({ ...iu, start_ms: null })) };
      throw new Error(`unexpected url: ${url}`);
    }),
    getBlob: vi.fn(async (url: string) => {
      const sc = sceneOf(url);
      if (url.includes('/iu-image/')) {
        if (!sc.images) throw new Error('404');
        return new Blob([new Uint8Array([1])]);
      }
      if (url.includes('/audio')) {
        if (!sc.audioReady || sc.audioOk === false) throw new Error('404');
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

const ch = (c: string, s: string): SceneRef => ({ chapterId: c, sceneId: s } as SceneRef);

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

describe('player — scene without ready audio plays as a placeholder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend = {};
    statusDown = false;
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

  it('voiced chapter → unvoiced chapter: no error, silent storyboard with subtitles, then moves on', async () => {
    backend = {
      'ch-a:sc-1': { audioReady: true, images: true, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'Озвучено.' }] },
      'ch-b:sc-1': { audioReady: false, ius: [
        { unit_id: 'v1', duration_ms: 1500, text: 'Первая фраза.' },
        { unit_id: 'v2', duration_ms: 2500, text: 'Вторая фраза.' },
      ] },
      'ch-b:sc-2': { audioReady: false, ius: [{ unit_id: 'w1', duration_ms: 1200, text: 'Третья.' }] },
    };
    await start([ch('ch-a', 'sc-1'), ch('ch-b', 'sc-1'), ch('ch-b', 'sc-2')]);
    await vi.waitFor(() => expect(audios.length).toBeGreaterThan(0));
    expect(getCurrentSceneKey()).toBe('ch-a:sc-1');
    await vi.waitFor(() => expect(audios[0].paused).toBe(false));

    // The voiced scene ends → the unvoiced chapter starts.
    audios[0].emit('ended');
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch-b:sc-1'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Первая фраза.'));
    expect(uiState.value.errorMessage).toBeNull();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(getPlayerState()).toBe('SHOWING_STORYBOARD');
    expect(iuMissing.value).toBe(true); // no image → the "missing" placeholder, not a stall

    // Units advance on their server duration_ms (subtitle timeline).
    expect(fireNextTimer()).toBe(1500);
    expect(subtitleText.value).toBe('Вторая фраза.');
    expect(fireNextTimer()).toBe(2500);
    // Last unit done → next scene (also unvoiced) without a stop.
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch-b:sc-2'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Третья.'));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it.each([
    ['pending (status audio_ready=false)', { audioReady: false }],
    ['failed generation (no file, audio_ready=false)', { audioReady: false }],
    ['audio ready but the download fails', { audioReady: true, audioOk: false }],
  ])('%s → placeholder, no error', async (_name, flags) => {
    backend = { 'ch:sc': { ...flags, ius: [{ unit_id: 'u1', duration_ms: 3000, text: 'Текст сцены.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Текст сцены.'));
    expect(uiState.value.errorMessage).toBeNull();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(audios.length).toBe(0); // no audio element for a placeholder
    expect(timers.at(-1)!.ms).toBe(3000);
  });

  it('a backend placeholder (silent mp3, audio_ready=true) plays as ordinary audio', async () => {
    backend = { 'ch:sc': { audioReady: true, ius: [{ unit_id: 'u1', duration_ms: 3000, text: 'Тишина.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(audios.length).toBe(1));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('mixed chapter: voiced → placeholder → voiced, the next voiced scene gets its audio', async () => {
    backend = {
      'ch:sc-1': { audioReady: true, images: true, ius: [{ unit_id: 'a', duration_ms: 1000, text: 'Раз.' }] },
      'ch:sc-2': { audioReady: false, images: true, ius: [{ unit_id: 'b', duration_ms: 2000, text: 'Два.' }] },
      'ch:sc-3': { audioReady: true, images: true, ius: [{ unit_id: 'c', duration_ms: 1000, text: 'Три.' }] },
    };
    await start([ch('ch', 'sc-1'), ch('ch', 'sc-2'), ch('ch', 'sc-3')]);
    await vi.waitFor(() => expect(audios.length).toBeGreaterThan(0));
    const first = audios[0];
    first.emit('ended');
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc-2'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Два.'));
    expect(iuMissing.value).toBe(false); // the image plays as usual
    expect(uiState.value.errorMessage).toBeNull();
    const before = audios.length;
    expect(fireNextTimer()).toBe(2000);
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:sc-3'));
    await vi.waitFor(() => expect(audios.length).toBeGreaterThan(before));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('audio that becomes ready is picked up on the next entry into the scene', async () => {
    backend = { 'ch:sc': { audioReady: false, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'Позже.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Позже.'));
    expect(audios.length).toBe(0);

    backend['ch:sc'].audioReady = true; // generated meanwhile
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(audios.length).toBe(1));
  });

  it('nothing to play (no audio, no text, no image) → message, then skip to the next scene', async () => {
    backend = {
      'ch:empty': { audioReady: false, ius: [] },
      'ch:next': { audioReady: false, ius: [{ unit_id: 'n', duration_ms: 1000, text: 'Дальше.' }] },
    };
    await start([ch('ch', 'empty'), ch('ch', 'next')]);
    await vi.waitFor(() => expect(uiState.value.errorMessage).toBe(nothingToPlayMessage('ch:empty')));
    expect(uiState.value.phase).toBe('PLAYING'); // not a stop
    expect(fireNextTimer()).toBe(NOTHING_TO_PLAY_SKIP_MS);
    await vi.waitFor(() => expect(getCurrentSceneKey()).toBe('ch:next'));
    await vi.waitFor(() => expect(subtitleText.value).toBe('Дальше.'));
    expect(uiState.value.errorMessage).toBeNull();
  });

  it('the play button pauses and resumes a placeholder scene (no restart)', async () => {
    backend = { 'ch:sc': { audioReady: false, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'Пауза.' }] } };
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(subtitleText.value).toBe('Пауза.'));
    const statusCalls = fakePorts.http.getJson.mock.calls.length;
    handlePlayButton();
    expect(uiState.value.phase).toBe('PAUSED');
    expect(getPlayerState()).toBe('PAUSED');
    handlePlayButton();
    expect(uiState.value.phase).toBe('PLAYING');
    expect(fakePorts.http.getJson.mock.calls.length).toBe(statusCalls); // no re-fetch / restart
  });

  it('status request failing (transport) is still a load error after retries', async () => {
    backend = { 'ch:sc': { audioReady: false, ius: [{ unit_id: 'u1', duration_ms: 1000, text: 'x' }] } };
    statusDown = true;
    await start([ch('ch', 'sc')]);
    await vi.waitFor(() => expect(uiState.value.errorMessage).toBe('Scene ch:sc: Scene status unavailable for ch:sc'));
    expect(uiState.value.phase).toBe('SCENE_READY');
  });
});
