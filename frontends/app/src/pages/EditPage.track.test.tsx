// @vitest-environment happy-dom
// The audio track of the editor is read per scene, not per unit (EDITOR_LAYOUT_V2.md §2):
// a move inside the scene only moves the selection and the sound plays on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/preact';
import { useRef } from 'preact/hooks';

const h = vi.hoisted(() => ({
  book: null as unknown, wave: 'ok' as 'ok' | 'none' | 'fail',
  prepared: null as null | ((p: { bookId: string }) => void), reads: [] as string[],
  selection: null as { startMs: number; endMs: number } | null,
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => false }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: (f: typeof h.prepared) => { h.prepared = f; return () => {}; } };
});
vi.mock('../api/client', () => {
  class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
  return {
    mediaUrl: (p: string) => `/api/v1${p}`, ApiError,
    getJson: vi.fn(async (p: string) => {
      if (p === '/book/b1' || p === '/book/b2') return structuredClone(h.book);
      if (p.includes('/waveform')) {
        h.reads.push(p.split('/waveform')[0]);
        if (h.wave !== 'ok') throw new ApiError(h.wave === 'none' ? 404 : 500, h.wave);
        return { peaks: [], duration_sec: 3, peak_count: 0 };
      }
      if (p.includes('/timings')) {
        return { total_duration_ms: 3000, units: [
          { unit_id: 'iu0000', scene_order: 0, start_ms: 0, end_ms: 1000 }, { unit_id: 'iu0001', scene_order: 1, start_ms: 1000, end_ms: 3000 }] };
      }
      return {};
    }),
    postJson: vi.fn(async () => ({})), postJsonLong: vi.fn(async () => ({})), patchJson: vi.fn(async () => ({})), putJson: vi.fn(async () => ({ units: [] })),
    deleteJson: vi.fn(async () => ({})), deleteJsonBody: vi.fn(async () => ({})), postForm: vi.fn(),
  };
});

import { useEditorBook } from '../features/editor/hooks/useEditorBook';
import { useTimeline } from '../features/editor/hooks/useTimeline';
import { PAGES_CHAPTER } from '../api/models';
import { activateDraft, clearDraft } from '../features/editor/draftStore';
import { tapeBook } from '../features/editor/tapeFixture';
import { clearPosition, navigateTo, position } from '../state/positionStore';

type Track = ReturnType<typeof useTimeline>;
let track: Track;
/** The two hooks as EditPage joins them, without the screen. */
function Probe() {
  const reset = useRef(() => {});
  const book = useEditorBook(reset);
  const p = position.value;
  const pageId = p.chapterId === PAGES_CHAPTER ? p.sceneId : null;
  track = useTimeline({ ...book, pageId, page: null });
  return null;
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const go = async (chapterId: string, sceneId: string, unitIndex: number) => {
  act(() => navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex }));
  await settle();
};
/** The finished generation, until its read of the track has landed. */
const generated = async () => {
  await act(async () => { h.prepared!({ bookId: 'b1' }); });
  for (let i = 0; i < 4; i++) await settle();
};
const pause = vi.fn();

beforeEach(async () => {
  h.reads.length = 0; h.wave = 'ok'; h.book = tapeBook(); pause.mockClear();
  vi.stubGlobal('Audio', class {
    readyState = 1; duration = 3; currentTime = 0; onended = null;
    play = async () => {}; pause = pause; load() {} removeAttribute() {} addEventListener() {} removeEventListener() {}
  });
  activateDraft('b1'); clearDraft();
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 0 });
  render(<Probe />);
  await settle();
});
afterEach(() => { cleanup(); clearPosition(); vi.unstubAllGlobals(); });

describe('the track of a scene', () => {
  it('another unit of the scene: nothing is read, the sound plays on, the selection moves', async () => {
    expect(track.selection).toEqual({ startMs: 0, endMs: 1000 });
    const before = h.reads.length;
    act(() => track.togglePlayback());
    expect(track.isPlaying).toBe(true);
    await go('ch-0', 'sc-1', 1);
    expect([h.reads.length - before, track.isPlaying, pause.mock.calls.length]).toEqual([0, true, 0]);
    expect([track.visible, track.selection]).toEqual([true, { startMs: 1000, endMs: 3000 }]);
  });

  it('another scene: the sound stops, its own track is read', async () => {
    act(() => track.togglePlayback());
    const before = h.reads.length;
    const other = tapeBook().chapters!.flatMap((c) => (c.scenes ?? []).map((s) => [c.chapter_id!, s.scene_id!] as const)).find(([, s]) => s !== 'sc-1')!;
    await go(other[0], other[1], 0);
    expect([track.isPlaying, pause.mock.calls.length]).toEqual([false, 1]);
    expect(h.reads.slice(before)).toEqual([`/scene/b1/${other[0]}/${other[1]}`]);
  });

  it('a finished generation reads the track again in the same place', async () => {
    const before = h.reads.length;
    await generated();
    expect(h.reads.length - before).toBe(1);
  });

  it('a finished generation does not cut the sound: the track is read when it stops', async () => {
    act(() => track.togglePlayback());
    const before = h.reads.length;
    await generated();
    expect([h.reads.length - before, track.isPlaying, pause.mock.calls.length, track.visible]).toEqual([0, true, 0, true]);
    act(() => track.togglePlayback());
    await settle();
    expect([h.reads.length - before, track.isPlaying, track.visible]).toEqual([1, false, true]);
    // read once: the next sound and stop read nothing
    act(() => track.togglePlayback());
    act(() => track.togglePlayback());
    await settle();
    expect(h.reads.length - before).toBe(1);
  });

  it('… or at the next unit', async () => {
    act(() => track.togglePlayback());
    const before = h.reads.length;
    await generated();
    await go('ch-0', 'sc-1', 1);
    expect([h.reads.length - before, track.isPlaying, pause.mock.calls.length]).toEqual([1, false, 1]);
    expect(track.selection).toEqual({ startMs: 1000, endMs: 3000 });
  });

  it('… the old times are not written over the new narration', async () => {
    const { putJson } = await import('../api/client');
    act(() => track.togglePlayback());
    await generated();
    const before = h.reads.length;
    vi.mocked(putJson).mockClear();
    act(() => track.handleRangeChange(0, 1500));
    act(() => track.handleRangeChangeEnd());
    await settle();
    expect([vi.mocked(putJson).mock.calls.length, h.reads.length - before, track.isPlaying]).toEqual([0, 1, false]);
    expect(track.selection).toEqual({ startMs: 0, endMs: 1000 });
  });

  it('another book with the same ids: the sound stops at once', async () => {
    const { bookId } = await import('../state/generateStore');
    act(() => track.togglePlayback());
    await act(async () => { bookId.value = 'b2'; });
    for (let i = 0; i < 4; i++) await settle();
    expect(track.isPlaying).toBe(false);
    await act(async () => { bookId.value = 'b1'; });
  });

  it('a failed read is tried again at the next unit; «no narration yet» is an answer', async () => {
    h.wave = 'fail';
    await generated();
    expect(track.visible).toBe(false);
    let before = h.reads.length;
    h.wave = 'none';
    await go('ch-0', 'sc-1', 1);
    expect([h.reads.length - before, track.missing]).toEqual([1, true]);
    before = h.reads.length;
    await go('ch-0', 'sc-1', 0);
    expect([h.reads.length - before, track.missing]).toEqual([0, true]);
  });
});
