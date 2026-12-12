// @vitest-environment happy-dom
// The editor screen over the one draft (EDITOR_LAYOUT_V2.md §6): one «Сохранить»
// for every tab, the unsaved list, a remount, and the timeline left alone.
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
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: (fn: (p: unknown) => void) => { h.prepared.push(fn); return () => {}; } };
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
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftCount } from '../features/editor/draftStore';
import { editorTab, resetEditorPlace } from '../features/editor/editorPlace';

const URL = '/book/b1/scene/ch-0/sc-1';
const CHAPTER = 1, SCENE = 2, AUDIO = 3, UNIT = 4, LOCATIONS = 6;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function open() {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
  const { container: c, unmount } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.edit-tabs')).toBeTruthy());
  await settle();
  const back = async () => { while (c.querySelector('.book-screen')) { await act(async () => { fireEvent.click(c.querySelector('.book-screen__back')!); }); await settle(); } };
  const tab = async (i: number) => { await back(); await act(async () => { fireEvent.click(c.querySelectorAll('.edit-tabs__item')[i]); }); await settle(); };
  const location = (id: string) => act(async () => { fireEvent.click(c.querySelector(`.location-row[data-entity-id="${id}"]`)!); });
  const field = (value: string) => [...c.querySelectorAll<HTMLInputElement>('input, textarea')].find((e) => e.value === value);
  const type = (from: string, to: string) => act(async () => {
    const el = field(from);
    if (!el) throw new Error(`no field with «${from}»`);
    fireEvent.input(el, { target: { value: to } });
  });
  const save = async () => { await act(async () => { fireEvent.click(c.querySelector('.edit-save')!); }); await settle(); };
  const state = () => c.querySelector('.edit-header__state')!.textContent;
  return { c, tab, location, type, save, state, field, unmount };
}

beforeEach(() => {
  vi.clearAllMocks();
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

describe('EditPage — one Save for the whole draft', () => {
  it('one click sends every tab: a request per target, changed fields only, one GET /book after them', async () => {
    const e = await open();
    expect(e.state()).toBe('Сохранено');
    await e.tab(LOCATIONS); await e.location('park'); await e.type('Аллеи', 'Пруд');
    await e.tab(AUDIO); await e.type('Правка руками', 'Новый текст');
    await e.tab(SCENE); await e.type('Утро', 'Вечер'); await e.type('a hat', 'no hat');
    await e.tab(UNIT); await e.type('wide', 'close');
    await e.tab(CHAPTER); await e.type('Пролог', 'Начало');
    expect(e.state()).toBe('Не сохранено: 6');
    h.gets = [];
    await e.save();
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

  it('the edits survive units, tabs and a remount; typed back — nothing is unsaved', async () => {
    const e = await open();
    await e.type('wide', 'close');
    await act(async () => { navigateTo({ unitIndex: 0 }); });
    await settle();
    expect(e.field('close')).toBeUndefined();
    await act(async () => { navigateTo({ unitIndex: 1 }); });
    await settle();
    expect(e.field('close')).toBeTruthy();
    await e.tab(LOCATIONS);
    e.unmount();
    const again = await open();
    expect(bookScreen.value).toEqual({ kind: 'locations' });
    await again.tab(UNIT);
    await again.type('close', 'wide');
    expect(again.state()).toBe('Сохранено');
    expect(h.patch).not.toHaveBeenCalled();
  });

  it('the timeline is not reloaded by Save, but is by a finished generation', async () => {
    const e = await open();
    const waves = () => h.gets.filter((p) => p.includes('/waveform')).length;
    const before = waves();
    expect(before).toBeGreaterThan(0);
    await e.type('text 1', 'Другой');
    await e.save();
    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(waves()).toBe(before);
    await act(async () => { h.prepared[h.prepared.length - 1]({ bookId: 'b1' }); });
    await settle();
    expect(waves()).toBe(before + 1);
  });

  it('a tap on «Не сохранено: N» lists target → field and opens the place', async () => {
    const e = await open();
    await e.type('wide', 'close');
    await e.tab(LOCATIONS); await e.location('cafe'); await e.type('Кафе', 'Чайная');
    await act(async () => { fireEvent.click(e.c.querySelector('.edit-header__state')!); });
    expect([...e.c.querySelectorAll('.draft-list__title')].map((x) => x.textContent)).toEqual(['Пролог · Утро · Модуль 2', 'Локация · Кафе']);
    await act(async () => { navigateTo({ chapterId: 'ch-1', sceneId: 'sc-2', unitIndex: 0 }); });
    await settle();
    await act(async () => { fireEvent.click(e.c.querySelector('.draft-list__field')!); });
    await settle();
    expect(position.value).toMatchObject({ chapterId: 'ch-0', sceneId: 'sc-1', unitIndex: 1 });
    expect(editorTab.value).toBe(UNIT);
    expect((document.activeElement as HTMLElement).dataset.draftKey).toBe('unit:ch-0/sc-1/iu0001|image.shot');
  });

  it('a check that fails sends nothing and opens the field', async () => {
    const e = await open();
    await e.type('wide', 'close');
    await e.tab(CHAPTER); await e.type('Пролог', ' ');
    await e.tab(UNIT);
    await e.save();
    expect(h.patch).not.toHaveBeenCalled();
    expect(editorTab.value).toBe(CHAPTER);
    expect(e.c.querySelector('.save-result')!.textContent).toContain('название главы не может быть пустым');
    expect(e.state()).toBe('Ошибка · Не сохранено: 2');
  });

  it('a look block without a hero id stays in the draft and asks for the hero', async () => {
    const e = await open();
    await e.tab(SCENE);
    const free = () => [...e.c.querySelectorAll('.edit-card--override')].pop()!;
    await act(async () => { fireEvent.input(free().querySelector('textarea')!, { target: { value: 'pale' } }); });
    await e.save();
    expect(h.patch).not.toHaveBeenCalled();
    expect(e.c.querySelector('.save-result')!.textContent).toContain('укажите id персонажа');
    for (const id of ['y', 'yu', 'yur', 'yura']) {
      await act(async () => { fireEvent.input(free().querySelector('input')!, { target: { value: id } }); });
    }
    expect(draftCount.value).toBe(1);
    await e.save();
    expect(h.patch.mock.calls).toEqual([[URL, { fields: { 'look_patch.yura.appearance': 'pale' } }]]);
  });

  it('deleting an element says that its edits go too, and drops them', async () => {
    const e = await open();
    await e.type('wide', 'close');
    await e.tab(LOCATIONS); await e.location('cafe'); await e.type('Кафе', 'Чайная');
    await e.tab(UNIT);
    await act(async () => { fireEvent.click(e.c.querySelector('.edit-section__delete button')!); });
    const modal = document.querySelector('.modal')!;
    expect(modal.textContent).toContain('Несохранённые правки в нём тоже пропадут: 1.');
    await act(async () => { fireEvent.click([...modal.querySelectorAll('button')].pop()!); });
    await settle();
    expect(deleteJson).toHaveBeenCalled();
    expect(draftCount.value).toBe(1);
  });
});
