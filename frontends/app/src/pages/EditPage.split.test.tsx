// @vitest-environment happy-dom
// Characterization of the editor screen, written BEFORE EditPage.tsx was split
// into features/editor/* (EDITOR_LAYOUT_V2.md §12, task 3): the markup of every
// tab, the page panel, the carousel, the desktop stage, the dialogs, and every
// request the screen sends. The split must not change one line of the snapshot;
// a later change of behaviour updates it on purpose.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

interface WaveProps {
  peaks: unknown[]; durationMs: number; selection: { startMs: number; endMs: number } | null;
  playbackSignal: { value: number };
  onRangeChange?: (a: number, b: number) => void; onRangeChangeEnd?: (a: number, b: number) => void;
}

const h = vi.hoisted(() => ({
  desktop: false, book: null as unknown, calls: [] as string[], wave: null as unknown,
  prepared: [] as Array<(p: unknown) => void>, fail: null as null | ((method: string, path: string) => unknown),
  player: [] as unknown[],
  holdBook: null as null | Promise<void>,
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => h.desktop }));
vi.mock('@animastor/web-player', () => ({
  seekToPosition: async (...a: unknown[]) => { h.player.push(['seek', ...a]); },
  invalidateDeletedScene: (...a: unknown[]) => { h.player.push(['scene', ...a]); },
  invalidateDeletedChapter: (...a: unknown[]) => { h.player.push(['chapter', ...a]); },
}));
vi.mock('@animastor/web-editor', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  chapterId: () => 'ch-new', sceneId: () => 'sc-new', unitId: () => 'iu-new',
  Waveform: (p: WaveProps) => {
    h.wave = p;
    return <i data-wave={`${p.durationMs}|${p.peaks.length}|${p.selection ? `${p.selection.startMs}-${p.selection.endMs}` : 'none'}|${p.onRangeChange ? 'drag' : 'fixed'}`} />;
  },
}));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: (fn: (p: unknown) => void) => { h.prepared.push(fn); return () => {}; } };
});
vi.mock('../api/client', () => {
  const answer = (method: string, path: string, body?: unknown): unknown => {
    h.calls.push(`${method} ${path}${body === undefined ? '' : ` ${JSON.stringify(body)}`}`);
    const refused = h.fail?.(method, path);
    if (refused) throw refused;
    if (method === 'GET') {
      if (path === '/book/b1') return structuredClone(h.book);
      if (path === '/config') return { limits: { image_prompt_max_chars: 500 } };
      if (path.includes('/waveform')) return { peaks: [{ min: 0, max: 1 }], duration_sec: 3, peak_count: 1 };
      if (path.includes('/timings')) {
        return { total_duration_ms: 3000, units: [
          { unit_id: 'iu0001', scene_order: 1, start_ms: 1000, end_ms: 9000 },
          { unit_id: 'iu0000', scene_order: 0, start_ms: 0, end_ms: 1000 },
        ] };
      }
    }
    if (path.endsWith('/chapters')) return { chapter_id: 'ch-1', scene_id: 'sc-2', unit_id: 'iu0000' };
    if (path.endsWith('/scenes')) return { scene_id: 'sc-3', unit_id: 'iu0000' };
    if (path.endsWith('/units')) return { unit_id: 'iu0001', unit_index: 1 };
    if (method === 'PUT') return { units: (body as { units: unknown[] }).units };
    return {};
  };
  const send = (method: string) => vi.fn(async (path: string, body?: unknown) => answer(method, path, body));
  return {
    mediaUrl: (p: string) => `/api/v1${p}`, ApiError: class extends Error {},
    getJson: vi.fn(async (path: string) => {
      if (path === '/book/b1' && h.holdBook) { const gate = h.holdBook; h.holdBook = null; await gate; }
      return answer('GET', path);
    }),
    postJson: send('POST'), postJsonLong: send('POST'), patchJson: send('PATCH'), putJson: send('PUT'),
    deleteJson: send('DELETE'), deleteJsonBody: send('DELETE'), postForm: vi.fn(),
  };
});

import { EditPage } from './EditPage';
import { installFakeHistory } from '../app/fakeHistory';
import { bookId as bookIdSignal } from '../state/generateStore';
import type { BookData } from '../api/models';
import { yura, narrator } from '../features/heroes/heroFixtures';
import { clearPosition, navigateTo, position } from '../state/positionStore';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftCount, promptLimit } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';

const TABS = ['global', 'chapter', 'scene', 'audio', 'unit', 'heroes', 'locations'] as const;
type Tab = typeof TABS[number];
/** Their tabs open a full-screen view instead of the tab content. */
const SCREENS: readonly Tab[] = ['global', 'heroes', 'locations'];

/** Markup plus what the attributes do not show: the live value / disabled state. */
function markup(el: Element, depth = 0): string {
  const pad = '  '.repeat(depth);
  const attrs = [...el.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) attrs.push(`:value=${JSON.stringify(el.value)}`);
  if ((el as HTMLButtonElement).disabled) attrs.push(':disabled');
  const kids = [...el.childNodes].map((n) => {
    if (n.nodeType === 1) return markup(n as Element, depth + 1);
    const text = n.nodeType === 3 ? n.textContent : '';
    return text ? `${pad}  ${JSON.stringify(text)}` : '';
  }).filter(Boolean);
  return [`${pad}<${[el.tagName.toLowerCase(), ...attrs].join(' ')}>`, ...kids].join('\n');
}

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
/** Until nothing is asked and nothing is redrawn for three rounds: a chain of answers needs more than one. */
async function settle(): Promise<void> {
  let last = ''; let calm = 0;
  while (calm < 3) {
    await wait(10);
    const now = `${h.calls.length}|${h.player.length}|${document.body.innerHTML}`;
    calm = now === last ? calm + 1 : 0;
    last = now;
  }
}

function book(): BookData {
  const b = tapeBook();
  const ch = b.chapters!.find((x) => x.chapter_id === 'ch-0')!;
  ch.title = 'Пролог';
  Object.assign(ch.scenes![0], {
    scene_title: 'Утро', type: 'narration', style: 'oil', participants: ['yura', 'anna'],
    location: { id: 'park', environment: { time: 'day', mood: 'calm' } },
    audio: { voice: 'narrator', full_text: 'Первая строка\nВторая строка' }, full_text_in_sync: false,
    looks: { yura: 'coat' }, look_patch: { anna: { clothes: 'a hat' } },
  });
  Object.assign(ch.scenes![0].units![1], {
    audio: { speaker: 'narrator', text: 'Он вышел в сад.' },
    image: { shot: 'wide', prompt: 'a park', negative: 'people' }, video: { action: 'x'.repeat(90) },
  });
  Object.assign(b, {
    manifest: { book_id: 'b1', vbook_version: '5', created_at: '2026-12-01' },
    bible: { country: 'Россия', epoch: 'XIX', render_rules: { style: 'oil', lighting_default: 'soft' } },
    heroes: [yura, narrator],
    hero_issues: [{ code: 'unknown_participant', hero_id: 'anna', chapter_id: 'ch-0', scene_id: 'sc-1', message: 'нет карточки' }],
    locations: { park: { name: 'Парк', description: 'Аллеи', environment: { time: 'noon' } }, cafe: { name: 'Кафе' } },
  });
  b.book!.defaults = { narration_voice: 'narrator' } as never;
  b.book!.cover!.text = 'Повесть\nИван Петров';
  return b;
}

async function open(chapterId: string | null = 'ch-0', sceneId: string | null = 'sc-1', unitIndex = 1) {
  if (chapterId) navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });
  const { container: c, unmount } = render(<EditPage />);
  await settle();
  const q = (sel: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`no ${sel}`);
    return el;
  };
  const click = async (el: Element | string) => { await act(async () => { fireEvent.click(typeof el === 'string' ? q(el) : el); }); await settle(); };
  const layer = () => c.querySelector('.book-screen');
  // «Глобальные», «Герои», «Локации» open over the editor: back first.
  const tab = async (name: Tab) => {
    while (layer()) await click('.book-screen__back');
    await click(c.querySelectorAll('.edit-tabs__item')[TABS.indexOf(name)]);
  };
  const location = (id: string) => click(`.location-row[data-entity-id="${id}"]`);
  const at = (key: string) => q(`[data-draft-key="${key}"]`) as HTMLInputElement;
  const type = (el: Element, value: string) => act(async () => { fireEvent.input(el, { target: { value } }); });
  const press = async (text: string) => {
    const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent!.trim() === text);
    if (!b) throw new Error(`no button «${text}»: ${[...document.querySelectorAll('.modal button')].map((x) => x.textContent).join('|')}`);
    await click(b);
  };
  const save = () => click(h.desktop ? '.edit-header__save' : '.edit-save');
  const fails = (sel: string) => act(async () => { c.querySelectorAll(`${sel} img`).forEach((i) => fireEvent.error(i)); });
  const take = () => { const calls = h.calls; h.calls = []; return calls; };
  return { c, q, click, tab, location, at, type, press, save, fails, take, unmount, html: (sel = '.edit-page') => `\n${markup(q(sel))}\n` };
}

beforeEach(() => {
  h.desktop = false; h.calls = []; h.prepared = []; h.player = []; h.fail = null; h.wave = null; h.holdBook = null;
  h.book = book();
  installFakeHistory();
  bookIdSignal.value = 'b1';
  activateDraft('b1'); clearDraft(); resetEditorPlace(); promptLimit.value = undefined;
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); clearPosition(); vi.unstubAllGlobals(); });

describe.each([['mobile', false], ['desktop', true]] as const)('markup, %s', (_name, desktop) => {
  beforeEach(() => { h.desktop = desktop; });

  it('the whole screen on a unit', async () => {
    const e = await open();
    expect(e.html()).toMatchSnapshot();
  });

  it.each(TABS)('tab «%s»', async (name) => {
    const e = await open();
    await e.tab(name);
    expect(e.html(SCREENS.includes(name) ? '.book-screen' : '.edit-inspector')).toMatchSnapshot();
  });

  it.each(['pg-cover', 'pg-pro', 'pg-part', 'pg-epi'])('the whole screen on the page %s', async (id) => {
    const e = await open('_pages', id, 0);
    expect(e.html()).toMatchSnapshot();
  });

  it('the pictures are missing: paper, icon, status', async () => {
    for (const [ch, sc, i] of [['_pages', 'pg-cover', 0], ['ch-0', 'sc-1', 0], ['ch-1', 'sc-3', 0]] as const) {
      const e = await open(ch, sc, i);
      await e.fails('.edit-panel--carousel');
      expect(e.html('.edit-panel--carousel')).toMatchSnapshot(`${sc}`);
      cleanup(); clearPosition();
    }
  });

  it('the ends of the tape', async () => {
    const e = await open('ch-2', 'sc-4', 0);
    expect(e.html('.edit-panel--carousel')).toMatchSnapshot();
  });

  it('collapsed panels and expanded again', async () => {
    const e = await open();
    await e.click('.edit-panel--carousel .edit-panel__collapse');
    await e.click('.edit-panel--timeline .edit-panel__collapse');
    expect(e.html('.edit-preview')).toMatchSnapshot('collapsed');
    await e.click('.edit-panel--carousel .edit-panel__strip');
    await e.click('.edit-panel--timeline .edit-panel__strip');
    expect(e.html('.edit-preview')).toMatchSnapshot('expanded');
  });

  it('the zoom, its fallback and Escape', async () => {
    const e = await open();
    await e.click(desktop ? '.edit-stage__zoom' : '.edit-unit-card--current');
    expect(e.html('.zoom-backdrop')).toMatchSnapshot('zoom');
    expect(document.body.style.overflow).toBe('hidden');
    await e.fails('.zoom');
    expect(e.html('.zoom-backdrop')).toMatchSnapshot('failed');
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(document.querySelector('.zoom-backdrop')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('markup, sparse data and states', () => {
  it('a scene without units, looks, participants and timeline; a chapter without a title page', async () => {
    h.fail = (_m, p) => (p.includes('/waveform') ? Object.assign(new Error('none'), { status: 404 }) : null);
    const e = await open('ch-1', 'sc-3', 0);
    for (const name of ['unit', 'scene', 'audio'] as const) { await e.tab(name); expect(e.html('.edit-inspector')).toMatchSnapshot(name); }
    expect(e.c.querySelector('.edit-panel--timeline')).toBeNull();
    await act(async () => { navigateTo({ chapterId: 'ch-2', sceneId: 'sc-4', unitId: null, unitIndex: 0 }); });
    await settle();
    await e.tab('chapter');
    expect(e.html('.edit-inspector')).toMatchSnapshot('chapter');
  });

  it('a unit without an id is read-only', async () => {
    delete (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].id;
    const e = await open();
    expect(e.html('.edit-content')).toMatchSnapshot();
  });

  it('no cover, no manifest, no locations', async () => {
    const b = tapeBook({ cover: false });
    h.book = b;
    const e = await open();
    await e.tab('global');
    expect(e.html('.book-screen__body')).toMatchSnapshot('global');
    await e.tab('locations');
    expect(e.html('.book-screen__body')).toMatchSnapshot('locations');
  });

  it('no book / an unsupported book / a load error', async () => {
    h.fail = (m, p) => (m === 'GET' && p === '/book/b1'
      ? Object.assign(new Error('old'), { status: 422, body: { error: 'unsupported_vbook_version', vbook_version: '3.1', supported: 5 } }) : null);
    let e = await open();
    expect(e.html()).toMatchSnapshot('unsupported');
    cleanup(); clearPosition();
    h.fail = (m, p) => (m === 'GET' && p === '/book/b1' ? Object.assign(new Error('boom'), { status: 500 }) : null);
    e = await open();
    expect(e.html()).toMatchSnapshot('error');
    cleanup(); clearPosition();
    bookIdSignal.value = '';
    e = await open(null);
    expect(e.html()).toMatchSnapshot('no book');
  });
});

describe('fields', () => {
  it('typing keeps the element, the focus and the tag; the counter follows; the kind is chosen on opening', async () => {
    const e = await open();
    const shot = e.at('unit:ch-0/sc-1/iu0001|image.shot');
    shot.focus();
    await e.type(shot, 'c');
    await e.type(shot, 'close '.repeat(20));
    expect(e.at('unit:ch-0/sc-1/iu0001|image.shot')).toBe(shot);
    expect(document.activeElement).toBe(shot);
    expect(shot.tagName).toBe('INPUT');
    const prompt = e.at('unit:ch-0/sc-1/iu0001|image.prompt');
    await e.type(prompt, 'a long park');
    expect(prompt.closest('.edit-field')!.querySelector('.edit-field__counter')!.textContent).toBe('11/500');
    // the kind stays for this mount of the editor, through tabs too
    await e.tab('scene'); await e.tab('unit');
    expect(e.at('unit:ch-0/sc-1/iu0001|image.shot').tagName).toBe('INPUT');
    e.unmount();
    const again = await open();
    expect(again.at('unit:ch-0/sc-1/iu0001|image.shot').tagName).toBe('TEXTAREA');
  });

  it('typed participants change the limit of the look blocks at once', async () => {
    const e = await open();
    await e.tab('scene');
    await e.type(e.at('scene:ch-0/sc-1|participants'), 'anna');
    expect(e.html('.edit-content')).toMatchSnapshot();
  });

  it('the same field changed on the server → the conflict note', async () => {
    const e = await open();
    await e.type(e.at('unit:ch-0/sc-1/iu0001|image.shot'), 'close');
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].image!.shot = 'medium';
    await act(async () => { h.prepared[h.prepared.length - 1]({ bookId: 'b1' }); });
    await settle();
    expect(e.html('.edit-content')).toMatchSnapshot();
  });
});

describe('requests', () => {
  it('opening the editor', async () => {
    const e = await open();
    expect(e.take()).toMatchSnapshot();
  });

  it('opening with no position goes to the first element', async () => {
    const e = await open(null);
    expect(position.value).toMatchObject({ chapterId: '_pages', sceneId: 'pg-cover' });
    // The book of that first element must be loaded, not just the position set.
    expect(e.q('.edit-content').textContent).not.toContain('Позиция не выбрана');
    expect(e.take()).toMatchSnapshot();
    expect(e.html('.edit-page')).toMatchSnapshot('screen');
  });

  const cases: Array<[string, (e: Awaited<ReturnType<typeof open>>) => Promise<void>]> = [
    ['book', async (e) => {
      await e.tab('global');
      for (const f of ['title', 'author', 'language', 'country', 'epoch', 'render_style', 'lighting_default', 'narration_voice']) await e.type(e.at(`book|${f}`), `${f}!`);
    }],
    ['chapter', async (e) => { await e.tab('chapter'); await e.type(e.at('chapter:ch-0|title'), 'Начало'); }],
    ['scene', async (e) => {
      await e.tab('scene');
      for (const f of ['scene_title', 'type', 'style', 'participants', 'location.id', 'env.time', 'env.lighting', 'env.weather', 'env.mood', 'env.atmosphere', 'env.country', 'env.epoch', 'look_patch.anna.clothes']) {
        await e.type(e.at(`scene:ch-0/sc-1|${f}`), f === 'participants' ? 'anna' : `${f}!`);
      }
    }],
    ['audio', async (e) => {
      await e.tab('audio');
      await e.type(e.at('scene:ch-0/sc-1|audio.voice'), 'yura'); await e.type(e.at('scene:ch-0/sc-1|audio.full_text'), 'Новый\nтекст');
    }],
    ['unit', async (e) => {
      for (const f of ['text', 'audio.speaker', 'audio.text', 'image.shot', 'image.prompt', 'image.negative', 'video.action']) await e.type(e.at(`unit:ch-0/sc-1/iu0001|${f}`), `${f}!`);
    }],
    ['location', async (e) => {
      await e.tab('locations'); await e.location('park');
      for (const f of ['name', 'description', 'environment.time', 'environment.mood']) await e.type(e.at(`location:park|${f}`), `${f}!`);
    }],
    ['hero', async (e) => {
      await e.tab('heroes');
      await e.click([...e.c.querySelectorAll('.hero-tile')].find((x) => x.textContent!.includes('Юра'))!);
      await e.type(e.at('hero:yura|name'), 'Георгий');
    }],
  ];
  it.each(cases)('«Сохранить»: %s', async (_target, edit) => {
    const e = await open();
    await edit(e);
    expect(draftCount.value).toBeGreaterThan(0);
    e.take();
    await e.save();
    expect(document.querySelector('.save-result')?.textContent ?? '').toBe('');
    expect(e.take()).toMatchSnapshot();
    expect(draftCount.value).toBe(0);
  });

  it('«Сохранить»: page', async () => {
    const e = await open('_pages', 'pg-cover', 0);
    const fields = [...e.c.querySelectorAll<HTMLInputElement>('.page-editor [data-draft-key]')].filter((f) => f.type !== 'checkbox' && !f.disabled);
    for (const f of fields) await e.type(f, f.dataset.draftKey!.endsWith('|hold') ? '7' : `${f.dataset.draftKey}!`);
    e.take();
    await e.save();
    expect(e.take()).toMatchSnapshot();
  });

  it('the look of the scene is sent at once; a refusal is shown', async () => {
    const e = await open();
    await e.tab('scene');
    e.take();
    const choose = async (value: string) => { await act(async () => { fireEvent.change(e.q('.edit-scene-looks select'), { target: { value } }); }); await settle(); };
    await choose('beard');
    await choose('');
    expect(e.take()).toMatchSnapshot();
    h.fail = (m) => (m === 'POST' ? Object.assign(new Error('отказ'), { status: 409 }) : null);
    await choose('base');
    expect(e.q('.edit-error').textContent).toBe('отказ');
  });
});

describe('add and delete', () => {
  it.each(['chapter', 'scene', 'unit', 'locations'] as const)('the add dialog of «%s»', async (name) => {
    const e = await open();
    await e.tab(name);
    await e.click(name === 'locations' ? '.book-screen__add' : '.edit-entity-table > button');
    expect(e.html('.modal')).toMatchSnapshot('dialog');
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly);
    for (const [i, el] of inputs.entries()) await e.type(el, i === 0 && name === 'locations' ? 'forest' : 'Новое');
    e.take(); h.player = [];
    const buttons = [...document.querySelectorAll('.modal button')];
    await e.click(buttons[buttons.length - 1]);
    expect(e.take()).toMatchSnapshot('requests');
    expect(position.value).toMatchSnapshot('position');
    expect(document.querySelector('.modal')).toBeNull();
  });

  it('the add module dialog has no name field: POST …/units takes only id', async () => {
    const e = await open();
    await e.tab('unit');
    await e.click('.edit-entity-table > button');
    expect(document.querySelector('#structure-title')).toBeNull();
    const editable = [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly);
    expect(editable).toHaveLength(0);
    expect(e.html('.modal')).toMatchSnapshot('dialog');
    const buttons = [...document.querySelectorAll('.modal button')];
    e.take();
    await e.click(buttons[buttons.length - 1]);
    expect(e.take()).toMatchSnapshot('requests');
  });

  it.each([
    ['chapter', '.edit-card__head button'], ['scene', '.edit-card__head button'],
    ['unit', '.edit-section__delete button'], ['locations', '.book-screen .edit-card__head button'],
  ] as const)('the delete dialog of «%s»', async (name, button) => {
    const e = await open();
    await e.type(e.at('unit:ch-0/sc-1/iu0001|image.shot'), 'close');
    await e.tab('locations'); await e.location('park');
    await e.type(e.at('location:park|name'), 'Сад');
    await e.tab(name);
    if (name === 'locations') await e.location('park');
    await e.click(button);
    expect(e.html('.modal')).toMatchSnapshot('dialog');
    const buttons = () => [...document.querySelectorAll('.modal button')];
    h.fail = (m) => (m === 'DELETE' ? Object.assign(new Error('отказ'), { status: 409 }) : null);
    await e.click(buttons()[buttons().length - 1]);
    expect(document.querySelector('.modal')!.textContent).toContain('отказ');
    h.fail = null; e.take(); h.player = [];
    await e.click(buttons()[buttons().length - 1]);
    expect([...e.take(), ...h.player]).toMatchSnapshot('requests');
    expect(position.value).toMatchSnapshot('position');
    expect(draftCount.value).toBe(1);
    expect(document.querySelector('.modal')).toBeNull();
  });
});

describe('navigation and timeline', () => {
  it('the cards, the arrows and the rail move one position', async () => {
    h.desktop = true;
    const e = await open('ch-0', 'sc-1', 0);
    const where = () => `${position.value.sceneId}:${position.value.unitIndex}`;
    const seen: string[] = [];
    await act(async () => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); }); await settle(); seen.push(where());
    const nav = e.c.querySelectorAll('.edit-header__nav-btn');
    await e.click(nav[1]); seen.push(where());
    await e.click(nav[0]); seen.push(where());
    await e.click(e.c.querySelectorAll('.edit-stage__thumb')[0]); seen.push(where());
    await act(async () => { fireEvent.keyDown(e.c.querySelector('textarea')!, { key: 'ArrowLeft' }); }); await settle(); seen.push(where());
    expect(seen).toMatchSnapshot();
    expect(h.player).toMatchSnapshot('player');
  });

  it('dragging moves the selection and the duration at once, then PUT /timings; reset brings the times back', async () => {
    const e = await open();
    const wave = () => h.wave as WaveProps;
    const seen = () => [e.q('[data-wave]').dataset.wave, e.q('.edit-section__meta').textContent];
    const log: unknown[] = [seen()];
    e.take();
    await act(async () => { wave().onRangeChange!(1500, 2500); });
    log.push(seen(), e.take());
    await act(async () => { wave().onRangeChangeEnd!(1500, 2500); }); await settle();
    log.push(seen(), e.take());
    await e.click([...e.c.querySelectorAll('.edit-timeline__btn')].pop()!);
    log.push(seen(), e.take());
    await act(async () => { navigateTo({ unitIndex: 0 }); }); await settle();
    log.push(seen(), e.take());
    expect(log).toMatchSnapshot();
  });

  it('play / stop: the range of the unit, the whole page, the collapse', async () => {
    const audios: Array<Record<string, unknown>> = [];
    vi.stubGlobal('Audio', class {
      readyState = 1; duration = 3; currentTime = 0; paused = true; onended: null | (() => void) = null;
      constructor(public src: string) { audios.push(this as never); }
      play() { this.paused = false; return Promise.resolve(); }
      pause() { this.paused = true; }
      load() {} removeAttribute() { this.src = ''; } addEventListener() {} removeEventListener() {}
    });
    const e = await open();
    const button = () => e.q('.edit-timeline__btn');
    const log: unknown[] = [];
    const note = (what: string) => log.push([what, button().getAttribute('aria-label'), (h.wave as WaveProps).playbackSignal.value, ...audios.map((a) => `${a.src}|${a.currentTime}|${a.paused}`)]);
    await e.click(button()); note('play');
    audios[0].currentTime = 2.9; await wait(60); note('inside');
    audios[0].currentTime = 3; await wait(60); note('end');
    await e.click(button()); await e.click(button()); note('stopped');
    await e.click(button());
    await e.click('.edit-panel--timeline .edit-panel__collapse'); note('collapsed');
    await act(async () => { navigateTo({ chapterId: '_pages', sceneId: 'pg-cover', unitId: null, unitIndex: 0 }); }); await settle();
    await e.click(button()); note('page');
    await act(async () => { (audios[audios.length - 1].onended as () => void)(); }); note('page ended');
    expect(log).toMatchSnapshot();
  });

  it('a change made elsewhere is read quietly: the field keeps its element', async () => {
    const { emitExternal, bookResource } = await import('../state/resourceInvalidations') as unknown as
      { emitExternal: (r: string) => void; bookResource: (b: string) => string };
    const e = await open();
    const shot = e.at('unit:ch-0/sc-1/iu0001|image.shot');
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].image!.shot = 'medium';
    e.take();
    await act(async () => { emitExternal(bookResource('b1')); }); await settle();
    expect(e.at('unit:ch-0/sc-1/iu0001|image.shot')).toBe(shot);
    expect(shot.value).toBe('medium');
    expect(e.take()).toMatchSnapshot();
  });

  it('the tab strip: the arrows scroll, the selected tab is centred', async () => {
    const scrolls: unknown[] = [];
    Element.prototype.scrollBy = function (o: unknown) { scrolls.push(['by', o]); } as never;
    Element.prototype.scrollTo = function (o: unknown) { scrolls.push(['to', o]); } as never;
    const size = (name: string, of: (el: Element) => number) => vi.spyOn(HTMLElement.prototype, name as never, 'get').mockImplementation(function (this: Element) { return of(this); } as never);
    const strip = (el: Element) => el.classList.contains('edit-tabs__scroll-x');
    const spies = [size('clientWidth', (el) => (strip(el) ? 300 : 0)), size('scrollWidth', (el) => (strip(el) ? 700 : 0)), size('offsetWidth', () => 100)];
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const i = [...(this.parentElement?.children ?? [])].indexOf(this);
      return { left: this.classList.contains('edit-tabs__item') ? i * 100 : 0 } as DOMRect;
    });
    try {
      const e = await open();
      const arrows = () => [...e.c.querySelectorAll('.edit-tabs__scroll')].map((b) => (b as HTMLButtonElement).disabled);
      scrolls.push(arrows());
      await e.click(e.c.querySelectorAll('.edit-tabs__scroll')[1]);
      await e.tab('audio');
      await e.tab('chapter');
      expect(scrolls).toMatchSnapshot();
    } finally { [...spies, rect].forEach((s) => s.mockRestore()); }
  });
});

describe('fixes found before the split', () => {
  it('a failed re-read after adding a location is shown', async () => {
    const e = await open();
    await e.tab('locations');
    await e.click('.book-screen__add');
    for (const input of [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly)) await e.type(input, 'forest');
    h.fail = (m, p) => (m === 'GET' && p === '/book/b1' ? new Error('нет связи') : null);
    const buttons = [...document.querySelectorAll('.modal button')];
    await e.click(buttons[buttons.length - 1]);
    expect(e.q('.edit-error').textContent).toBe('Не удалось загрузить данные книги');
  });

  it('a failed re-read after changing a look is shown', async () => {
    const e = await open();
    await e.tab('scene');
    h.fail = (m, p) => (m === 'GET' && p === '/book/b1' ? new Error('нет связи') : null);
    await act(async () => { fireEvent.change(e.q('.edit-scene-looks select'), { target: { value: 'beard' } }); });
    await settle();
    expect(e.q('.edit-error').textContent).toBe('Не удалось загрузить данные книги');
  });

  it('a failed re-read after deleting the cover is shown', async () => {
    const e = await open('_pages', 'pg-cover', 0);
    h.fail = (m, p) => (m === 'GET' && p === '/book/b1' ? new Error('нет связи') : null);
    await e.click('.cover-controls button.btn--danger');
    const buttons = [...document.querySelectorAll('.modal button')];
    await e.click(buttons[buttons.length - 1]);
    expect(e.q('.edit-error').textContent).toBe('Не удалось загрузить данные книги');
  });

  it('leaving the editor stops the sound', async () => {
    const audios: Array<Record<string, unknown>> = [];
    vi.stubGlobal('Audio', class {
      readyState = 1; duration = 3; currentTime = 0; paused = true; onended: null | (() => void) = null;
      constructor(public src: string) { audios.push(this as never); }
      play() { this.paused = false; return Promise.resolve(); }
      pause() { this.paused = true; }
      load() {} removeAttribute() { this.src = ''; } addEventListener() {} removeEventListener() {}
    });
    const e = await open();
    await e.click('.edit-timeline__btn');
    expect(audios[0].paused).toBe(false);
    e.unmount();
    expect(audios[0].paused).toBe(true);
    expect(audios[0].src).toBe('');
  });

  it('closing the book during a load clears the progress bar', async () => {
    let release = () => {};
    h.holdBook = new Promise<void>((r) => { release = r; });
    navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
    const { container } = render(<EditPage />);
    await wait(20);
    expect(container.querySelector('.edit-content .progress')).toBeTruthy();
    act(() => { bookIdSignal.value = ''; });
    release();
    await settle();
    expect(container.querySelector('.edit-content .progress')).toBeNull();
  });

  it('the tab scroll buttons have translated labels', async () => {
    const e = await open();
    const labels = () => [...e.c.querySelectorAll('.edit-tabs__scroll')].map((b) => b.getAttribute('aria-label'));
    expect(labels()).toEqual(['Прокрутить вкладки влево', 'Прокрутить вкладки вправо']);
    e.unmount();
    document.documentElement.setAttribute('lang', 'en');
    const en = await open();
    const enLabels = [...en.c.querySelectorAll('.edit-tabs__scroll')].map((b) => b.getAttribute('aria-label'));
    expect(enLabels).toEqual(['Scroll tabs left', 'Scroll tabs right']);
  });

  it('the delete warning agrees with the gender of chapter and scene', async () => {
    const e = await open();
    await e.type(e.at('unit:ch-0/sc-1/iu0001|image.shot'), 'close');
    await e.tab('chapter');
    await e.click('.edit-card__head button');
    expect(document.querySelector('.modal')!.textContent).toContain('правки в ней');
    await e.click([...document.querySelectorAll('.modal button')].find((b) => b.textContent!.trim() === 'Отмена')!);
    await e.tab('scene');
    await e.click('.edit-card__head button');
    expect(document.querySelector('.modal')!.textContent).toContain('правки в ней');
  });
});

it('the fixture is loaded', async () => {
  const e = await open();
  await waitFor(() => expect(e.c.querySelector('.edit-tabs')).toBeTruthy());
});
