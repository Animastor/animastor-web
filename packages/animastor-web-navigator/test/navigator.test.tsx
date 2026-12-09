// @vitest-environment happy-dom
// Navigator tests — VBook 5 (web-navigator 0.2.0), through NavigatorPorts with
// fake ports (no host store is imported):
//  - rows in the order of playback_order; pages are rows of their own; scenes
//    grouped under the chapter's display_label (a body chapter has no header);
//  - captions are the server labels only (no client numbering / translation);
//  - readiness of a row = the queue `state`; not-generated rows are visible;
//  - unit thumbnails = storyboard image.url (ready), read by the versioned URL;
//  - expansion, desktop/mobile fork, seek / navigate, reload triggers.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/preact';
import { signal } from '@preact/signals';
import { NavigatePage, buildStructure, positionCaption } from '../src/NavigatePage';
import type { ActivePosition, NavigatorPorts } from '../src/ports';
import type { PlaybackQueue, QueueItem } from '../src/models';

// ── Fixtures (VBOOK_V5_API.md §2 / §4 shapes) ─────────────────────────────

const sc = (id: string, label: string, chapter: string) =>
  ({ kind: 'scene' as const, scene_id: id, chapter_id: chapter, gen_chapter_id: chapter, gen_scene_id: id, label });
const pg = (id: string, kind: string, label: string, chapter: string | null) =>
  ({ kind: 'page' as const, page_id: id, page_kind: kind, chapter_id: chapter, gen_chapter_id: '_pages', gen_scene_id: id, label });

const BOOK = {
  chapters: [
    {
      chapter_id: 'ch-1', type: 'chapter', title: 'Утро', display_label: 'ЧАСТЬ ПЕРВАЯ · Глава первая — Утро',
      scenes: [
        {
          scene_id: 'sc-1a', scene_title: 'Пробуждение', display_label: 'Сцена 1', type: 'dialogue',
          units: [
            { id: 'iu-1', type: 'line', text: 'Hello world' },
            { id: 'iu-2', type: 'action', text: null },
          ],
        },
        { scene_id: 'sc-1b', scene_title: null, display_label: 'Сцена 2', type: 'narration', units: [{ id: 'iu-3', type: null, text: 'Narrative' }] },
      ],
    },
    { chapter_id: 'ch-2', type: 'body', title: null, display_label: null, scenes: [{ scene_id: 'sc-2a', display_label: 'Сцена 1', type: 'narration', units: [] }] },
    { chapter_id: 'ch-3', type: 'chapter', display_label: 'Глава вторая', scenes: [{ scene_id: 'sc-3a', display_label: 'Сцена 1', type: 'narration', units: [] }] },
    { chapter_id: 'ch-4', type: 'epilogue', display_label: 'Эпилог', scenes: [{ scene_id: 'sc-4a', display_label: 'Сцена 1', type: 'narration', units: [] }] },
  ],
  playback_order: [
    pg('pg-cover', 'cover', 'Обложка', null),
    pg('pg-part', 'part_title', 'Титул: ЧАСТЬ ПЕРВАЯ', 'ch-1'),
    pg('pg-ch1', 'chapter_title', 'Титул: Глава первая', 'ch-1'),
    sc('sc-1a', 'Сцена 1', 'ch-1'),
    sc('sc-1b', 'Сцена 2', 'ch-1'),
    sc('sc-2a', 'Сцена 1', 'ch-2'),
    sc('sc-3a', 'Сцена 1', 'ch-3'),
    sc('sc-4a', 'Сцена 1', 'ch-4'),
  ],
};

const SB_URL = '/api/v1/scene/b-1/ch-1/sc-1a/storyboard?v=a1.b1';
const qi = (index: number, kind: 'page' | 'scene', ch: string, id: string, audio: QueueItem['state']['audio'], image: QueueItem['state']['image'], playable: boolean, storyboard: string | null = null): QueueItem =>
  ({ index, kind, gen_chapter_id: ch, gen_scene_id: id, state: { audio, image, video: kind === 'page' ? 'none' : 'pending' }, playable, storyboard });
const QUEUE: PlaybackQueue = {
  items: [
    qi(0, 'page', '_pages', 'pg-cover', 'ready', 'ready', true),
    qi(1, 'page', '_pages', 'pg-part', 'none', 'pending', false),
    qi(2, 'page', '_pages', 'pg-ch1', 'stale', 'ready', false),
    qi(3, 'scene', 'ch-1', 'sc-1a', 'ready', 'ready', true, SB_URL),
    qi(4, 'scene', 'ch-1', 'sc-1b', 'pending', 'pending', false, '/api/v1/scene/b-1/ch-1/sc-1b/storyboard?v=0.0'),
    qi(5, 'scene', 'ch-2', 'sc-2a', 'placeholder', 'pending', false),
    qi(6, 'scene', 'ch-3', 'sc-3a', 'ready', 'pending', true),
    qi(7, 'scene', 'ch-4', 'sc-4a', 'ready', 'pending', true),
  ],
};
const STORYBOARD = {
  ius: [
    { unit_id: 'iu-1', image: { url: '/api/v1/iu-image/b-1/ch-1/sc-1a/iu-1?v=i7', state: 'ready' } },
    { unit_id: 'iu-2', image: { url: '/api/v1/iu-image/b-1/ch-1/sc-1a/iu-2?v=0', state: 'pending' } },
  ],
};

const EN = {
  navigate_scene_type: 'scene',
  navigate_state_stale: 'outdated',
  navigate_state_pending: 'not generated',
  navigate_state_missing: 'file missing',
  navigate_state_placeholder: 'placeholder',
  navigate_unit: 'Unit',
  navigate_no_position: 'No position selected',
  navigate_empty: 'No book loaded',
  navigate_open_in_player: 'Open in Player',
} as const;
const t = ((k: keyof typeof EN) => EN[k]) as NavigatorPorts['i18n']['t'];

const POSITION: ActivePosition = { chapterId: 'ch-1', sceneId: 'sc-1a', unitId: 'iu-1', chunkId: null, unitIndex: 0 };
const NO_POS: ActivePosition = { chapterId: null, sceneId: null, unitId: null, chunkId: null, unitIndex: 0 };

// ── Fake ports ────────────────────────────────────────────────────────────

function makePorts(opts: { book?: unknown; queue?: unknown; bookId?: string; isDesktop?: boolean } = {}) {
  const seekToPosition = vi.fn(() => Promise.resolve());
  const navigateToPlay = vi.fn();
  const navigateTo = vi.fn();
  const onPlaybackPrepared = vi.fn((_fn: (p: { bookId: string; buildId: string }) => void) => () => {});
  const onResourceInvalidated = vi.fn((_fn: (e: { kind: 'EXTERNAL' | 'LOCAL'; resource: string }) => void) => () => {});
  const getJson = vi.fn((path: string) => {
    if (path.endsWith('/playback-queue')) return Promise.resolve(opts.queue ?? QUEUE);
    if (path.includes('/storyboard')) return Promise.resolve(STORYBOARD);
    return Promise.resolve(opts.book ?? BOOK);
  });
  const ports: NavigatorPorts = {
    seek: { seekToPosition },
    bookSource: {
      bookId: signal(opts.bookId ?? 'b-1'),
      buildId: signal('bd-1'),
      onPlaybackPrepared: onPlaybackPrepared as NavigatorPorts['bookSource']['onPlaybackPrepared'],
    },
    position: { position: signal<ActivePosition>(NO_POS), navigateTo },
    invalidations: {
      onResourceInvalidated: onResourceInvalidated as NavigatorPorts['invalidations']['onResourceInvalidated'],
      bookResource: (id: string) => `book:${id}`,
    },
    reload: {
      resilientReload: ({ attempt }) => attempt().then((value) => ({ kind: 'success' as const, value })),
      sharedRecovery: () => ({ isOnline: true, onNextRestore: () => () => {} }),
    },
    shellMode: { isDesktop: () => opts.isDesktop ?? false },
    navigation: { navigateToPlay },
    http: { getJson: getJson as NavigatorPorts['http']['getJson'] },
    i18n: { t },
    icons: {
      Play: () => <svg data-testid="icon-play" />,
      ImageOff: () => <svg data-testid="icon-image-off" />,
    },
  };
  const bookCalls = () => getJson.mock.calls.filter((c) => /^\/book\/[^/]+$/.test(String(c[0]))).length;
  return { ports, fakes: { seekToPosition, navigateToPlay, navigateTo, getJson, onPlaybackPrepared, onResourceInvalidated, bookCalls } };
}

const unitText = (txt: string) => (_: string, el: Element | null) =>
  el?.className === 'nav-item__text' && el.textContent?.replace(/\s+/g, ' ').trim() === txt;

beforeEach(() => cleanup());
afterEach(() => cleanup());

// ── Pure helpers ─────────────────────────────────────────────────────────

describe('buildStructure (VBook 5, pure)', () => {
  it('rows follow playback_order; pages are rows; chapters by display_label; a body chapter has no header', () => {
    const items = buildStructure(BOOK, QUEUE, POSITION, new Set(), new Map(), t);
    expect(items.map((i) => `${i.kind}:${i.label}`)).toEqual([
      'page:Обложка',
      'page:Титул: ЧАСТЬ ПЕРВАЯ',          // part pages are top-level rows before the chapter
      'chapter:ЧАСТЬ ПЕРВАЯ · Глава первая — Утро',
      'page:Титул: Глава первая',          // the chapter title page belongs to its chapter
      'scene:Сцена 1 — Пробуждение (dialogue)',
      'scene:Сцена 2 (narration)',
      'scene:Сцена 1 (narration)',          // body chapter ch-2: no header, scene top-level
      'chapter:Глава вторая',
      'chapter:Эпилог',
    ]);
  });

  it('cover and part pages are top-level; a chapter title page is nested in its chapter', () => {
    const items = buildStructure(BOOK, QUEUE, POSITION, new Set(), new Map(), t);
    const pages = items.filter((i) => i.kind === 'page');
    expect(pages.map((p) => [p.label, p.nested])).toEqual([
      ['Обложка', false], ['Титул: ЧАСТЬ ПЕРВАЯ', false], ['Титул: Глава первая', true],
    ]);
  });

  it('readiness from the queue state: playable → none; not generated → its state caption', () => {
    const items = buildStructure(BOOK, QUEUE, POSITION, new Set(), new Map(), t);
    const state = (label: string) => (items.find((i) => i.label.startsWith(label)) as { state: string | null }).state;
    expect(state('Обложка')).toBeNull();
    expect(state('Титул: ЧАСТЬ ПЕРВАЯ')).toBe('not generated');  // audio none → image pending
    expect(state('Титул: Глава первая')).toBe('outdated');        // audio stale
    expect(state('Сцена 1 — Пробуждение')).toBeNull();
    expect(state('Сцена 2')).toBe('not generated');
    expect(state('Сцена 1 (narration)')).toBe('placeholder');
  });

  it('without a queue every row is shown without a state', () => {
    const items = buildStructure(BOOK, null, POSITION, new Set(), new Map(), t);
    expect(items.every((i) => i.kind === 'chapter' || !('state' in i) || i.state === null)).toBe(true);
  });

  it('default expansion: >3 chapters → only the current one; the override map wins both ways', () => {
    const items = buildStructure(BOOK, QUEUE, POSITION, new Set(), new Map(), t);
    expect(items.filter((i) => i.kind === 'chapter').map((i) => (i as { expanded: boolean }).expanded)).toEqual([true, false, false]);
    const over = buildStructure(BOOK, QUEUE, POSITION, new Set(), new Map([['ch-1', false], ['ch-3', true]]), t);
    expect(over.map((i) => i.label)).toContain('Сцена 1 (narration)');
    expect(over.some((i) => i.label === 'Титул: Глава первая')).toBe(false); // collapsed with its chapter
  });

  it('a page position expands the chapter of that page and marks the page active', () => {
    const pos = { chapterId: '_pages', sceneId: 'pg-ch1', unitId: null, chunkId: null, unitIndex: 0 };
    const items = buildStructure(BOOK, QUEUE, pos, new Set(), new Map(), t);
    expect((items.find((i) => i.kind === 'chapter') as { expanded: boolean }).expanded).toBe(true);
    expect(items.find((i) => i.kind === 'page' && i.isActive)?.label).toBe('Титул: Глава первая');
  });

  it('units: 1-based labels, active by position, thumbnails from the storyboard map', () => {
    const thumbs = new Map([['ch-1|sc-1a', new Map([['iu-1', '/api/v1/iu-image/x?v=1']])]]);
    const items = buildStructure(BOOK, QUEUE, POSITION, new Set(['ch-1|sc-1a']), new Map(), t, thumbs);
    const units = items.filter((i) => i.kind === 'unit');
    expect(units.map((u) => [u.label, u.isActive, u.imageUrl])).toEqual([
      ['Unit 1 — Hello world', true, '/api/v1/iu-image/x?v=1'],
      ['Unit 2', false, null],
    ]);
  });

  it('unit fallback id is iu + zero-padded index when the unit has no id', () => {
    const book = { chapters: [{ chapter_id: 'c', display_label: 'Глава', scenes: [{ scene_id: 's', type: 't', units: [{ id: null }] }] }], playback_order: [sc('s', 'Сцена 1', 'c')] };
    const items = buildStructure(book, null, POSITION, new Set(['c|s']), new Map(), t);
    expect(items[2]).toMatchObject({ kind: 'unit', unitId: 'iu0000' });
  });

  it('scene caption: server label + title; style → "… — type (style)"', () => {
    const book = {
      chapters: [{ chapter_id: 'c', display_label: 'Пролог', scenes: [{ scene_id: 's1', display_label: 'Сцена 1', type: 'dialogue', style: 'noir', units: [] }] }],
      playback_order: [sc('s1', 'Сцена 1', 'c')],
    };
    expect(buildStructure(book, null, POSITION, new Set(), new Map(), t)[1].label).toBe('Сцена 1 — dialogue (noir)');
  });

  it('empty book → empty tree', () => {
    expect(buildStructure({ chapters: null, playback_order: null }, null, POSITION, new Set(), new Map(), t)).toEqual([]);
  });

  it('position caption from the server labels: scene / page / none', () => {
    expect(positionCaption(BOOK, POSITION, t)).toBe('ЧАСТЬ ПЕРВАЯ · Глава первая — Утро / Сцена 1 — Пробуждение / Unit 1');
    expect(positionCaption(BOOK, { ...NO_POS, chapterId: '_pages', sceneId: 'pg-part' }, t)).toBe('Титул: ЧАСТЬ ПЕРВАЯ');
    expect(positionCaption(BOOK, { ...NO_POS, chapterId: 'ch-2', sceneId: 'sc-2a' }, t)).toBe('Сцена 1 / Unit 1');
    expect(positionCaption(BOOK, NO_POS, t)).toBe('No position selected');
  });
});

// ── Component behavior through the ports ─────────────────────────────────

describe('NavigatePage (ports-injected)', () => {
  it('loads the book and the queue via HttpPort.getJson and shows the rows', async () => {
    const { ports, fakes } = makePorts({ bookId: 'b-9' });
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/book/b-9'));
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/book/b-9/playback-queue'));
    await vi.waitFor(() => expect(screen.getByText('Обложка')).toBeTruthy());
    await vi.waitFor(() => expect(screen.getAllByText('not generated').length).toBeGreaterThan(0));
  });

  it('empty state when no book is open (bookId = "") — no fetch', async () => {
    const { ports, fakes } = makePorts({ bookId: '' });
    render(<NavigatePage ports={ports} />);
    expect(fakes.getJson).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.getByText('No book loaded')).toBeTruthy());
  });

  it('auto-expands the current scene; thumbnails come from the storyboard image.url (versioned URL)', async () => {
    const { ports, fakes } = makePorts();
    ports.position.position.value = POSITION;
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(screen.getAllByText(unitText('[line] Unit 1 — Hello world')).length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/scene/b-1/ch-1/sc-1a/storyboard?v=a1.b1'));
    await vi.waitFor(() => {
      const img = document.querySelector('img.nav-item__thumb') as HTMLImageElement | null;
      expect(img?.getAttribute('src')).toBe('/api/v1/iu-image/b-1/ch-1/sc-1a/iu-1?v=i7');
    });
    // the unit whose picture is pending shows the image-off icon
    expect(screen.getAllByTestId('icon-image-off').length).toBe(1);
  });

  it('follows a position change: new scene auto-expands, old one collapses', async () => {
    const { ports } = makePorts();
    ports.position.position.value = POSITION;
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(screen.getAllByText(unitText('[line] Unit 1 — Hello world')).length).toBeGreaterThan(0));
    act(() => { ports.position.position.value = { ...POSITION, sceneId: 'sc-1b', unitId: 'iu-3' }; });
    await vi.waitFor(() => expect(screen.getAllByText(unitText('Unit 1 — Narrative')).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(/Hello world/).length).toBe(0);
  });

  it('position bar shows the server labels', async () => {
    const { ports } = makePorts();
    ports.position.position.value = POSITION;
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(screen.getByText('ЧАСТЬ ПЕРВАЯ · Глава первая — Утро / Сцена 1 — Пробуждение / Unit 1')).toBeTruthy());
  });

  it('chapter tap toggles the chapter; scene tap opens units', async () => {
    const { ports } = makePorts();
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(screen.getByText('Глава вторая')).toBeTruthy());
    expect(screen.queryAllByText('Сцена 1 (narration)').length).toBe(1); // only the body chapter's scene
    fireEvent.click(screen.getByText('Глава вторая'));
    expect(screen.queryAllByText('Сцена 1 (narration)').length).toBe(2);
    fireEvent.click(screen.getByText('ЧАСТЬ ПЕРВАЯ · Глава первая — Утро'));
    fireEvent.click(screen.getByText('Сцена 1 — Пробуждение (dialogue)'));
    expect(screen.getAllByText(unitText('[line] Unit 1 — Hello world')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Глава вторая'));
    expect(screen.queryAllByText('Сцена 1 (narration)').length).toBe(1);
  });

  it('page tap → position on the page pair + seek; mobile → /play', async () => {
    const { ports, fakes } = makePorts({ isDesktop: false });
    render(<NavigatePage ports={ports} />);
    fireEvent.click(await vi.waitFor(() => screen.getByText('Обложка')));
    expect(fakes.navigateTo).toHaveBeenCalledWith({ chapterId: '_pages', sceneId: 'pg-cover', unitId: null, unitIndex: 0 });
    expect(fakes.seekToPosition).toHaveBeenCalledWith('_pages', 'pg-cover', 0, null);
    expect(fakes.navigateToPlay).toHaveBeenCalledTimes(1);
  });

  it('mobile unit tap → navigateTo + seek + /play', async () => {
    const { ports, fakes } = makePorts({ isDesktop: false });
    ports.position.position.value = POSITION;
    render(<NavigatePage ports={ports} />);
    const unit = await vi.waitFor(() => screen.getAllByText(unitText('[line] Unit 1 — Hello world'))[0]);
    fireEvent.click(unit);
    expect(fakes.navigateTo).toHaveBeenCalledWith({ chapterId: 'ch-1', sceneId: 'sc-1a', unitId: 'iu-1', unitIndex: 0 });
    expect(fakes.seekToPosition).toHaveBeenCalledWith('ch-1', 'sc-1a', 0, 'iu-1');
    expect(fakes.navigateToPlay).toHaveBeenCalledTimes(1);
  });

  it('desktop unit tap → select only; double-click and the play button → /play', async () => {
    const { ports, fakes } = makePorts({ isDesktop: true });
    ports.position.position.value = POSITION;
    render(<NavigatePage ports={ports} />);
    const unit = await vi.waitFor(() => screen.getAllByText(unitText('[line] Unit 1 — Hello world'))[0]);
    fireEvent.click(unit);
    expect(fakes.navigateToPlay).not.toHaveBeenCalled();
    fireEvent.dblClick(unit);
    expect(fakes.navigateToPlay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTitle('Open in Player'));
    expect(fakes.navigateToPlay).toHaveBeenCalledTimes(2);
  });

  it('reload triggers: playbackPrepared for the same book re-reads book + queue; another book does not', async () => {
    const { ports, fakes } = makePorts();
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(fakes.onPlaybackPrepared).toHaveBeenCalled());
    const handler = fakes.onPlaybackPrepared.mock.calls[0][0];
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/book/b-1/playback-queue'));
    fakes.getJson.mockClear();
    handler({ bookId: 'b-1', buildId: 'bd-1' });
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/book/b-1/playback-queue'));
    expect(fakes.bookCalls()).toBe(1);
    fakes.getJson.mockClear();
    handler({ bookId: 'other', buildId: 'bd-1' });
    expect(fakes.getJson).not.toHaveBeenCalled();
  });

  it('invalidation trigger: EXTERNAL event for book:<id> re-fetches; LOCAL and foreign do not', async () => {
    const { ports, fakes } = makePorts();
    render(<NavigatePage ports={ports} />);
    await vi.waitFor(() => expect(fakes.onResourceInvalidated).toHaveBeenCalled());
    const handler = fakes.onResourceInvalidated.mock.calls[0][0];
    await vi.waitFor(() => expect(fakes.getJson).toHaveBeenCalledWith('/book/b-1/playback-queue'));
    fakes.getJson.mockClear();
    handler({ kind: 'LOCAL', resource: 'book:b-1' });
    handler({ kind: 'EXTERNAL', resource: 'book:other' });
    expect(fakes.getJson).not.toHaveBeenCalled();
    handler({ kind: 'EXTERNAL', resource: 'book:b-1' });
    await vi.waitFor(() => expect(fakes.bookCalls()).toBe(1));
  });
});
