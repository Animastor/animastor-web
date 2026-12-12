// @vitest-environment happy-dom
// «Текст озвучки правился вручную…» on the editor screen (EDITOR_LAYOUT_V2.md §6.6).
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
import { postJson } from '../api/client';
import { clearPosition, navigateTo } from '../state/positionStore';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftCount, setField } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';

const SCENE = 2, AUDIO = 3, UNIT = 4;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function open() {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
  const { container: c, unmount } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.edit-tabs')).toBeTruthy());
  await settle();
  const tab = (i: number) => act(async () => { fireEvent.click(c.querySelectorAll('.edit-tabs__item')[i]); });
  const field = (value: string) => [...c.querySelectorAll<HTMLInputElement>('input, textarea')].find((e) => e.value === value);
  const type = (from: string, to: string) => act(async () => {
    const el = field(from);
    if (!el) throw new Error(`no field with «${from}»`);
    fireEvent.input(el, { target: { value: to } });
  });
  const save = async () => { await act(async () => { fireEvent.click(c.querySelector('.edit-save')!); }); await settle(); };
  const state = () => c.querySelector('.edit-header__state')!.textContent;
  return { c, tab, type, save, state, field, unmount };
}

const REBUILD = '/book/b1/chapters/ch-0/scenes/sc-1/full-text/rebuild';
const NOTICE = 'Текст озвучки правился вручную и отличается от текста модулей.';
const scene = () => (h.book as ReturnType<typeof tapeBook>).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0];
const notice = (c: Element) => c.querySelector('.full-text-notice');
const button = (c: Element) => notice(c)!.querySelector<HTMLButtonElement>('button')!;
const inDialog = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === text)!;
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await settle(); };

// the screen also posts /snapshot on its own
const onRebuild = (fn: () => void) => vi.mocked(postJson).mockImplementation(async (p: string) => { if (p === REBUILD) fn(); return {} as never; });
const rebuilds = () => vi.mocked(postJson).mock.calls.filter(([p]) => p !== '/book/b1/snapshot');

beforeEach(() => {
  vi.clearAllMocks();
  onRebuild(() => {});
  h.gets = [];
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  h.book = tapeBook();
  Object.assign(scene(), { scene_title: 'Утро', type: 'narration', audio: { voice: 'narrator', full_text: 'Правка руками' }, full_text_in_sync: false });
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); });

describe('EditPage — the voice text was edited by hand', () => {
  it('in_sync: false → the offer is on «Аудио» and on the module, right after `text`; nowhere else', async () => {
    const e = await open();
    await e.tab(UNIT);
    expect(notice(e.c)!.textContent).toContain(NOTICE);
    expect(notice(e.c)!.previousElementSibling!.contains(e.field('text 1')!)).toBe(true);
    await e.tab(AUDIO);
    expect(notice(e.c)!.textContent).toContain(NOTICE);
    await e.tab(SCENE);
    expect(notice(e.c)).toBeNull();
  });

  it.each([['true', true], ['null (a dialogue scene)', null], ['absent (an older backend)', undefined]])('%s → nothing', async (_n, value) => {
    if (value === undefined) delete scene().full_text_in_sync; else scene().full_text_in_sync = value;
    const e = await open();
    for (const tab of [UNIT, AUDIO]) { await e.tab(tab); expect(notice(e.c)).toBeNull(); }
  });

  it('asks first; confirmed → one command, the book is read again, the offer is gone', async () => {
    onRebuild(() => {
      Object.assign(scene(), { audio: { voice: 'narrator', full_text: 'text 0 text 1' }, full_text_in_sync: true });
    });
    const e = await open();
    await e.tab(AUDIO);
    await click(button(e.c));
    expect(document.querySelector('.modal')!.textContent).toContain('Ручная правка текста озвучки будет заменена');
    await click(inDialog('Отмена'));
    expect(rebuilds()).toEqual([]);
    await click(button(e.c));
    h.gets = [];
    await click(inDialog('Пересобрать из модулей'));
    expect(rebuilds()).toEqual([[REBUILD]]);
    expect(h.gets.filter((p) => p === '/book/b1')).toHaveLength(1);
    expect(document.querySelector('.modal')).toBeNull();
    expect(notice(e.c)).toBeNull();
    expect(e.field('text 0 text 1')).toBeTruthy();
    expect(draftCount.value).toBe(0);
  });

  it('a refusal stays in the dialog', async () => {
    onRebuild(() => { throw Object.assign(new Error('x'), { status: 409, code: 'no_unit_text' }); });
    const e = await open();
    await e.tab(AUDIO);
    await click(button(e.c));
    await click(inDialog('Пересобрать из модулей'));
    expect(document.querySelector('.modal [role="alert"]')!.textContent).toContain('У всех модулей сцены пустой текст');
  });

  it('unsaved `text` of any module or `audio.full_text` of THIS scene → «сначала сохраните»', async () => {
    const e = await open();
    await e.tab(AUDIO);
    const blocked = () => [button(e.c).disabled, notice(e.c)!.textContent!.includes('Сначала сохраните')];
    for (const [key, field] of [['unit:ch-0/sc-1/iu0000', 'text'], ['scene:ch-0/sc-1', 'audio.full_text']]) {
      expect(blocked()).toEqual([false, false]);
      await act(async () => { setField(key, field, 'новое', 'старое'); });
      expect(blocked()).toEqual([true, true]);
      await act(async () => { clearDraft(); });
    }
    await act(async () => {
      setField('unit:ch-1/sc-2/iu0000', 'text', 'новое', 'старое');
      setField('unit:ch-0/sc-1/iu0000', 'image.prompt', 'новое', 'старое');
      setField('scene:ch-0/sc-1', 'scene_title', 'новое', 'Утро');
    });
    expect(blocked()).toEqual([false, false]);
  });
});
