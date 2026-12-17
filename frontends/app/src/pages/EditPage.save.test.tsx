// @vitest-environment happy-dom
// The editor screen over the one draft (EDITOR_LAYOUT_V2.md §6): one save for
// every place, the unsaved list, a remount, and the timeline left alone. What
// starts a save — EditPage.autosave.test.tsx.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  book: null as unknown, gets: [] as string[], prepared: [] as Array<(p: unknown) => void>,
  patch: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => false }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: (fn: (p: unknown) => void) => { h.prepared.push(fn); return () => { h.prepared = h.prepared.filter((f) => f !== fn); }; } };
});
vi.mock('../api/client', () => ({
  mediaUrl: (p: string) => `/api/v1${p}`,
  ApiError: class extends Error {},
  getJson: vi.fn(async (p: string) => {
    h.gets.push(p);
    if (p === '/book/b1') return structuredClone(h.book);
    if (p.includes('/waveform')) return { peaks: [], duration_sec: 3, peak_count: 0 };
    if (p.includes('/timings')) return { units: [{ unit_id: 'iu0000', scene_order: 0, start_ms: 0, end_ms: 1000 }], total_duration_ms: 0 };
    return {};
  }),
  postJson: vi.fn(async () => ({})), patchJson: h.patch, putJson: vi.fn(async () => ({ units: [] })), deleteJson: vi.fn(async () => ({})), postForm: vi.fn(),
}));

import { EditPage } from './EditPage';
import { installFakeHistory } from '../app/fakeHistory';
import { bookScreen } from '../features/editor/bookScreen';
import { deleteJson } from '../api/client';
import { clearPosition, navigateTo, position } from '../state/positionStore';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftCount, setField } from '../features/editor/draftStore';
import { openFrame, resetEditorPlace } from '../features/editor/editorPlace';

const URL = '/book/b1/scene/ch-0/sc-1';
const UNIT = 'unit:ch-0/sc-1/iu0001', SCENE = 'scene:ch-0/sc-1', CHAPTER = 'chapter:ch-0';
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function open() {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
  const { container: c, unmount } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.quick-block')).toBeTruthy());
  await settle();
  const places = editorPlaces(c, settle);
  return { c, ...places, unmount };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.patch.mockImplementation(async () => ({}));
  h.gets = [];
  installFakeHistory();
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  const book = tapeBook();
  const ch = book.chapters!.find((x) => x.chapter_id === 'ch-0')!;
  ch.title = 'Пролог';
  Object.assign(ch.scenes![0], {
    scene_title: 'Утро', type: 'narration', style: 'oil', participants: ['anna', 'yura'],
    location: { id: 'park', environment: { time: 'day' } }, audio: { voice: 'narrator', full_text: 'Правка руками' },
    look_patch: { anna: { clothes: 'a hat' } },
  });
  Object.assign(ch.scenes![0].units![1], { image: { shot: 'wide', prompt: 'a park' } });
  book.locations = { park: { name: 'Парк', description: 'Аллеи', environment: { time: 'noon' } }, cafe: { name: 'Кафе' } };
  h.book = book;
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); vi.unstubAllGlobals(); });

describe('EditPage — one save for the whole draft', () => {
  it('one save sends every place: a request per target, changed fields only, one GET /book after them', async () => {
    const e = await open();
    expect(e.state()).toBe('Сохранено');
    // Without a trigger in between: closing a place would save its part alone.
    act(() => {
      setField('location:park', 'description', 'Пруд', 'Аллеи');
      setField(SCENE, 'audio.full_text', 'Новый текст', 'Правка руками');
      setField(SCENE, 'scene_title', 'Вечер', 'Утро'); setField(SCENE, 'look_patch.anna.clothes', 'no hat', 'a hat');
      setField(UNIT, 'image.shot', 'close', 'wide');
      setField(CHAPTER, 'title', 'Начало', 'Пролог');
    });
    expect(e.state()).toBe('Не сохранено: 6');
    h.gets = [];
    await e.ctrlS();
    expect(h.patch.mock.calls).toEqual([
      [URL, { fields: {}, title: 'Начало' }],
      [URL, { unit_id: 'iu0001', fields: { 'image.shot': 'close' } }],
      [URL, { fields: { 'audio.full_text': 'Новый текст', scene_title: 'Вечер', 'look_patch.anna.clothes': 'no hat' } }],
      ['/book/b1/locations/park', { fields: { description: 'Пруд' } }],
    ]);
    expect(h.gets.filter((p) => p === '/book/b1')).toHaveLength(1);
    expect(h.gets.filter((p) => p.includes('/waveform'))).toEqual([]);
    expect(e.state()).toBe('Сохранено');
  });

  it('edits that cannot be saved survive units, places and a remount; typed back — nothing is unsaved', async () => {
    h.patch.mockRejectedValue(new TypeError('Failed to fetch'));
    const e = await open();
    await e.put(`${UNIT}|image.prompt`, 'a pond');
    await act(async () => { navigateTo({ unitIndex: 0 }); });
    await settle();
    expect(e.find(`${UNIT}|image.prompt`)).toBeUndefined();
    await act(async () => { navigateTo({ unitIndex: 1 }); });
    await settle();
    expect(await e.value(`${UNIT}|image.prompt`)).toBe('a pond');
    await e.press('locations');
    e.unmount();
    const again = await open();
    expect(bookScreen.value).toEqual({ kind: 'locations' });
    await again.close();
    await again.put(`${UNIT}|image.prompt`, 'a park');
    expect(again.state()).toBe('Сохранено');
  });

  it('the timeline is not reloaded by a save, but is by a finished generation', async () => {
    const e = await open();
    const waves = () => h.gets.filter((p) => p.includes('/waveform')).length;
    const before = waves();
    expect(before).toBeGreaterThan(0);
    await e.put(`${UNIT}|text`, 'Другой');
    await e.leave(`${UNIT}|text`);
    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(waves()).toBe(before);
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1' })); });
    await settle();
    expect(waves()).toBe(before + 1);
  });

  it('a tap on «Не сохранено: N» lists target → field and opens the place', async () => {
    h.patch.mockRejectedValue(new TypeError('Failed to fetch'));
    const e = await open();
    await e.put(`${UNIT}|image.shot`, 'close');
    await e.put('location:cafe|name', 'Чайная');
    await act(async () => { fireEvent.click(e.c.querySelector('.draft-state')!); });
    expect([...e.c.querySelectorAll('.draft-list__title')].map((x) => x.textContent)).toEqual(['Пролог · Утро · Модуль 2', 'Локация · Кафе']);
    await act(async () => { navigateTo({ chapterId: 'ch-1', sceneId: 'sc-2', unitIndex: 0 }); });
    await settle();
    await act(async () => { fireEvent.click(e.c.querySelector('.draft-list__field')!); });
    await settle();
    expect(position.value).toMatchObject({ chapterId: 'ch-0', sceneId: 'sc-1', unitIndex: 1 });
    expect([openFrame.value, e.sheet(), bookScreen.value]).toEqual([null, null, null]);
    expect((document.activeElement as HTMLElement).dataset.draftKey).toBe(`${UNIT}|image.shot`);
  });

  it('Ctrl/Cmd+S opens the field that was held back; the rest is sent', async () => {
    const e = await open();
    act(() => { setField(UNIT, 'image.shot', 'close', 'wide'); setField(CHAPTER, 'title', ' ', 'Пролог'); });
    await e.ctrlS();
    expect(h.patch.mock.calls).toEqual([[URL, { unit_id: 'iu0001', fields: { 'image.shot': 'close' } }]]);
    expect(e.sheet()!.querySelector('.bottom-sheet__title')!.textContent).toBe('Глава');
    expect((document.activeElement as HTMLElement).dataset.draftKey).toBe(`${CHAPTER}|title`);
    expect(e.c.querySelector('.save-result')!.textContent).toContain('название главы не может быть пустым');
    expect(e.state()).toBe('Ошибка · Не сохранено: 1');
  });

  it('a look block without a hero id stays in the draft and asks for the hero', async () => {
    const e = await open();
    await e.press('scene');
    const free = () => [...e.c.querySelectorAll('.edit-card--override')].pop()!;
    await act(async () => { fireEvent.input(free().querySelector('textarea')!, { target: { value: 'pale' } }); });
    await e.leave();
    expect(h.patch).not.toHaveBeenCalled();
    expect(e.c.querySelector('.save-result')!.textContent).toContain('укажите id персонажа');
    for (const id of ['y', 'yu', 'yur', 'yura']) {
      await act(async () => { fireEvent.input(free().querySelector('input')!, { target: { value: id } }); });
    }
    expect(draftCount.value).toBe(1);
    await e.leave();
    expect(h.patch.mock.calls).toEqual([[URL, { fields: { 'look_patch.yura.appearance': 'pale' } }]]);
  });

  it('deleting an element says that its edits go too, and drops them', async () => {
    const e = await open();
    act(() => { setField(UNIT, 'image.shot', 'close', 'wide'); setField('location:cafe', 'name', 'Чайная', 'Кафе'); });
    await e.click(e.c.querySelector('.card-menu__button'));
    await e.click(e.c.querySelector('[data-action="delete-unit"]'));
    const modal = document.querySelector('.modal')!;
    expect(modal.textContent).toContain('Несохранённые правки в нём тоже пропадут: 1.');
    await act(async () => { fireEvent.click([...modal.querySelectorAll('button')].pop()!); });
    await settle();
    expect(deleteJson).toHaveBeenCalled();
    expect(draftCount.value).toBe(1);
  });
});
