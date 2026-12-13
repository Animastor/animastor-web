// @vitest-environment happy-dom
// Saving without a button (EDITOR_LAYOUT_V2.md §6.2–§6.5): what starts a save and
// what does not, one save at a time, what is held back, the sign of the state.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  desktop: false, book: null as unknown, gets: [] as string[],
  patch: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => h.desktop }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: () => () => {} };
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
import type { BookData } from '../api/models';
import { installFakeHistory } from '../app/fakeHistory';
import { saveReport, saving } from '../features/editor/draftSave';
import { activateDraft, clearDraft, draftCount, draftEntries, promptLimit, reconcileDraft, setField } from '../features/editor/draftStore';
import { wireEditorDraft } from '../features/editor/draftWiring';
import { resetEditorPlace } from '../features/editor/editorPlace';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { narrator, yura } from '../features/heroes/heroFixtures';
import { clearPosition, navigateTo } from '../state/positionStore';

const URL = '/book/b1/scene/ch-0/sc-1';
const U = 'unit:ch-0/sc-1/iu0001', S = 'scene:ch-0/sc-1';
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const unit = () => (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1];
const textPatch = (text: string) => [URL, { unit_id: 'iu0001', fields: { text } }];
const speakerPatch = (speaker: string) => [URL, { unit_id: 'iu0001', fields: { 'audio.speaker': speaker } }];
const offline = () => h.patch.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
let unwire = () => {};

async function open(unitIndex = 1) {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex });
  const { container: c, unmount } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.quick-block')).toBeTruthy());
  await settle();
  const places = editorPlaces(c, settle);
  /** Types into a field that really has the focus. */
  const typeIn = async (key: string, value: string) => {
    const el = await places.reveal(key);
    el.focus();
    await places.put(key, value);
    return el;
  };
  return { c, unmount, ...places, typeIn, sign: () => c.querySelector<HTMLElement>('.draft-state')!.dataset.state };
}
const fire = async (target: EventTarget, type: string) => { await act(async () => { target.dispatchEvent(new Event(type, { cancelable: true })); }); await settle(); };
const hide = async () => {
  const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await fire(document, 'visibilitychange');
  state.mockRestore();
};

beforeEach(() => {
  vi.clearAllMocks();
  h.desktop = false;
  h.patch.mockImplementation(async () => ({}));
  h.gets = [];
  installFakeHistory();
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  saveReport.value = null; promptLimit.value = undefined;
  h.book = Object.assign(tapeBook(), { heroes: [yura, narrator], locations: { park: { name: 'Парк' } } });
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
  unwire = wireEditorDraft();
});
afterEach(async () => { cleanup(); await settle(); unwire(); clearPosition(); vi.unstubAllGlobals(); });

describe('what saves', () => {
  type Editor = Awaited<ReturnType<typeof open>>;
  const triggers: Array<[string, (e: Editor, field: HTMLElement) => unknown]> = [
    ['the field loses the focus', (_e, field) => act(async () => { field.blur(); })],
    ['another unit', () => act(async () => { navigateTo({ unitIndex: 0 }); })],
    ['the sheet is closed', (e) => e.close()],
    ['the page is hidden', hide],
    ['the page is left', () => fire(window, 'beforeunload')],
    ['another section', (e) => act(async () => { e.unmount(); })],
    ['Ctrl/Cmd+S', (e) => e.ctrlS()],
  ];
  it.each(triggers)('%s → one request with the changed field', async (_name, trigger) => {
    const e = await open();
    const field = await e.typeIn(`${U}|audio.speaker`, 'Другой');
    expect(h.patch).not.toHaveBeenCalled();
    await trigger(e, field); await settle();
    expect(h.patch.mock.calls).toEqual([speakerPatch('Другой')]);
    expect(draftCount.value).toBe(0);
  });

  it('«‹ Назад» from a card of the book', async () => {
    const e = await open();
    await e.typeIn('location:park|description', 'Пруд');
    expect(h.patch).not.toHaveBeenCalled();
    await e.click(e.c.querySelector('.book-screen__back')); await settle();
    expect(h.patch.mock.calls).toEqual([['/book/b1/locations/park', { fields: { description: 'Пруд' } }]]);
  });

  it('a chosen shot: when its buttons lose the focus, not between them', async () => {
    const e = await open();
    await e.put(`${U}|image.shot`, 'close');
    await e.put(`${U}|image.shot`, 'detail');
    expect(h.patch).not.toHaveBeenCalled();
    await act(async () => { (document.activeElement as HTMLElement).blur(); }); await settle();
    expect(h.patch.mock.calls).toEqual([[URL, { unit_id: 'iu0001', fields: { 'image.shot': 'detail' } }]]);
  });

  it('typing without leaving the field sends nothing, however long it lasts', async () => {
    const e = await open();
    for (const text of ['Д', 'Др', 'Дру', 'Друг']) { await e.typeIn(`${U}|text`, text); await settle(); }
    expect(h.patch).not.toHaveBeenCalled();
    expect([e.sign(), e.state()]).toEqual(['dirty', 'Не сохранено: 1']);
  });

  it('leaving an unchanged field asks the server for nothing', async () => {
    const e = await open();
    h.gets = [];
    await e.reveal(`${U}|text`);
    await e.leave(`${U}|text`);
    expect([h.patch.mock.calls.length, h.gets.length]).toEqual([0, 0]);
  });
});

describe('one at a time', () => {
  /** Requests answered by hand; `most` — how many were open at once. */
  const slow = () => {
    const at = { open: 0, most: 0, answer: [] as Array<() => void> };
    h.patch.mockImplementation(() => new Promise((resolve) => {
      at.open += 1; at.most = Math.max(at.most, at.open);
      at.answer.push(() => { at.open -= 1; resolve({}); });
    }));
    return at;
  };
  const next = async (at: ReturnType<typeof slow>) => { await act(async () => { at.answer.shift()!(); }); await settle(); };

  it('triggers during a save make one more save after it, with what is new', async () => {
    const at = slow();
    const e = await open();
    await e.put(`${U}|text`, 'раз');
    await e.leave(`${U}|text`);
    expect([h.patch.mock.calls.length, e.sign(), e.state()]).toEqual([1, 'busy', 'Сохранение…']);
    await e.put(`${U}|text`, 'раз два'); await e.leave(`${U}|text`);
    await e.put(`${U}|audio.speaker`, 'anna'); await e.leave(`${U}|audio.speaker`); await hide();
    expect(h.patch).toHaveBeenCalledTimes(1);
    await next(at);
    expect(h.patch.mock.calls.slice(1)).toEqual([[URL, { unit_id: 'iu0001', fields: { text: 'раз два', 'audio.speaker': 'anna' } }]]);
    await next(at);
    expect([h.patch.mock.calls.length, at.most, draftCount.value, saving.value, e.sign()]).toEqual([2, 1, 0, false, 'saved']);
  });

  it('a trigger during a save with nothing new sends nothing more', async () => {
    const at = slow();
    const e = await open();
    await e.put(`${U}|text`, 'раз'); await e.leave(`${U}|text`); await e.close();
    await next(at);
    expect([h.patch.mock.calls.length, draftCount.value]).toEqual([1, 0]);
  });

  it('the postponed save leaves out the field that is being typed into', async () => {
    const at = slow();
    const e = await open();
    await e.put(`${U}|text`, 'раз'); await e.leave(`${U}|text`);
    await e.put(`${U}|audio.text`, 'вслух'); await e.leave(`${U}|audio.text`);
    await e.typeIn(`${U}|audio.speaker`, 'an');
    await next(at);
    expect(h.patch.mock.calls[1]).toEqual([URL, { unit_id: 'iu0001', fields: { 'audio.text': 'вслух' } }]);
    await next(at);
    expect(Object.keys(draftEntries.value[U])).toEqual(['audio.speaker']);
    h.patch.mockImplementation(async () => ({})); // the editor closed by the end of the test saves it
  });
});

describe('what is not sent', () => {
  it('no network: the sign of an error; «online» repeats it, once', async () => {
    const e = await open();
    offline();
    await e.put(`${U}|text`, 'Другой'); await e.leave(`${U}|text`);
    expect([h.patch.mock.calls.length, e.sign(), e.state()]).toEqual([1, 'error', 'Ошибка · Не сохранено: 1']);
    h.patch.mockImplementation(async () => ({}));
    await fire(window, 'online');
    expect(h.patch.mock.calls).toEqual([textPatch('Другой'), textPatch('Другой')]);
    expect([e.sign(), e.state()]).toEqual(['saved', 'Сохранено']);
    await fire(window, 'online');
    expect(h.patch).toHaveBeenCalledTimes(2);
  });

  it('no network: the next trigger and «Повторить» in the list repeat it too', async () => {
    const e = await open();
    offline();
    await e.put(`${U}|text`, 'Другой'); await e.leave(`${U}|text`);
    await e.leave(`${U}|text`);
    expect(h.patch).toHaveBeenCalledTimes(2);
    h.patch.mockImplementation(async () => ({}));
    await e.click(e.c.querySelector('.draft-state'));
    expect(document.querySelector('.draft-list')!.textContent).toContain('Нет связи с сервером');
    await e.click([...document.querySelectorAll('.modal button')].find((b) => b.textContent === 'Повторить'));
    expect([h.patch.mock.calls.length, e.sign(), document.querySelector('.modal')]).toEqual([3, 'saved', null]);
  });

  it('a refusal of the server: the sign and the reason; nothing repeats by itself', async () => {
    const e = await open();
    h.patch.mockImplementation(async () => { throw Object.assign(new Error('нельзя'), { status: 400 }); });
    await e.put(`${U}|text`, 'Другой'); await e.leave(`${U}|text`);
    await fire(window, 'online');
    expect([h.patch.mock.calls.length, e.sign()]).toEqual([1, 'error']);
    expect(e.c.querySelector('.save-result')!.textContent).toContain('нельзя');
  });

  it('a conflict waits for the choice, the other fields go; «Оставить моё» sends it', async () => {
    const e = await open();
    await e.put(`${U}|text`, 'моё');
    unit().text = 'чужое';
    await act(async () => { reconcileDraft(structuredClone(h.book) as BookData); });
    await e.put(`${U}|audio.speaker`, 'anna'); await e.leave(`${U}|audio.speaker`);
    expect(h.patch.mock.calls).toEqual([[URL, { unit_id: 'iu0001', fields: { 'audio.speaker': 'anna' } }]]);
    expect([e.sign(), draftCount.value]).toEqual(['error', 1]);
    await e.leave(`${U}|text`);
    expect(h.patch).toHaveBeenCalledTimes(1);
    await e.click([...e.c.querySelectorAll('.draft-conflict button')].find((b) => b.textContent === 'Оставить моё'));
    await settle();
    expect(h.patch.mock.calls[1]).toEqual(textPatch('моё'));
  });

  it('«Взять с сервера» ends the error without a request', async () => {
    const e = await open();
    await e.put(`${U}|text`, 'моё');
    unit().text = 'чужое';
    await act(async () => { reconcileDraft(structuredClone(h.book) as BookData); });
    await e.leave(`${U}|text`);
    await e.click([...e.c.querySelectorAll('.draft-conflict button')].find((b) => b.textContent === 'Взять с сервера'));
    expect([h.patch.mock.calls.length, e.sign()]).toEqual([0, 'saved']);
  });

  it.each([
    ['an empty name of a chapter', 'chapter:ch-0|title', ' ', ''],
    ['a prompt over the limit', `${U}|image.prompt`, 'слишком длинно', ''],
  ])('%s: the field is marked and is not sent', async (_name, key, value, server) => {
    const [target, field] = key.split('|');
    const e = await open();
    promptLimit.value = 5;
    await act(async () => { setField(target, field, value, server); setField(S, 'style', 'oil', ''); });
    const el = await e.reveal(key);
    await e.leave(key);
    expect(h.patch.mock.calls).toEqual([[URL, { fields: { style: 'oil' } }]]);
    expect([el.getAttribute('aria-invalid'), el.title !== '', e.sign()]).toEqual(['true', true, 'error']);
    await e.put(key, 'ок'); await e.leave(key);
    expect([h.patch.mock.calls.length, el.getAttribute('aria-invalid'), e.sign()]).toEqual([2, null, 'saved']);
  });
});

describe('the sign of the state', () => {
  const shape = (c: Element) => c.querySelector('.draft-state svg')!.innerHTML;

  it('each state has its own shape and text; there is no button «Сохранить»', async () => {
    let answer = () => {};
    const e = await open();
    const seen = new Map<string, string>();
    const note = () => { seen.set(e.state()!, shape(e.c)); };
    note();
    await e.put(`${U}|text`, 'Другой'); note();
    h.patch.mockImplementation(() => new Promise((_resolve, reject) => { answer = () => reject(new TypeError('Failed to fetch')); }));
    await e.leave(`${U}|text`); note();
    await act(async () => { answer(); }); await settle(); note();
    expect([...seen.keys()]).toEqual(['Сохранено', 'Не сохранено: 1', 'Сохранение…', 'Ошибка · Не сохранено: 1']);
    expect(new Set(seen.values()).size).toBe(4);
    expect([...e.c.querySelectorAll('button')].filter((b) => b.textContent!.trim() === 'Сохранить')).toEqual([]);
  });

  it('phone: in the line of the place, outside the scrolled column; in the sheet; on a screen of the book', async () => {
    const e = await open();
    const line = e.c.querySelector('.edit-place')!;
    expect([...line.children].map((x) => x.className.split(' ')[0])).toEqual(['edit-place__label', 'edit-place__units', 'draft-state']);
    expect(line.closest('.edit-preview')).toBeNull();
    await e.press('unit');
    expect(e.c.querySelector('.bottom-sheet__head .draft-state')).toBeTruthy();
    for (const id of ['heroes', 'locations', 'book'] as const) {
      await e.press(id);
      expect(e.c.querySelector('.book-screen__head .draft-state')).toBeTruthy();
    }
  });

  it('desktop: in the header', async () => {
    h.desktop = true;
    const e = await open();
    expect(e.c.querySelector('.edit-header .draft-state')).toBeTruthy();
  });

  it('stays with the keyboard open, and follows the page that was pushed up', async () => {
    const view = Object.assign(new EventTarget(), { width: 360, height: 740, offsetTop: 0, scale: 1 });
    vi.stubGlobal('visualViewport', view);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 740 });
    const e = await open();
    (await e.reveal(`${U}|image.prompt`)).focus();
    await act(async () => { Object.assign(view, { height: 420, offsetTop: 120 }); view.dispatchEvent(new Event('resize')); });
    const root = document.documentElement;
    expect(e.rail('unit')).toBeNull();
    expect(e.c.querySelector('.edit-place .draft-state')).toBeTruthy();
    expect([root.style.getPropertyValue('--view-top'), root.style.getPropertyValue('--keyboard'), root.hasAttribute('data-keyboard')]).toEqual(['120px', '200px', true]);
    await act(async () => { Object.assign(view, { height: 740, offsetTop: 0 }); view.dispatchEvent(new Event('resize')); });
    expect([root.style.getPropertyValue('--view-top'), root.hasAttribute('data-keyboard')]).toEqual(['0px', false]);
  });
});
