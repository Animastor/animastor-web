// fix/player-not-generated-overlay (09.12.2026) — the «Не сгенерировано»
// badge must never sit on top of the «Генератор» hint.
//
//   case 1: no playable element in GET /playback-queue → only the centred
//           hint, no badge, ONE status line («Не сгенерировано»), never the
//           hint text twice;
//   case 2: playable elements exist, the current one is not generated → the
//           badge at the TOP of the stage (.play-iu-missing--top), the status
//           row shows the phase text, not a second «Не сгенерировано».
//
// Two layers: the pure decision (playOverlay) and the rendered PlayPage
// markup (the engine module is mocked — only its signals are read here).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { signal } from '@preact/signals';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { playOverlay, type PlayOverlayInput } from '../src/playOverlay';

// ── 1. The decision ─────────────────────────────────────────────────────────

const base: PlayOverlayInput = {
  hasBook: true,
  shownCount: 0,
  currentPreview: false,
  phase: 'IDLE',
  errorMessage: null,
  missingPosition: false,
  iuMissing: false,
};

describe('playOverlay — no playable element (case 1)', () => {
  it('only the Generator hint in the centre, no badge, status once', () => {
    const m = playOverlay(base);
    expect(m.placeholder).toBe('play_placeholder_no_generation');
    expect(m.badge).toBe('none');
    expect(m.status).toEqual({ key: 'iu_not_generated' });
  });

  it('a navigator seek to a not-generated element does not bring the badge back', () => {
    const m = playOverlay({ ...base, missingPosition: true, iuMissing: true });
    expect(m.badge).toBe('none');
    expect(m.placeholder).toBe('play_placeholder_no_generation');
    expect(m.status).toEqual({ key: 'iu_not_generated' });
  });

  it('the status line never repeats the centred hint', () => {
    for (const missingPosition of [false, true]) {
      const m = playOverlay({ ...base, missingPosition });
      expect('key' in m.status && m.status.key).not.toBe(m.placeholder);
    }
  });

  it('an error still wins the status line', () => {
    const m = playOverlay({ ...base, errorMessage: 'boom' });
    expect(m.status).toEqual({ text: 'Error: boom' });
    expect(m.badge).toBe('none');
  });
});

describe('playOverlay — playable queue, current element not generated (case 2)', () => {
  it('external seek to an element outside the playable queue → badge at the top', () => {
    const m = playOverlay({ ...base, shownCount: 3, phase: 'SCENE_READY', missingPosition: true });
    expect(m.badge).toBe('top');
    expect(m.placeholder).toBeNull();
    expect(m.status).toEqual({ key: 'play_ready' }); // no second «Не сгенерировано»
  });

  it('current unit without a picture while playing → badge at the top', () => {
    const m = playOverlay({ ...base, shownCount: 3, phase: 'PLAYING', iuMissing: true });
    expect(m.badge).toBe('top');
    expect(m.status).toEqual({ key: 'play_playing' });
  });

  it('everything generated → no badge', () => {
    const m = playOverlay({ ...base, shownCount: 3, phase: 'PLAYING' });
    expect(m.badge).toBe('none');
  });
});

describe('playOverlay — draft (preview) mode (web-player 0.3.0, решение 21 поправка 10.12)', () => {
  it('only preview elements in the queue → no «Начните генерацию» hint', () => {
    const m = playOverlay({ ...base, shownCount: 4, phase: 'IDLE' });
    expect(m.placeholder).toBe('play_generate_hint');
    expect(m.placeholder).not.toBe('play_placeholder_no_generation');
    expect(m.status).toEqual({ key: 'empty_state_book_loaded' });
  });

  it('a preview element on the stage → the draft label; a ready one → none', () => {
    for (const phase of ['PLAYING', 'PAUSED', 'BUFFERING', 'SCENE_READY'] as const) {
      expect(playOverlay({ ...base, shownCount: 3, phase, currentPreview: true }).draft, phase).toBe(true);
      expect(playOverlay({ ...base, shownCount: 3, phase, currentPreview: false }).draft, phase).toBe(false);
    }
  });

  it('idle / no book → no draft label; a unit without a picture still gets its badge', () => {
    expect(playOverlay({ ...base, shownCount: 3, phase: 'IDLE', currentPreview: true }).draft).toBe(false);
    expect(playOverlay({ ...base, hasBook: false, phase: 'PLAYING', currentPreview: true }).draft).toBe(false);
    const m = playOverlay({ ...base, shownCount: 3, phase: 'PLAYING', currentPreview: true, iuMissing: true });
    expect(m).toMatchObject({ draft: true, badge: 'top' });
  });
});

describe('playOverlay — unchanged states', () => {
  it('no book open', () => {
    const m = playOverlay({ ...base, hasBook: false });
    expect(m.placeholder).toBe('play_placeholder');
    expect(m.badge).toBe('none');
    expect(m.status).toEqual({ key: 'empty_state' });
  });

  it('playable queue, idle', () => {
    const m = playOverlay({ ...base, shownCount: 2 });
    expect(m.placeholder).toBe('play_generate_hint');
    expect(m.status).toEqual({ key: 'empty_state_book_loaded' });
  });
});

// ── 2. The rendered markup ──────────────────────────────────────────────────

const store = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock('../src/playbackStore', async () => {
  const { signal: sig } = await import('@preact/signals');
  const noop = () => { };
  Object.assign(store, {
    uiState: sig({ phase: 'IDLE', errorMessage: null, sceneCount: 0, currentIndex: 0, currentUnitIndex: 0, chunkSequence: 0 }),
    missingIuPosition: sig(null),
    iuMissing: sig(false),
    coverImage: sig(null),
    previewImage: sig(null),
    currentIuBlobUrl: sig(null),
    pageCurtains: sig(false),
    pageText: sig(null),
    sceneQueue: sig([]),
    subtitleText: sig(null),
    videoVisible: sig(false),
    pendingExternalSeek: sig(null),
    layerAudio: sig(true),
    layerImage: sig(true),
    layerVideo: sig(true),
    layerSubtitles: sig(false),
    handlePlayButton: noop,
    pauseIfPlaying: noop,
    checkPendingExternalSeek: noop,
    ensureInitialized: vi.fn(async () => { }),
    refreshQueueIfChanged: vi.fn(async () => false),
    attachVideo: noop,
    detachVideo: noop,
    restoreSavedPositionIfAny: noop,
    sceneQueueSize: () => (store.uiState as { value: { sceneCount: number } }).value.sceneCount,
    setLayerAudio: noop,
    setLayerImage: noop,
    setLayerVideo: noop,
    setLayerSubtitles: noop,
  });
  return store;
});

const { PlayPage } = await import('../src/PlayPage');

const dict: Record<string, string> = {
  play_placeholder_no_generation: 'Начните генерацию. Перейдите на вкладку «Генератор».',
  iu_not_generated: 'Не сгенерировано',
  play_ready: 'Готово',
  play_draft: 'Черновик',
};
const Icon = () => h('svg', {});
const icons = new Proxy({}, { get: () => Icon });

function ports(desktop: boolean) {
  return {
    i18n: { t: (k: string) => dict[k] ?? k },
    session: { bookId: signal('book-1'), buildId: signal('build-1') },
    shellMode: { isDesktop: () => desktop },
    icons,
  } as never;
}

function setStore(sceneCount: number, phase: string, missing: boolean) {
  (store.uiState as { value: unknown }).value = {
    phase, errorMessage: null, sceneCount, currentIndex: 0, currentUnitIndex: 0, chunkSequence: 0,
  };
  (store.missingIuPosition as { value: unknown }).value = missing
    ? { chapterId: 'ch1', sceneId: 'sc9', unitId: null, chunkId: null, unitIndex: 0 }
    : null;
}

let root: HTMLDivElement;
beforeEach(() => {
  globalThis.requestAnimationFrame ??= ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)) as never;
  root = document.createElement('div');
  document.body.appendChild(root);
});
afterEach(() => {
  render(null, root);
  root.remove();
});

function mount(desktop = false) {
  act(() => { render(h(PlayPage, { ports: ports(desktop) }), root); });
}

describe('PlayPage markup', () => {
  for (const desktop of [false, true]) {
    const shell = desktop ? 'desktop' : 'mobile';

    it(`${shell}: no playable element + seek to a not-generated element → hint only, one status line`, () => {
      setStore(0, 'IDLE', true);
      mount(desktop);
      const media = root.querySelector('.play-media')!;
      expect(media.querySelector('.play-placeholder')?.textContent).toBe(dict.play_placeholder_no_generation);
      expect(media.querySelector('.play-iu-missing')).toBeNull();
      // the visible status row (mobile .play-meta / desktop .play-console__meta)
      const status = root.querySelector(desktop ? '.play-console__meta .play-status' : '.play-meta .play-status')!;
      expect(status.textContent).toBe(dict.iu_not_generated);
      // the hint text appears exactly once on the page
      const text = root.textContent ?? '';
      expect(text.split(dict.play_placeholder_no_generation).length - 1).toBe(1);
    });

    it(`${shell}: a preview element plays → «Черновик» at the top-left, the subtitle stays`, () => {
      setStore(2, 'PLAYING', false);
      (store.sceneQueue as { value: unknown }).value = [{ chapterId: 'ch', sceneId: 'sc', kind: 'scene', preview: true }];
      (store.subtitleText as { value: unknown }).value = 'Текст юнита.';
      mount(desktop);
      const draft = root.querySelector('.play-media .play-draft')!;
      expect(draft).not.toBeNull();
      expect(draft.textContent).toBe(dict.play_draft);
      expect(root.querySelector('.play-media .play-subtitle')?.textContent).toBe('Текст юнита.');
      expect(root.querySelector('.play-media .play-placeholder')).toBeNull();
      (store.sceneQueue as { value: unknown }).value = [];
      (store.subtitleText as { value: unknown }).value = null;
    });

    it(`${shell}: a page in preview → its text large in the centre over the curtains`, () => {
      setStore(1, 'PLAYING', false);
      (store.sceneQueue as { value: unknown }).value = [{ chapterId: '_pages', sceneId: 'pg', kind: 'page', preview: true }];
      (store.pageCurtains as { value: unknown }).value = true;
      (store.pageText as { value: unknown }).value = 'Глава первая\nУтро';
      mount(desktop);
      expect(root.querySelector('.play-media .play-page-text')?.textContent).toBe('Глава первая\nУтро');
      expect(root.querySelector('.play-media .play-draft')).not.toBeNull();
      (store.pageCurtains as { value: unknown }).value = false;
      (store.pageText as { value: unknown }).value = null;
      (store.sceneQueue as { value: unknown }).value = [];
    });

    it(`${shell}: a ready element → no draft label`, () => {
      setStore(1, 'PLAYING', false);
      (store.sceneQueue as { value: unknown }).value = [{ chapterId: 'ch', sceneId: 'sc', kind: 'scene', preview: false }];
      mount(desktop);
      expect(root.querySelector('.play-media .play-draft')).toBeNull();
      (store.sceneQueue as { value: unknown }).value = [];
    });

    it(`${shell}: playable queue + current element not generated → badge at the top of the stage`, () => {
      setStore(2, 'SCENE_READY', true);
      mount(desktop);
      const badge = root.querySelector('.play-media .play-iu-missing')!;
      expect(badge).not.toBeNull();
      expect(badge.classList.contains('play-iu-missing--top')).toBe(true);
      expect(badge.textContent).toBe(dict.iu_not_generated);
      expect(root.querySelector('.play-media .play-placeholder')).toBeNull();
      const status = root.querySelector(desktop ? '.play-console__meta .play-status' : '.play-meta .play-status')!;
      expect(status.textContent).toBe(dict.play_ready);
    });
  }
});

// reports/2026-12-19/voice-pin-not-applied.md: Play shown again re-reads the
// queue of the book the engine holds; an empty engine is initialized instead.
describe('PlayPage mount — queue re-read', () => {
  it('the engine holds a queue → refreshQueueIfChanged(book, build); empty → ensureInitialized', () => {
    const refresh = store.refreshQueueIfChanged as ReturnType<typeof vi.fn>;
    const init = store.ensureInitialized as ReturnType<typeof vi.fn>;
    refresh.mockClear(); init.mockClear();
    setStore(2, 'PAUSED', false);
    mount();
    expect(refresh).toHaveBeenCalledWith('book-1', 'build-1');
    expect(init).not.toHaveBeenCalled();
    render(null, root);
    refresh.mockClear(); init.mockClear();
    setStore(0, 'IDLE', false);
    mount();
    expect(init).toHaveBeenCalledWith('book-1', 'build-1');
    expect(refresh).not.toHaveBeenCalled();
  });
});
