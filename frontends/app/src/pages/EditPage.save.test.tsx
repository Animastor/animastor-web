// @vitest-environment happy-dom
// The request bodies of the editor's Save: only the changed fields of the
// active tab, unit_id on the Unit tab only (features/editor/sceneSave).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

const h = vi.hoisted(() => ({ book: null as unknown, patch: vi.fn(async (_p: string, _b: unknown) => ({})) }));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => false }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: () => () => {} };
});
vi.mock('../api/client', () => ({
  mediaUrl: (p: string) => `/api/v1${p}`,
  getJson: vi.fn(async (p: string) => {
    if (p === '/book/b1') return structuredClone(h.book);
    if (p.includes('/waveform')) return { peaks: [], duration_sec: 3, peak_count: 0 };
    if (p.includes('/timings')) return { units: [], total_duration_ms: 0 };
    return {};
  }),
  postJson: vi.fn(async () => ({})), patchJson: h.patch, putJson: vi.fn(async () => ({ units: [] })), deleteJson: vi.fn(async () => ({})),
}));

import { EditPage } from './EditPage';
import { clearPosition, navigateTo } from '../state/positionStore';
import { tapeBook } from '../features/editor/tapeFixture';

const URL = '/book/b1/scene/ch-0/sc-1';
const CHAPTER = 1, SCENE = 2, AUDIO = 3, UNIT = 4;

async function open() {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
  const { container: c } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.edit-tabs')).toBeTruthy());
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  const tab = (i: number) => act(async () => { fireEvent.click(c.querySelectorAll('.edit-tabs__item')[i]); });
  const type = (from: string, to: string) => act(async () => {
    const el = [...c.querySelectorAll<HTMLInputElement>('input, textarea')].find((e) => e.value === from);
    if (!el) throw new Error(`no field with «${from}»`);
    fireEvent.input(el, { target: { value: to } });
  });
  const save = () => act(async () => {
    fireEvent.click(c.querySelector('.edit-bottom button')!);
    await new Promise((r) => setTimeout(r, 20));
  });
  return { c, tab, type, save };
}

beforeEach(() => {
  vi.clearAllMocks();
  const book = tapeBook();
  const ch = book.chapters!.find((x) => x.chapter_id === 'ch-0')!;
  ch.title = 'Пролог';
  Object.assign(ch.scenes![0], {
    scene_title: 'Утро', type: 'narration', style: 'oil', participants: ['anna', 'yura'],
    location: { id: 'park', environment: { time: 'day' } }, audio: { voice: 'narrator', full_text: 'Правка руками' },
  });
  Object.assign(ch.scenes![0].units![1], { image: { shot: 'wide', prompt: 'a park' } });
  h.book = book;
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); });

describe('EditPage save bodies', () => {
  it('nothing changed → no PATCH from any tab', async () => {
    const e = await open();
    for (const i of [CHAPTER, SCENE, AUDIO, UNIT]) { await e.tab(i); await e.save(); }
    expect(h.patch).not.toHaveBeenCalled();
  });

  it('each tab sends its own change only', async () => {
    const e = await open();
    await e.tab(SCENE); await e.type('Утро', 'Вечер');
    await e.tab(AUDIO); await e.type('Правка руками', 'Новый текст');
    await e.tab(UNIT); await e.type('wide', 'close');
    await e.save();
    expect(h.patch.mock.calls).toEqual([[URL, { unit_id: 'iu0001', fields: { 'image.shot': 'close' } }]]);
    h.patch.mockClear();
    await e.tab(SCENE); await e.save();
    expect(h.patch.mock.calls).toEqual([[URL, { fields: { scene_title: 'Вечер' } }]]);
    h.patch.mockClear();
    await e.tab(AUDIO); await e.save();
    expect(h.patch.mock.calls).toEqual([[URL, { fields: { 'audio.full_text': 'Новый текст' } }]]);
  });

  it('the chapter tab sends the title', async () => {
    const e = await open();
    await e.tab(CHAPTER); await e.type('Пролог', 'Начало'); await e.save();
    expect(h.patch.mock.calls).toEqual([[URL, { fields: {}, title: 'Начало' }]]);
  });

  it('a failed save keeps the change for the next one; a saved one is not repeated', async () => {
    const e = await open();
    await e.tab(UNIT); await e.type('text 1', 'Другой');
    h.patch.mockRejectedValueOnce(new Error('500'));
    await e.save();
    const ch = (h.book as ReturnType<typeof tapeBook>).chapters!.find((x) => x.chapter_id === 'ch-0')!;
    ch.scenes![0].units![1].text = 'Другой';
    await e.save();
    await e.save();
    expect(h.patch.mock.calls).toEqual(Array(2).fill([URL, { unit_id: 'iu0001', fields: { text: 'Другой' } }]));
  });
});
