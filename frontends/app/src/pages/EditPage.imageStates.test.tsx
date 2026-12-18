// @vitest-environment happy-dom
// Outdated pictures in the carousel, the stage, the rail and the zoom:
// GET /book/:id/image-states (VBOOK_V5_API.md §4.6, EDITOR_LAYOUT_V2.md §7.5).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

type Unit = { state: string; version: string | null; reason?: string };
const h = vi.hoisted(() => ({
  desktop: false, book: null as unknown, gets: [] as string[], writes: [] as string[], prepared: [] as Array<(p: unknown) => void>,
  states: {} as Record<string, unknown>, fail: null as unknown, hold: null as Promise<void> | null,
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => h.desktop }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return {
    bookId: signal('b1'), buildId: signal('build_b1'),
    onPlaybackPrepared: (fn: (p: unknown) => void) => { h.prepared.push(fn); return () => { h.prepared = h.prepared.filter((f) => f !== fn); }; },
  };
});
vi.mock('../api/client', () => {
  const write = (method: string) => vi.fn(async (p: string) => { h.writes.push(`${method} ${p}`); return {}; });
  return {
    mediaUrl: (p: string) => `/api/v1${p}`,
    getJson: vi.fn(async (p: string) => {
      h.gets.push(p);
      if (p === '/book/b1') return structuredClone(h.book);
      if (p === '/book/b1/image-states') {
        const answer = structuredClone(h.states);
        if (h.hold) await h.hold;
        if (h.fail) throw h.fail;
        return answer;
      }
      return {};
    }),
    postJson: write('POST'), patchJson: write('PATCH'), putJson: write('PUT'), deleteJson: write('DELETE'),
  };
});
vi.mock('../api/vbookApi', () => ({ patchPage: vi.fn(), addCover: vi.fn(), deleteCover: vi.fn(), rebuildTitlePage: vi.fn() }));
vi.mock('../features/editor/BookScreenLayer', () => ({ BookScreenLayer: () => <div class="book-screen" /> }));

import { EditPage } from './EditPage';
import { backFromBookScreen, openBookScreen } from '../features/editor/bookScreen';
import { activateDraft, clearDraft } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';
import { tapeBook } from '../features/editor/tapeFixture';
import { clearPosition, navigateTo } from '../state/positionStore';
import { imageProfileFixture as fx } from '../features/heroes/outfitFixtures';
import { emitExternal, emitLocal } from '../state/resourceInvalidations';

const HINT = 'Данные кадра изменились — перегенерируйте';
const item = (ch: string, sc: string, units: Record<string, Unit>) => ({ gen_chapter_id: ch, gen_scene_id: sc, units });
const answer = (...items: unknown[]) => ({ book_id: 'b1', build_id: 'build_b1', items });
const settle = (ms = 200) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const reads = () => h.gets.filter((p) => p === '/book/b1/image-states').length;
const card = (c: Element, kind: string) => c.querySelector(`.edit-unit-card--${kind}`) as HTMLElement;
const img = (c: Element, kind: string) => card(c, kind).querySelector('img')!;
const plate = (c: Element, kind: string) => card(c, kind).querySelector('.edit-unit-card__label')?.textContent ?? null;

async function open(chapterId = 'ch-0', sceneId = 'sc-1', unitIndex = 0) {
  navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });
  const { container } = render(<EditPage />);
  await waitFor(() => expect(container.querySelector('[data-tape-key]')).toBeTruthy());
  await settle(20);
  return container;
}

beforeEach(() => {
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  Object.assign(h, { desktop: false, book: tapeBook(), gets: [], writes: [], prepared: [], fail: null, hold: null });
  h.states = answer(
    item('_pages', 'pg-pro', { page: { state: 'stale', version: 'p1' } }),
    item('ch-0', 'sc-1', { iu0000: { state: 'stale', version: 'a1' }, iu0001: { state: 'ready', version: 'b1' } }),
    item('ch-1', 'sc-2', { iu0000: { state: 'pending', version: null }, iu0001: { state: 'missing', version: null } }),
  );
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); });

describe('the state of a picture in the carousel', () => {
  it('stale: dimmed with a plate; the current card keeps its number; ready: as before', async () => {
    const c = await open();
    expect(img(c, 'current').className).toContain('tape-image--stale');
    expect(img(c, 'current').title).toBe(HINT);
    expect(plate(c, 'current')).toBe('Модуль 1 · устарело');
    expect(img(c, 'prev').className).toContain('tape-image--stale'); // a page
    expect(plate(c, 'prev')).toBe('Устарело');
    expect(card(c, 'prev').querySelector('.edit-unit-card__kind')!.textContent).toBe('Титул главы');
    expect(img(c, 'next').className).not.toContain('tape-image--stale');
    expect(plate(c, 'next')).toBeNull();
    expect(h.writes.filter((w) => !w.endsWith('/snapshot'))).toEqual([]); // nothing is generated
  });

  it('no_reference: a usual picture with «без референса», not «Устарело» and not dimmed (ru/en)', async () => {
    h.states = structuredClone(fx.image_states);
    let c = await open();
    expect(img(c, 'current').className).not.toContain('tape-image--stale');
    expect(img(c, 'current').title).toBe('Кадр нарисован по тексту: нет ноды с Edit-2511');
    expect(plate(c, 'current')).toBe('Модуль 1 · без референса');
    expect(plate(c, 'next')).toBe('Устарело'); // a stale neighbour keeps its own plate
    expect(card(c, 'next').querySelector('.edit-unit-card__label')!.className).toContain('--stale');
    fireEvent.click(card(c, 'current'));
    expect(c.querySelector('.zoom__label')!.textContent).toBe('Модуль 1 · без референса');
    document.documentElement.setAttribute('lang', 'en');
    cleanup();
    c = await open();
    expect(plate(c, 'current')).toBe('Unit 1 · no reference');
    expect(plate(c, 'next')).toBe('Outdated');
  });

  it('no_reference on desktop: the stage and the rail mark it without dimming', async () => {
    h.desktop = true;
    h.states = structuredClone(fx.image_states);
    const c = await open();
    expect(c.querySelector('.edit-stage__img')!.className).not.toContain('tape-image--stale');
    expect(c.querySelector('.edit-stage__no-ref')!.textContent).toBe('Модуль 1 · без референса');
    expect(c.querySelector<HTMLElement>('.edit-stage__zoom')!.title).toBe('Кадр нарисован по тексту: нет ноды с Edit-2511');
    const thumbs = [...c.querySelectorAll<HTMLElement>('.edit-stage__thumb')];
    const of = (label: string) => thumbs.find((el) => el.getAttribute('aria-label') === label)!;
    expect(of('Модуль 1 · без референса').querySelector('.edit-stage__thumb-no-ref')!.textContent).toBe('без референса');
  });

  it('pending and missing: the picture is asked for as before, no plate; «Не сгенерировано» when there is none', async () => {
    const c = await open('ch-1', 'sc-2', 0);
    for (const kind of ['current', 'next']) {
      expect(img(c, kind).className).not.toContain('stale');
      expect(img(c, kind).getAttribute('src')).not.toContain('&v=');
      fireEvent.error(img(c, kind));
      expect(plate(c, kind)).toBe('Не сгенерировано');
    }
  });

  it('a stale picture that is gone shows «Не сгенерировано», not the plate', async () => {
    const c = await open();
    fireEvent.error(img(c, 'current'));
    expect(plate(c, 'current')).toBe('Не сгенерировано');
    expect(card(c, 'current').textContent).not.toContain('устарело');
  });

  it('the zoom shows the picture as it is, the caption says «устарело»', async () => {
    const c = await open();
    fireEvent.click(card(c, 'current'));
    const zoomed = c.querySelector('.zoom__img')!;
    expect(zoomed.getAttribute('src')).toBe('/api/v1/iu-image/b1/ch-0/sc-1/iu0000?build_id=build_b1&v=a1');
    expect(zoomed.className).toBe('zoom__img');
    expect(c.querySelector('.zoom__label')!.textContent).toBe('Модуль 1 · устарело');
  });

  it('desktop: the stage and the rail', async () => {
    h.desktop = true;
    const c = await open();
    expect(c.querySelector('.edit-stage__img')!.className).toContain('tape-image--stale');
    expect(c.querySelector('.edit-stage__stale')!.textContent).toBe('Модуль 1 · устарело');
    expect(c.querySelector<HTMLElement>('.edit-stage__zoom')!.title).toBe(HINT);
    const thumbs = [...c.querySelectorAll<HTMLElement>('.edit-stage__thumb')];
    const of = (label: string) => thumbs.find((el) => el.getAttribute('aria-label') === label)!;
    expect(of('Модуль 1 · устарело').querySelector('.edit-stage__thumb-stale')!.textContent).toBe('Устарело');
    expect(of('Модуль 1 · устарело').querySelector('.edit-stage__thumb-label')!.textContent).toBe('1');
    expect(of('Модуль 1 · устарело').title).toContain(HINT);
    expect(of('Титул: Пролог · устарело').querySelector('img')!.className).toContain('tape-image--stale');
    expect(of('Модуль 2').querySelector('.edit-stage__thumb-stale')).toBeNull();
  });
});

describe('when the states are read', () => {
  it('once for the book; a step of the carousel reads nothing', async () => {
    const c = await open();
    expect(reads()).toBe(1);
    await act(async () => { fireEvent.click(card(c, 'next')); });
    await settle();
    expect(plate(c, 'current')).toBe('Модуль 2');
    expect(reads()).toBe(1);
  });

  it('the end of a generation: the new version is a new picture without the plate, the card keeps its proportions', async () => {
    const c = await open();
    const was = img(c, 'current');
    expect(was.getAttribute('src')).toBe('/api/v1/preview/b1/ch-0/sc-1/iu0000?build_id=build_b1&v=a1');
    Object.defineProperty(was, 'naturalWidth', { value: 900 });
    Object.defineProperty(was, 'naturalHeight', { value: 1600 });
    fireEvent.load(was);
    h.states = answer(item('ch-0', 'sc-1', { iu0000: { state: 'ready', version: 'a2' } }));
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1', buildId: 'build_b1' })); });
    await settle();
    expect(reads()).toBe(2);
    expect(img(c, 'current').getAttribute('src')).toBe('/api/v1/preview/b1/ch-0/sc-1/iu0000?build_id=build_b1&v=a2');
    expect(plate(c, 'current')).toBe('Модуль 1');
    expect(card(c, 'current').style.getPropertyValue('--card-ar')).toBe('0.5625');
  });

  it('a picture that was not there appears after the generation', async () => {
    const c = await open('ch-1', 'sc-2', 0);
    fireEvent.error(img(c, 'current'));
    h.states = answer(item('ch-1', 'sc-2', { iu0000: { state: 'ready', version: 'n1' } }));
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1', buildId: 'build_b1' })); });
    await settle();
    expect(img(c, 'current').getAttribute('src')).toContain('&v=n1');
  });

  it('a save and a change made elsewhere; several events at once are one request; another book is not ours', async () => {
    await open();
    await act(async () => { emitLocal('book:b1'); emitExternal('book:b1'); });
    await settle();
    expect(reads()).toBe(2);
    await act(async () => { emitExternal('book:b2'); });
    await settle();
    expect(reads()).toBe(2);
  });

  it('a change during the request: the states are read once more', async () => {
    await open();
    let release = (): void => {};
    h.hold = new Promise((r) => { release = r; });
    await act(async () => { emitLocal('book:b1'); });
    await settle();
    await act(async () => { emitLocal('book:b1'); });
    await settle();
    expect(reads()).toBe(2);
    h.hold = null;
    await act(async () => { release(); });
    await settle(20);
    expect(reads()).toBe(3);
  });

  it('«Герои» closed → read again; «Локации» — not', async () => {
    await open();
    for (const [kind, expected] of [['locations', 1], ['heroes', 2]] as const) {
      await act(async () => { openBookScreen({ kind }); });
      await settle();
      expect(reads()).toBe(1); // opening asks for nothing
      await act(async () => { backFromBookScreen(); });
      await settle();
      expect(reads()).toBe(expected);
    }
  });
});

describe('the request failed', () => {
  it('404 (an older backend): the editor is as before', async () => {
    h.fail = Object.assign(new Error('Not found'), { status: 404 });
    const c = await open();
    expect(img(c, 'current').getAttribute('src')).toBe('/api/v1/preview/b1/ch-0/sc-1/iu0000?build_id=build_b1');
    expect(img(c, 'current').className).toBe('edit-unit-card__img');
    expect(plate(c, 'current')).toBe('Модуль 1');
    expect(c.querySelector('.edit-error')).toBeNull();
  });

  it('later: the plates go, the pictures on screen are not loaded again; the next answer brings them back', async () => {
    const c = await open();
    h.fail = new Error('offline');
    await act(async () => { emitLocal('book:b1'); });
    await settle();
    expect(plate(c, 'current')).toBe('Модуль 1');
    expect(img(c, 'current').getAttribute('src')).toContain('&v=a1');
    h.fail = null;
    await act(async () => { emitLocal('book:b1'); });
    await settle();
    expect(plate(c, 'current')).toBe('Модуль 1 · устарело');
  });
});
