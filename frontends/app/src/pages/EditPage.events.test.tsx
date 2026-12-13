// @vitest-environment happy-dom
// A change made on another device while the editor is open (EDITOR_LAYOUT_V2.md
// §6.3): the server's event → the book is re-read, untouched fields follow it, a
// field with an edit asks. Our own event changes nothing. The stream itself —
// features/editor/bookEvents.test.ts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  book: null as unknown, gets: [] as string[], push: (_e: unknown) => {}, ended: 0,
  patch: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
}));
vi.mock('../app/desktop', () => ({ useDesktopShell: () => false }));
vi.mock('@animastor/web-player', () => ({ seekToPosition: vi.fn(async () => {}), invalidateDeletedScene: vi.fn(), invalidateDeletedChapter: vi.fn() }));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: () => () => {} };
});
vi.mock('../api/client', () => ({
  CLIENT_ID: 'web-this-tab', POLL_REQUEST_TIMEOUT_MS: 10_000,
  mediaUrl: (p: string) => `/api/v1${p}`,
  ApiError: class extends Error {},
  sse: async function* (_path: string, signal: AbortSignal) {
    const queue: unknown[] = [{ type: 'ready', version: 1 }];
    let wake = () => {};
    h.push = (e) => { queue.push(e); wake(); };
    signal.addEventListener('abort', () => { h.ended++; wake(); });
    while (!signal.aborted) {
      if (queue.length) yield { data: JSON.stringify(queue.shift()) };
      else await new Promise<void>((r) => { wake = r; });
    }
  },
  getJson: vi.fn(async (p: string) => {
    h.gets.push(p);
    if (p === '/book/b1') return structuredClone(h.book);
    if (p.includes('/waveform')) return { peaks: [], duration_sec: 3, peak_count: 0 };
    if (p.includes('/timings')) return { units: [], total_duration_ms: 0 };
    return {};
  }),
  postJson: vi.fn(async () => ({})), patchJson: h.patch, putJson: vi.fn(async () => ({})), deleteJson: vi.fn(async () => ({})), postForm: vi.fn(),
}));

import { EditPage } from './EditPage';
import { installFakeHistory } from '../app/fakeHistory';
import { clearPosition, navigateTo } from '../state/positionStore';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftEntries, setField } from '../features/editor/draftStore';
import { saveDraft } from '../features/editor/draftSave';
import { resetEditorPlace } from '../features/editor/editorPlace';

const UNIT = 'unit:ch-0/sc-1/iu0001';
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
type Book = ReturnType<typeof tapeBook>;
const unitOf = (b: Book) => b.chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1] as Record<string, unknown>;
const reads = () => h.gets.filter((p) => p === '/book/b1').length;

async function open() {
  navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
  const { container: c, unmount } = render(<EditPage />);
  await waitFor(() => expect(c.querySelector('.quick-block')).toBeTruthy());
  await settle();
  h.gets = [];
  return { c, ...editorPlaces(c, settle), unmount };
}
/** The other device writes; the event arrives. */
async function elsewhere(change: (unit: Record<string, unknown>) => void, clientId?: string) {
  change(unitOf(h.book as Book));
  h.push({ type: 'book_changed', book_id: 'b1', version: 2, targets: [], ...(clientId ? { client_id: clientId } : {}) });
  await settle(400);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.patch.mockImplementation(async () => ({}));
  h.gets = []; h.ended = 0;
  installFakeHistory();
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  const book = tapeBook();
  Object.assign(unitOf(book), { text: 'Было', image: { shot: 'wide', prompt: 'a park' } });
  h.book = book;
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); });

it('another client changed the book → it is re-read: an untouched field follows, a field with an edit asks', async () => {
  const e = await open();
  act(() => setField(UNIT, 'image.prompt', 'a pond', 'a park'));
  await elsewhere((u) => { u.text = 'Стало'; u.image = { shot: 'wide', prompt: 'a forest' }; }, 'web-other');
  expect(reads()).toBe(1);
  expect(await e.value(`${UNIT}|text`)).toBe('Стало');
  expect(draftEntries.value[UNIT]['image.prompt']).toMatchObject({ value: 'a pond', server: 'a forest' });
});

it('our own event → no re-read', async () => {
  await open();
  await elsewhere(() => {}, 'web-this-tab');
  expect(reads()).toBe(0);
});

it('an event during our own save is read after it: what we are saving is not a conflict', async () => {
  await open();
  let finish = () => {};
  h.patch.mockImplementation(() => new Promise((r) => { finish = () => r({}); }));
  act(() => setField(UNIT, 'image.prompt', 'a pond', 'a park'));
  void saveDraft();
  await settle();
  // the server already has our value, normalised
  await elsewhere((u) => { u.image = { shot: 'wide', prompt: 'a pond.' }; }, 'web-other');
  expect(reads()).toBe(0);
  finish();
  await settle(50);
  expect(reads()).toBeGreaterThan(0);
  expect(draftEntries.value).toEqual({});
});

it('the editor closed → the stream too', async () => {
  const e = await open();
  e.unmount();
  expect(h.ended).toBe(1);
});
