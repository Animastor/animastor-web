// @vitest-environment happy-dom
// The layout of the editor (EDITOR_LAYOUT_V2.md §2–§5, §7, §8; П1, П2, П8):
// what every button opens on the phone and on desktop, «Назад», the keyboard,
// «⋮», a page, a scene without units, a change of the width.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  desktop: false, book: null as unknown,
  post: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
  del: vi.fn(async (_p: string): Promise<unknown> => ({})),
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => h.desktop }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: () => () => {} };
});
vi.mock('../api/client', () => ({
  mediaUrl: (p: string) => `/api/v1${p}`,
  ApiError: class extends Error { constructor(public status: number, message: string, public body?: unknown) { super(message); } },
  getJson: vi.fn(async (p: string) => {
    if (p === '/book/b1') return structuredClone(h.book);
    if (p.includes('/waveform')) return { peaks: [], duration_sec: 3, peak_count: 0 };
    if (p.includes('/timings')) return { units: [], total_duration_ms: 0 };
    return {};
  }),
  postJson: h.post, postJsonLong: h.post, patchJson: vi.fn(async () => { throw new TypeError('Failed to fetch'); }), putJson: vi.fn(async () => ({ units: [] })),
  deleteJson: h.del, deleteJsonBody: h.del, postForm: vi.fn(),
}));

import { EditPage } from './EditPage';
import { PAGES_CHAPTER } from '../api/models';
import type { BookData } from '../api/models';
import { installFakeHistory } from '../app/fakeHistory';
import type { FakeHistory } from '../app/fakeHistory';
import { activateDraft, clearDraft } from '../features/editor/draftStore';
import { openFrame, resetEditorPlace } from '../features/editor/editorPlace';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { narrator, yura } from '../features/heroes/heroFixtures';
import { clearPosition, navigateTo, position } from '../state/positionStore';

const FRAMES = [['unit', 'Модуль'], ['scene', 'Сцена'], ['audio', 'Аудио'], ['chapter', 'Глава']] as const;
const BOOK = ['heroes', 'locations', 'book'] as const;
const U = 'unit:ch-0/sc-1/iu0001';
let hist: FakeHistory;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const chapter = (id: string) => (h.book as BookData).chapters!.find((x) => x.chapter_id === id)!;
/** What was created: without the snapshot the editor asks for on opening. */
const created = () => h.post.mock.calls.filter(([path]) => !path.endsWith('/snapshot'));

async function open(chapterId = 'ch-0', sceneId = 'sc-1', unitIndex = 1) {
  navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });
  return mount();
}
async function mount() {
  const { container: c, unmount } = render(<EditPage />);
  await settle();
  const places = editorPlaces(c, settle);
  return {
    c, unmount, ...places,
    rails: () => [...c.querySelectorAll<HTMLElement>('[data-rail]')].map((b) => b.dataset.rail),
    sheetTitle: () => c.querySelector('.bottom-sheet__title')?.textContent ?? null,
    inspectorTitle: () => c.querySelector('.edit-inspector__title')?.textContent ?? null,
    screen: () => c.querySelector<HTMLElement>('.book-screen')?.dataset.screen ?? null,
    browser: async (delta: number) => { history.go(delta); await settle(); },
    menu: async () => { await places.click(c.querySelector('.card-menu__button')); return [...c.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]; },
    action: (id: string) => c.querySelector<HTMLButtonElement>(`[data-action="${id}"]`),
    confirm: async () => places.click([...document.querySelectorAll('.modal button')].pop()),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.desktop = false;
  hist = installFakeHistory();
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  h.book = Object.assign(tapeBook(), { heroes: [yura, narrator], locations: { park: { name: 'Парк' } } });
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); vi.unstubAllGlobals(); });

describe('the buttons, phone', () => {
  it.each(FRAMES)('«%s» opens the sheet «%s» over the editor', async (id, title) => {
    const e = await open();
    expect(e.sheet()).toBeNull();
    await e.press(id);
    expect([e.sheetTitle(), e.inspectorTitle(), hist.index]).toEqual([title, null, 2]);
    expect(e.rail(id)!.className).toContain('action-rail__btn--active');
    await e.close();
    expect([e.sheetTitle(), hist.index, openFrame.value]).toEqual([null, 1, null]);
  });

  it('there are no tabs, no position button, no floating «+»', async () => {
    const e = await open();
    expect(e.c.querySelector('[role="tab"], .gen-posbar, .entity-add-btn, .entity-del-btn')).toBeNull();
    expect(e.c.querySelector('.edit-place')!.textContent).toContain('Модуль 2/');
  });

  it('browser «Назад»: the sheet → the editor; a jump from the sheet to a hero: card → sheet → editor', async () => {
    const e = await open();
    await e.press('audio');
    await e.browser(-1);
    expect([e.sheetTitle(), e.screen(), hist.index]).toEqual([null, null, 1]);
    await e.press('heroes');
    await e.click(e.c.querySelector('[data-entity-id="yura"]'));
    const seen: Array<string | null> = [];
    while (hist.index > 1) { await e.browser(-1); seen.push(e.screen()); }
    expect(seen).toEqual(['heroes', null]);
  });
});

describe('the buttons, desktop', () => {
  beforeEach(() => { h.desktop = true; });

  it.each(FRAMES)('«%s» shows «%s» in the inspector, without a layer in the history', async (id, title) => {
    const e = await open();
    expect(e.inspectorTitle()).toBe('Модуль');
    await e.press(id);
    expect([e.inspectorTitle(), e.sheetTitle(), hist.index]).toEqual([title, null, 1]);
  });

  it('the quick block is unfolded; its fields are not repeated in «Модуль» (П2)', async () => {
    const e = await open();
    for (const f of ['image.prompt', 'video.action', 'image.shot']) {
      expect(e.c.querySelectorAll(`[data-draft-key="${U}|${f}"]`)).toHaveLength(1);
      expect(e.c.querySelector(`.edit-inspector [data-draft-key="${U}|${f}"]`)).toBeNull();
    }
  });

  it('a page: the inspector holds its «Ещё»', async () => {
    const e = await open(PAGES_CHAPTER, 'pg-cover', 0);
    expect(e.inspectorTitle()).toBe('Ещё');
    expect(e.c.querySelector('.edit-inspector .cover-controls')).not.toBeNull();
  });
});

describe.each([['phone', false], ['desktop', true]] as const)('%s', (_name, desktop) => {
  beforeEach(() => { h.desktop = desktop; });

  it.each([['pg-cover'], ['pg-pro'], ['pg-part']])('the page %s: only the buttons of the book (П1), no «⋮»', async (id) => {
    const e = await open(PAGES_CHAPTER, id, 0);
    expect(e.rails()).toEqual([...BOOK]);
    expect(e.c.querySelector('.card-menu')).toBeNull();
    for (const kind of BOOK) { await e.press(kind); expect(e.screen()).toBe(kind); }
  });

  it('«Пересобрать титул»: under «Ещё» of the title page and in «Глава» (П1)', async () => {
    const e = await open(PAGES_CHAPTER, 'pg-pro', 0);
    if (!desktop) { expect(e.c.querySelector('.rebuild-title')).toBeNull(); await e.click(e.c.querySelector('.quick-block__more')); }
    expect(e.c.querySelectorAll('.rebuild-title')).toHaveLength(1);
  });

  it('«Глава» adds and deletes a chapter (П8)', async () => {
    const e = await open();
    await e.press('chapter');
    expect(e.action('delete-chapter')!.disabled).toBe(false);
    h.post.mockResolvedValueOnce({ chapter_id: 'ch-0', scene_id: 'sc-1', unit_id: 'iu0000' });
    await e.click(e.action('add-chapter'));
    const title = document.querySelector<HTMLInputElement>('.modal input:not([readonly])')!;
    await act(async () => { fireEvent.input(title, { target: { value: 'Новая' } }); });
    await e.confirm();
    expect(created()).toEqual([['/book/b1/chapters', expect.objectContaining({ title: 'Новая', after_chapter_id: 'ch-0' })]]);
  });

  it('the last chapter cannot be deleted', async () => {
    (h.book as BookData).chapters = [chapter('ch-0')];
    const e = await open();
    await e.press('chapter');
    expect(e.action('delete-chapter')!.disabled).toBe(true);
  });

  it('«⋮»: the unit and the scene; the only scene of a chapter stays', async () => {
    const e = await open();
    const items = await e.menu();
    expect(items.map((i) => [i.dataset.action, i.disabled])).toEqual([
      ['add-unit', false], ['delete-unit', false], ['add-scene', false], ['delete-scene', true],
    ]);
    expect(document.activeElement).toBe(items[0]);
    await act(async () => { fireEvent.keyDown(items[0], { key: 'ArrowUp' }); });
    expect(document.activeElement).toBe(items[2]); // the disabled one is skipped
    await act(async () => { fireEvent.keyDown(items[2], { key: 'Escape' }); });
    expect(e.c.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(e.c.querySelector('.card-menu__button'));
    await e.menu();
    await act(async () => { fireEvent.pointerDown(document.body); });
    expect(e.c.querySelector('[role="menu"]')).toBeNull();
    expect(position.value.unitIndex).toBe(1); // the arrows did not move the unit
  });

  it('a deleted scene leaves the neighbour, not the first scene of the book', async () => {
    const e = await open('ch-1', 'sc-2', 1);
    h.del.mockImplementationOnce(async () => { chapter('ch-1').scenes!.splice(0, 1); return {}; });
    await e.menu();
    await e.click(e.action('delete-scene'));
    await e.confirm();
    expect(h.del).toHaveBeenCalledWith('/book/b1/chapters/ch-1/scenes/sc-2');
    expect([position.value.chapterId, position.value.sceneId, position.value.unitIndex]).toEqual(['ch-1', 'sc-3', 0]);
  });

  it('a scene without units: the note, «Добавить модуль», no «Модуль» button', async () => {
    chapter('ch-0').scenes![0].units = [];
    const e = await open('ch-0', 'sc-1', 0);
    expect(e.rails()).toEqual(['scene', 'audio', 'chapter', ...BOOK]);
    expect(e.c.querySelector('.quick-empty')!.textContent).toContain('В сцене нет модулей');
    await e.click(e.c.querySelector('.quick-empty button'));
    h.post.mockResolvedValueOnce({ unit_id: 'iu0000', unit_index: 0 });
    await e.confirm();
    expect(created()[0][0]).toBe('/book/b1/chapters/ch-0/scenes/sc-1/units');
    expect(created()[0][1]).not.toHaveProperty('after_unit_id');
  });

  it('the chips of the frame stand right under the carousel, above the track and the quick block; none on a page', async () => {
    Object.assign(chapter('ch-0').scenes![0], { participants: ['narrator', 'yura'], location: { id: 'park' } });
    const e = await open();
    const chips = e.c.querySelector('.frame-chips')!;
    expect(chips.previousElementSibling!.className).toContain('edit-panel--carousel');
    expect(e.c.querySelector('.edit-quick .frame-chips')).toBeNull();
    expect([...chips.querySelectorAll<HTMLElement>('.frame-chip')].map((x) => x.dataset.hero ?? x.dataset.location)).toEqual(['yura', 'park']);
    await act(async () => { navigateTo({ chapterId: '_pages', sceneId: 'pg-cover', unitId: null, unitIndex: 0 }); });
    await settle();
    expect(e.c.querySelector('.frame-chips')).toBeNull();
  });

  it('the offer to rebuild the narration text: in «Аудио» and in «Модуль»', async () => {
    Object.assign(chapter('ch-0').scenes![0], { full_text_in_sync: false });
    const e = await open();
    for (const id of ['audio', 'unit'] as const) {
      await e.press(id);
      expect(e.c.querySelector('.full-text-notice')!.textContent).toContain('Пересобрать');
    }
  });
});

describe('a change of the width mounts the page again', () => {
  const turn = async (e: { unmount: () => void }, desktop: boolean) => { e.unmount(); await settle(); h.desktop = desktop; return mount(); };

  it('the sheet becomes the inspector and comes back; the draft is kept', async () => {
    let e = await open();
    await e.put(`${U}|audio.speaker`, 'anna');
    expect(e.sheetTitle()).toBe('Модуль');
    await e.press('scene');
    e = await turn(e, true);
    expect([e.inspectorTitle(), e.sheetTitle(), hist.index]).toEqual(['Сцена', null, 1]);
    e = await turn(e, false);
    expect([e.sheetTitle(), hist.index]).toEqual(['Сцена', 2]);
    expect(await e.value(`${U}|audio.speaker`)).toBe('anna');
  });

  it('an opened field of the quick block and its text come back too', async () => {
    let e = await open();
    await e.put(`${U}|image.prompt`, 'сад');
    e = await turn(e, true);
    e = await turn(e, false);
    expect((e.find(`${U}|image.prompt`) as HTMLTextAreaElement).value).toBe('сад');
  });

  it('the inspector nobody chose does not open a sheet', async () => {
    h.desktop = true;
    const e = await turn(await open(), false);
    expect([e.sheetTitle(), hist.index]).toEqual([null, 1]);
  });

  it('an open screen of the book stays over the chosen button', async () => {
    h.desktop = true;
    let e = await open();
    await e.press('audio');
    await e.press('locations');
    e = await turn(e, false);
    expect([e.screen(), e.sheetTitle()]).toEqual(['locations', null]);
    await e.browser(-1);
    expect([e.screen(), e.sheetTitle()]).toEqual([null, 'Аудио']);
    await e.browser(-1);
    expect([e.sheetTitle(), hist.index]).toEqual([null, 1]);
  });
});

describe('a turn of a tablet under the desktop width mounts nothing again', () => {
  const size = (width: number, height: number) => act(async () => {
    (window as unknown as { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }).happyDOM.setViewport({ width, height });
    window.dispatchEvent(new Event('resize'));
  });
  afterEach(() => size(1024, 768));

  it('the sheet, the opened field, its focus and what is typed stay', async () => {
    await size(640, 1024);
    const e = await open();
    const key = `${U}|image.prompt`;
    await e.put(key, 'сад');
    const field = e.find(key)!;
    field.focus();
    for (const [w, hh] of [[1024, 640], [640, 1024]]) {
      await size(w, hh);
      expect([e.find(key), document.activeElement, (field as HTMLTextAreaElement).value]).toEqual([field, field, 'сад']);
    }
    await e.press('scene');
    const sheet = e.sheet();
    await size(1024, 640);
    expect([e.sheet(), e.sheetTitle(), hist.index]).toEqual([sheet, 'Сцена', 2]);
  });

  it('the frame is one part, the quick block the other', async () => {
    const e = await open();
    const [frame, quick] = e.c.querySelector('.edit-preview')!.children;
    expect([...frame.children].map((x) => x.className.split(' ')[0])).toEqual(expect.arrayContaining(['edit-panel']));
    expect([frame.className, quick.className, !!frame.querySelector('.edit-carousel'), !!quick.querySelector('.quick-block')]).toEqual(['edit-preview__frame', 'edit-quick', true, true]);
  });
});

describe('the keyboard of the phone', () => {
  const view = () => Object.assign(new EventTarget(), { width: 360, height: 740, offsetTop: 0, scale: 1 });
  const resize = (v: ReturnType<typeof view>, height: number, scale = 1) => act(async () => { Object.assign(v, { height, scale }); v.dispatchEvent(new Event('resize')); });
  const withViewport = () => {
    const v = view();
    vi.stubGlobal('visualViewport', v);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 740 });
    return v;
  };

  it('hides the rail while a field is edited, and brings it back', async () => {
    const v = withViewport();
    const e = await open();
    (await e.reveal(`${U}|image.prompt`)).focus();
    await resize(v, 420);
    expect(e.rails()).toEqual([]);
    expect(document.documentElement.style.getPropertyValue('--keyboard')).toBe('320px');
    await resize(v, 740);
    expect(e.rails()).toHaveLength(7);
    expect(document.documentElement.style.getPropertyValue('--keyboard')).toBe('0px');
  });

  it('a pinch zoom, an address bar and a low window without a field are not a keyboard', async () => {
    const v = withViewport();
    const e = await open();
    await resize(v, 420);
    expect(e.rails()).toHaveLength(7);
    (await e.reveal(`${U}|image.prompt`)).focus();
    await resize(v, 370, 2);
    expect(e.rails()).toHaveLength(7);
    await resize(v, 680);
    expect(e.rails()).toHaveLength(7);
  });
});
