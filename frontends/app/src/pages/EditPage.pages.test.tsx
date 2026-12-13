// @vitest-environment happy-dom
// The editor walks one tape (VBOOK_V5_API.md «Лента редактора»): a page is a
// carousel card with its own picture, the quick block and the buttons of the book.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

const h = vi.hoisted(() => ({ desktop: false, book: null as unknown, gets: [] as string[], seek: vi.fn(async () => {}), patchPage: vi.fn() }));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => h.desktop }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: h.seek, invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: () => () => {} };
});
vi.mock('../api/client', () => ({
  mediaUrl: (p: string) => `/api/v1${p}`,
  getJson: vi.fn(async (p: string) => {
    h.gets.push(p);
    if (p === '/book/b1') return structuredClone(h.book);
    if (p.includes('/waveform')) return { peaks: [], duration_sec: 3, peak_count: 0 };
    if (p.includes('/timings')) return { units: [{ unit_id: 'iu0000', scene_order: 0, start_ms: 0, end_ms: 1000 }], total_duration_ms: 1000 };
    return {};
  }),
  postJson: vi.fn(async () => ({})), patchJson: vi.fn(async () => ({})), putJson: vi.fn(async () => ({ units: [] })), deleteJson: vi.fn(async () => ({})),
}));
vi.mock('../api/vbookApi', () => ({ patchPage: h.patchPage, addCover: vi.fn(), deleteCover: vi.fn(), rebuildTitlePage: vi.fn() }));

import { EditPage } from './EditPage';
import { clearPosition, navigateTo, position } from '../state/positionStore';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';

const rail = (c: Element) => [...c.querySelectorAll<HTMLElement>('[data-rail]')].map((b) => b.dataset.rail);
const card = (c: Element, kind: string) => c.querySelector(`.edit-unit-card--${kind}`) as HTMLElement;
const at = (chapterId: string, sceneId: string, unitIndex = 0) => navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });

async function open(chapterId: string, sceneId: string, unitIndex = 0) {
  at(chapterId, sceneId, unitIndex);
  const r = render(<EditPage />);
  await waitFor(() => expect(r.container.querySelector('[data-tape-key]')).toBeTruthy());
  return r.container;
}

beforeEach(() => {
  vi.clearAllMocks(); activateDraft('b1'); clearDraft(); resetEditorPlace(); h.desktop = false; h.book = tapeBook(); h.gets = [];
  h.patchPage.mockResolvedValue({ saved: true, dirty_scenes: 0 });
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); });

describe('EditPage on a page position', () => {
  it('shows the carousel with the page picture of scene-media and the quick block; the buttons of the book, none of the frame', async () => {
    const c = await open('_pages', 'pg-pro');
    expect(card(c, 'current').querySelector('img')!.getAttribute('src')).toBe('/api/v1/scene/b1/_pages/pg-pro/image?build_id=build_b1');
    expect(card(c, 'current').querySelector('.edit-unit-card__label')!.textContent).toBe('Титул: Пролог');
    expect(card(c, 'current').querySelector('.edit-unit-card__kind')!.textContent).toBe('Титул главы');
    expect(card(c, 'current').querySelector('.edit-unit-card__paper')).toBeNull();
    expect(card(c, 'prev').dataset.tapeKey).toBe('_pages:pg-cover');
    expect(card(c, 'next').dataset.tapeKey).toBe('ch-0:sc-1:0');
    expect(c.querySelector('.quick-block[data-page-id="pg-pro"]')).toBeTruthy();
    expect(rail(c)).toEqual(['heroes', 'locations', 'book']);
    expect(c.textContent).not.toContain('Пересобрать титул');
    await editorPlaces(c).click(c.querySelector('.quick-block__more'));
    expect(c.textContent).toContain('Пересобрать титул');
    expect(c.querySelector('.edit-bottom .edit-save')).toBeTruthy();
  });

  it('«Не сгенерировано» when the page has no picture; the zoom opens the same file', async () => {
    const c = await open('_pages', 'pg-cover');
    fireEvent.click(card(c, 'current'));
    expect(c.querySelector('.zoom__img')!.getAttribute('src')).toBe('/api/v1/scene/b1/_pages/pg-cover/image?build_id=build_b1');
    expect(c.querySelector('.zoom__label')!.textContent).toBe('Обложка');
    fireEvent.error(card(c, 'current').querySelector('img')!);
    expect(card(c, 'current').querySelector('.edit-unit-card__label')!.textContent).toBe('Не сгенерировано');
    expect(card(c, 'current').querySelector('.edit-unit-card__kind')!.textContent).toBe('Обложка');
  });

  it('crosses page → scene → page and seeks the player by the media pair', async () => {
    const c = await open('_pages', 'pg-pro');
    await act(async () => { fireEvent.click(card(c, 'next')); });
    expect(position.value).toMatchObject({ chapterId: 'ch-0', sceneId: 'sc-1', unitIndex: 0 });
    expect(h.seek).toHaveBeenLastCalledWith('ch-0', 'sc-1', 0, 'iu0000');
    await waitFor(() => expect(rail(c)).toEqual(['unit', 'scene', 'audio', 'chapter', 'heroes', 'locations', 'book']));
    await act(async () => { fireEvent.click(card(c, 'prev')); });
    expect(position.value).toMatchObject({ chapterId: '_pages', sceneId: 'pg-pro', unitId: null, unitIndex: 0 });
    expect(h.seek).toHaveBeenLastCalledWith('_pages', 'pg-pro', 0, null);
    expect(c.querySelector('[data-page-id="pg-pro"]')).toBeTruthy();
  });

  it('timeline: the page narration without timing handles; hidden for a page without audio', async () => {
    const c = await open('_pages', 'pg-part');
    await waitFor(() => expect(c.querySelector('.edit-timeline')).toBeTruthy());
    expect(h.gets.some((p) => p.startsWith('/scene/b1/_pages/pg-part/waveform'))).toBe(true);
    expect(h.gets.some((p) => p.includes('/timings'))).toBe(false);
    expect(c.querySelectorAll('.edit-timeline__btn').length).toBe(1);
    h.gets = [];
    await act(async () => { fireEvent.click(card(c, 'next')); });
    await waitFor(() => expect(h.gets).toContain('/book/b1'));
    expect(position.value.sceneId).toBe('pg-epi');
    expect(c.querySelector('.edit-timeline')).toBeNull();
    expect(h.gets.some((p) => p.includes('pg-epi/waveform'))).toBe(false);
  });

  it('opens on the first element of playback_order when nothing is selected', async () => {
    render(<EditPage />);
    await waitFor(() => expect(position.value).toMatchObject({ chapterId: '_pages', sceneId: 'pg-cover' }));
  });
});

// The card of a page: a picture, or the page text on paper — the type badge is
// on every page card, the status badge stays (VBOOK_V5_API.md §8).
describe('page cards', () => {
  it('without a picture the card shows the page text on paper, the status and the kind', async () => {
    const c = await open('_pages', 'pg-pro');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.error(card(c, 'current').querySelector('img')!);
    const current = card(c, 'current');
    const paper = current.querySelector('.edit-unit-card__paper')!;
    expect(paper.textContent).toBe('Титул: Пролог');
    expect(paper.className).not.toContain('--cover');
    expect(current.querySelector('.edit-unit-card__label')!.textContent).toBe('Не сгенерировано');
    expect(current.querySelector('.edit-unit-card__kind')!.textContent).toBe('Титул главы');
  });

  it('the cover card keeps its text and puts its first line larger', async () => {
    h.book = tapeBook();
    const book = h.book as ReturnType<typeof tapeBook>;
    book.book!.cover!.text = 'Повесть о дальней дороге\nИван Петров';
    const c = await open('_pages', 'pg-cover');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    fireEvent.error(card(c, 'current').querySelector('img')!);
    const current = card(c, 'current');
    const paper = current.querySelector('.edit-unit-card__paper')!;
    expect(paper.className).toContain('--cover');
    expect(paper.querySelector('.edit-unit-card__paper-first')!.textContent).toBe('Повесть о дальней дороге');
    expect(paper.querySelector('.edit-unit-card__paper-text')!.textContent).toBe('Иван Петров');
    expect(current.querySelector('.edit-unit-card__label')!.textContent).toBe('Не сгенерировано');
  });

  it('the type badge names every page kind; an unknown kind is «Страница»', async () => {
    const kinds: Array<[string, string]> = [
      ['pg-cover', 'Обложка'], ['pg-pro', 'Титул главы'], ['pg-part', 'Титул части'], ['pg-epi', 'Эпиграф'],
    ];
    for (const [pageId, label] of kinds) {
      const c = await open('_pages', pageId);
      expect(card(c, 'current').querySelector('.edit-unit-card__kind')!.textContent).toBe(label);
      cleanup();
      clearPosition();
    }
    h.book = tapeBook();
    (h.book as ReturnType<typeof tapeBook>).playback_order!.forEach((o) => {
      if (o.gen_scene_id === 'pg-epi') o.page_kind = 'preface' as never;
    });
    const c = await open('_pages', 'pg-epi');
    expect(card(c, 'current').querySelector('.edit-unit-card__kind')!.textContent).toBe('Страница');
  });
});

describe('EditPage desktop', () => {
  it('the rail is the scene with the pages before it; a thumb jumps', async () => {
    h.desktop = true;
    const c = await open('ch-1', 'sc-2', 1);
    const thumbs = [...c.querySelectorAll('.edit-stage__thumb')] as HTMLElement[];
    expect(thumbs.map((b) => b.getAttribute('aria-label'))).toEqual(
      ['Титул: ЧАСТЬ ПЕРВАЯ', 'Эпиграф: ЧАСТЬ ПЕРВАЯ', 'Титул: Глава первая', 'Модуль 1', 'Модуль 2']);
    expect(thumbs[4].dataset.active).toBe('true');
    await act(async () => { fireEvent.click(thumbs[1]); });
    expect(h.seek).toHaveBeenLastCalledWith('_pages', 'pg-epi', 0, null);
  });

  it('leaving a page with unsaved edits asks nothing; they wait in the draft and one Save sends them', async () => {
    h.desktop = true;
    const c = await open('_pages', 'pg-pro');
    await waitFor(() => expect(c.querySelector('.quick-block--page')).toBeTruthy());
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    await act(async () => { fireEvent.input(c.querySelector('.quick-block--page textarea')!, { target: { value: 'Новый титул' } }); });
    expect(c.querySelector('.edit-header__state')!.textContent).toBe('Не сохранено: 1');
    await act(async () => { fireEvent.keyDown(window.document.body, { key: 'ArrowRight' }); });
    expect(position.value.sceneId).toBe('sc-1');
    expect(c.querySelector('.modal')).toBeNull();
    await act(async () => {
      fireEvent.keyDown(window, { code: 'KeyS', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(h.patchPage.mock.calls).toEqual([['b1', 'pg-pro', { text: 'Новый титул' }]]);
  });
});
