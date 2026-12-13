// @vitest-environment happy-dom
// The full-screen views of the whole book (EDITOR_LAYOUT_V2.md §3, §8): ways in,
// «Назад» of the app and of the browser, openHero(id), and the one draft.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  desktop: false, book: null as unknown,
  patch: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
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
  postJson: vi.fn(async () => ({})), postJsonLong: vi.fn(async () => ({})), patchJson: h.patch, putJson: vi.fn(async () => ({ units: [] })),
  deleteJson: h.del, deleteJsonBody: h.del, postForm: vi.fn(),
}));

import { EditPage } from './EditPage';
import { ApiError } from '../api/client';
import type { BookData } from '../api/models';
import { installFakeHistory } from '../app/fakeHistory';
import type { FakeHistory } from '../app/fakeHistory';
import { navigate } from '../app/router';
import { openHero } from '../features/editor/bookScreen';
import { activateDraft, clearDraft, draftCount } from '../features/editor/draftStore';
import { openFrame, resetEditorPlace } from '../features/editor/editorPlace';
import { editorPlaces } from '../features/editor/editorTestKit';
import type { Button } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { narrator, yura } from '../features/heroes/heroFixtures';
import { clearPosition, navigateTo, position } from '../state/positionStore';

const GLOBAL = 'book', HEROES = 'heroes', LOCATIONS = 'locations';
let hist: FakeHistory;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

async function open(chapterId = 'ch-0', sceneId = 'sc-1', unitIndex = 1) {
  navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });
  const { container: c, unmount } = render(<EditPage />);
  await settle();
  const q = <T extends HTMLElement = HTMLElement>(sel: string): T => {
    const el = c.querySelector<T>(sel);
    if (!el) throw new Error(`no ${sel}`);
    return el;
  };
  const click = async (el: string | Element) => { await act(async () => { fireEvent.click(typeof el === 'string' ? q(el) : el); }); await settle(); };
  const button = (text: string, root: Element | Document = c) => {
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent!.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  return {
    q, button, unmount, c,
    screen: () => c.querySelector<HTMLElement>('.book-screen')?.dataset.screen ?? null,
    title: () => q('.book-screen__title').textContent,
    ...editorPlaces(c, settle),
    tab: (id: Button) => editorPlaces(c, settle).press(id),
    entity: (id: string) => click(`.book-screen [data-entity-id="${id}"]`),
    browser: async (delta: number) => { history.go(delta); await settle(); },
    at: (key: string) => q<HTMLInputElement>(`[data-draft-key="${key}"]`),
    type: (key: string, value: string) => act(async () => { fireEvent.input(q(`[data-draft-key="${key}"]`), { target: { value } }); }),
    click,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.patch.mockImplementation(async () => ({}));
  h.desktop = false;
  hist = installFakeHistory();
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  const book = tapeBook();
  Object.assign(book, {
    heroes: [yura, narrator],
    locations: { park: { name: 'Парк', description: 'Аллеи', environment: { time: 'noon' } }, cafe: { name: 'Кафе' } },
  });
  h.book = book;
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); vi.unstubAllGlobals(); });

describe.each([['mobile', false], ['desktop', true]] as const)('ways in, %s', (_name, desktop) => {
  beforeEach(() => { h.desktop = desktop; });

  it.each([[GLOBAL, 'book', 'Книга'], [HEROES, 'heroes', 'Герои'], [LOCATIONS, 'locations', 'Локации']] as const)(
    'the button «%s» opens «%s» over the editor; «Назад» returns to the same unit and the button', async (tab, kind, title) => {
      const e = await open();
      const carousel = e.q('.edit-panel--carousel');
      await e.tab(tab);
      expect([e.screen(), e.title()]).toEqual([kind, title]);
      expect(hist.entries.map((x) => x.url)).toEqual(['/play', '/edit', '/edit']);
      expect(e.q('.edit-panel--carousel')).toBe(carousel); // the editor is not remounted
      await e.click('.book-screen__back');
      expect(e.screen()).toBeNull();
      expect([hist.index, openFrame.value, position.value.unitIndex]).toEqual([1, null, 1]);
      expect(document.activeElement).toBe(e.rail(tab));
    });

  it.each(['pg-cover', 'pg-pro', 'pg-part', 'pg-epi'])('the page %s has the three buttons', async (page) => {
    const e = await open('_pages', page, 0);
    for (const [label, kind] of [['Книга', 'book'], ['Герои', 'heroes'], ['Локации', 'locations']] as const) {
      const b = e.rail(kind)!;
      expect(b.textContent).toBe(label);
      await e.click(b);
      expect(e.screen()).toBe(kind);
      await e.click('.book-screen__back');
      expect([e.screen(), position.value.sceneId]).toEqual([null, page]);
      expect(document.activeElement).toBe(b);
    }
  });
});

describe('history', () => {
  it('the browser «Назад» closes the layer and stays in the editor; «Вперёд» opens it again', async () => {
    const e = await open();
    await e.tab(HEROES);
    await e.browser(-1);
    expect([e.screen(), hist.entries[hist.index].url]).toEqual([null, '/edit']);
    await e.browser(1);
    expect(e.screen()).toBe('heroes');
  });

  it.each([[HEROES, 'yura', 'heroes', 'hero'], [LOCATIONS, 'park', 'locations', 'location']] as const)(
    'card → list → editor (%s)', async (tab, id, list, card) => {
      const e = await open();
      await e.tab(tab);
      await e.entity(id);
      expect(e.screen()).toBe(card);
      await e.click('.book-screen__back');
      expect(e.screen()).toBe(list);
      expect((document.activeElement as HTMLElement).dataset.entityId).toBe(id);
      await e.entity(id);
      await e.browser(-1);
      expect(e.screen()).toBe(list);
      await e.browser(-1);
      expect([e.screen(), hist.index]).toEqual([null, 1]);
    });

  it('a double «Назад» is one step', async () => {
    const e = await open();
    await e.tab(HEROES);
    await e.entity('yura');
    await act(async () => { fireEvent.click(e.q('.book-screen__back')); fireEvent.click(e.q('.book-screen__back')); });
    await settle();
    expect(e.screen()).toBe('heroes');
  });

  it('openHero(id) shows the card at once; «Назад» goes straight to the editor', async () => {
    const e = await open();
    await act(async () => { openHero('yura'); });
    await settle();
    expect([e.screen(), e.title()]).toEqual(['hero', 'Юра']);
    expect(e.at('hero:yura|name').value).toBe('Юра');
    await e.click('.book-screen__back');
    expect([e.screen(), hist.index]).toEqual([null, 1]);
  });

  it('openHero(id) of an unknown hero comes back to the editor', async () => {
    const e = await open();
    await act(async () => { openHero('nobody'); });
    await settle();
    expect([e.screen(), hist.index]).toEqual([null, 1]);
  });

  it('the layer survives a change of the shell (the page is mounted again)', async () => {
    h.patch.mockRejectedValue(new TypeError('Failed to fetch'));
    let e = await open();
    await e.tab(HEROES);
    await e.entity('yura');
    await e.type('hero:yura|name', 'Георгий');
    e.unmount();
    h.desktop = true;
    e = await open();
    expect([e.screen(), e.title(), e.state()]).toEqual(['hero', 'Георгий', 'Ошибка · Не сохранено: 1']);
    await e.click('.book-screen__back');
    expect(e.screen()).toBe('heroes');
  });

  it('another section closes the layers first: «Назад» from it comes to the plain editor', async () => {
    const e = await open();
    await e.tab(HEROES);
    await e.entity('yura');
    await act(async () => { navigate('/generate'); });
    await settle();
    expect(hist.entries.map((x) => x.url)).toEqual(['/play', '/edit', '/generate']);
    expect(e.screen()).toBeNull();
  });

  it('another book closes the layer', async () => {
    const e = await open();
    await e.tab(LOCATIONS);
    await act(async () => { resetEditorPlace(); });
    await settle();
    expect([e.screen(), hist.index]).toEqual([null, 1]);
  });

  it('the arrow keys do not move the unit under the layer', async () => {
    h.desktop = true;
    const e = await open('ch-0', 'sc-1', 0);
    await e.tab(HEROES);
    await act(async () => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); });
    expect(position.value.unitIndex).toBe(0);
  });

  it('a deleted location closes its card: back to the list', async () => {
    const e = await open();
    await e.tab(LOCATIONS);
    await e.entity('cafe');
    await e.click('.book-screen .edit-card__head button');
    h.del.mockImplementationOnce(async () => { delete (h.book as BookData).locations!.cafe; return {}; });
    await e.click([...document.querySelectorAll('.modal button')].pop()!);
    expect(h.del).toHaveBeenCalledWith('/book/b1/locations/cafe');
    await settle(); // the effect runs at the end of the previous act
    expect([e.screen(), hist.index]).toEqual(['locations', 2]);
    expect([...e.c.querySelectorAll('.location-row')]).toHaveLength(1);
  });

  it.each([['from the grid', 'heroes'], ['opened directly', null]] as const)('a deleted hero closes the card once, %s', async (_how, after) => {
    const e = await open();
    if (after) { await e.tab(HEROES); await e.entity('yura'); } else { await act(async () => { openHero('yura'); }); await settle(); }
    await e.click('.hero-sheet__danger button');
    h.del.mockImplementationOnce(async () => { (h.book as { heroes: unknown[] }).heroes = [narrator]; return {}; });
    await e.click([...document.querySelectorAll('.modal button')].pop()!);
    expect([e.screen(), hist.index]).toEqual([after, after ? 2 : 1]);
  });
});

describe('one draft', () => {
  it('closing a layer saves what was typed in it; the card of a hero — when the field is left', async () => {
    const e = await open();
    await e.put('unit:ch-0/sc-1/iu0001|audio.speaker', 'anna'); await e.close(); await settle();
    expect(e.state()).toBe('Сохранено');
    await e.tab(GLOBAL);
    await e.type('book|author', 'Автор');
    expect([e.state(), h.patch.mock.calls.length]).toEqual(['Не сохранено: 1', 1]);
    await e.click('.book-screen__back');
    await e.tab(LOCATIONS); await e.entity('park');
    await e.type('location:park|description', 'Пруд');
    await e.click('.book-screen__back'); await e.click('.book-screen__back');
    await e.tab(HEROES); await e.entity('yura');
    await e.type('hero:yura|name', 'Георгий');
    expect([e.title(), e.state()]).toEqual(['Георгий', 'Не сохранено: 1']);
    await e.leave('hero:yura|name');
    expect(h.patch.mock.calls.map((c) => c[0])).toEqual([
      '/book/b1/scene/ch-0/sc-1', '/book/b1/metadata', '/book/b1/locations/park', '/book/b1/heroes/yura',
    ]);
    expect(draftCount.value).toBe(0);
    expect([e.screen(), e.state()]).toEqual(['hero', 'Сохранено']);
  });

  it('a hero changed elsewhere (409): the choice is in the card, «Оставить моё» sends it again', async () => {
    const e = await open();
    await e.tab(HEROES); await e.entity('yura');
    await e.type('hero:yura|name', 'Георгий');
    h.patch.mockImplementationOnce(async () => {
      Object.assign((h.book as { heroes: Array<Record<string, unknown>> }).heroes[0] = structuredClone(yura) as never, { rev: 'fresh', notes: 'чужое' });
      throw new (ApiError as unknown as new (s: number, m: string, b: unknown) => Error)(409, 'conflict', { error: 'rev_conflict' });
    });
    await e.leave('hero:yura|name');
    expect(e.screen()).toBe('hero');
    expect(e.q('.book-screen .save-result').textContent).toContain('Юра');
    expect(e.q('.hero-sheet .draft-conflict').textContent).toContain('Героя изменили в другом месте');
    expect(e.at('hero:yura|name').value).toBe('Георгий');
    await e.click(e.button('Оставить моё', e.q('.hero-sheet .draft-conflict')));
    expect(h.patch).toHaveBeenCalledTimes(2);
    expect(h.patch.mock.calls[1][1]).toMatchObject({ fields: { name: 'Георгий' }, if_rev: 'fresh' });
    expect(e.state()).toBe('Сохранено');
  });

  it('the unsaved list jumps between the layers and the editor, with the focus in the field', async () => {
    h.patch.mockRejectedValue(new TypeError('Failed to fetch'));
    const e = await open();
    await e.put('unit:ch-0/sc-1/iu0001|text', 'Другой'); await e.close();
    await e.tab(LOCATIONS); await e.entity('park');
    await e.type('location:park|name', 'Сад');
    await e.click('.book-screen__back'); await e.click('.book-screen__back');
    await act(async () => { openHero('yura'); }); await settle();
    const jump = async (n: number) => { await e.click('.book-screen .draft-state'); await e.click(e.c.querySelectorAll('.draft-list__field')[n]); };
    const focused = () => (document.activeElement as HTMLElement).dataset.draftKey;
    await jump(1);
    expect([e.screen(), focused(), hist.entries.length]).toEqual(['location', 'location:park|name', 3]);
    await jump(0);
    expect([e.screen(), e.sheet() !== null, focused(), hist.index]).toEqual([null, false, 'unit:ch-0/sc-1/iu0001|text', 1]);
  });

  it('a jump to a hero from a page does not move the position', async () => {
    h.patch.mockRejectedValue(new TypeError('Failed to fetch'));
    const e = await open('_pages', 'pg-cover', 0);
    await act(async () => { openHero('yura'); }); await settle();
    await e.type('hero:yura|name', 'Георгий');
    await e.click('.book-screen__back');
    await e.click('.edit-place .draft-state');
    await e.click('.draft-list__field');
    expect([e.screen(), position.value.sceneId]).toEqual(['hero', 'pg-cover']);
  });
});
