// @vitest-environment happy-dom
// Characterization of the editor screen (EDITOR_LAYOUT_V2.md): the markup of
// every place a button opens, the quick block, the carousel, the desktop stage,
// the dialogs, and every request the screen sends. A change of the layout must
// not change a request; a change of behaviour updates the snapshot on purpose.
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
}));
vi.mock('../lib/waveform', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  Waveform: (p: WaveProps) => {
    h.wave = p;
    return <i data-wave={`${p.durationMs}|${p.peaks.length}|${p.selection ? `${p.selection.startMs}-${p.selection.endMs}` : 'none'}|${p.onRangeChange ? 'drag' : 'fixed'}`} />;
  },
}));
vi.mock('../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1'), buildId: signal('build_b1'), onPlaybackPrepared: (fn: (p: unknown) => void) => { h.prepared.push(fn); return () => { h.prepared = h.prepared.filter((f) => f !== fn); }; } };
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
import { editorPlaces } from '../features/editor/editorTestKit';
import type { Button } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { activateDraft, clearDraft, draftCount, promptLimit, setField } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';

const BUTTONS: readonly Button[] = ['unit', 'scene', 'audio', 'chapter', 'heroes', 'locations', 'book'];
/** They open a full-screen view, the others — a sheet or the inspector. */
const SCREENS: readonly Button[] = ['book', 'heroes', 'locations'];
const U = 'unit:ch-0/sc-1/iu0001', S = 'scene:ch-0/sc-1';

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

const type = (el: Element, value: string) => act(async () => { fireEvent.input(el, { target: { value } }); });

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
  const { press: tab, put, reveal, find, close, leave } = editorPlaces(c, settle);
  /** The content of a «кадр» button: the sheet on the phone, the inspector on desktop. */
  const frame = () => (h.desktop ? '.edit-inspector' : '.bottom-sheet');
  const press = async (text: string) => {
    const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent!.trim() === text);
    if (!b) throw new Error(`no button «${text}»: ${[...document.querySelectorAll('.modal button')].map((x) => x.textContent).join('|')}`);
    await click(b);
  };
  const fails = (sel: string) => act(async () => { c.querySelectorAll(`${sel} img`).forEach((i) => fireEvent.error(i)); });
  const take = () => { const calls = h.calls; h.calls = []; return calls; };
  return { c, q, click, tab, put, reveal, find, close, frame, press, leave, fails, take, unmount, html: (sel = '.edit-page') => `\n${markup(q(sel))}\n` };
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

  it.each(BUTTONS)('button «%s»', async (name) => {
    const e = await open();
    await e.tab(name);
    expect(e.html(SCREENS.includes(name) ? '.book-screen' : e.frame())).toMatchSnapshot();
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
    expect(e.html('.edit-quick')).toMatchSnapshot('quick block');
    expect(e.c.querySelector('[data-rail="unit"]')).toBeNull();
    for (const name of ['scene', 'audio'] as const) { await e.tab(name); expect(e.html(e.frame())).toMatchSnapshot(name); }
    expect(e.c.querySelector('.edit-panel--timeline')).toBeNull();
    expect(e.html('.edit-no-audio')).toMatchSnapshot('no narration');
    await act(async () => { navigateTo({ chapterId: 'ch-2', sceneId: 'sc-4', unitId: null, unitIndex: 0 }); });
    await settle();
    await e.tab('chapter');
    expect(e.html(e.frame())).toMatchSnapshot('chapter');
  });

  it('a unit without an id is read-only', async () => {
    delete (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].id;
    const e = await open();
    await e.tab('unit');
    expect(e.html(e.frame())).toMatchSnapshot();
  });

  it('no cover, no manifest, no locations', async () => {
    const b = tapeBook({ cover: false });
    h.book = b;
    const e = await open();
    await e.tab('book');
    expect(e.html('.book-screen__body')).toMatchSnapshot('book');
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
    h.fail = (m) => (m === 'PATCH' ? new TypeError('Failed to fetch') : null); // the long text stays a draft
    const e = await open();
    const speaker = await e.reveal(`${U}|audio.speaker`);
    speaker.focus();
    await e.put(`${U}|audio.speaker`, 'c');
    await e.put(`${U}|audio.speaker`, 'close '.repeat(20));
    expect(e.find(`${U}|audio.speaker`)).toBe(speaker);
    expect(document.activeElement).toBe(speaker);
    expect(speaker.tagName).toBe('INPUT');
    await e.put(`${U}|image.prompt`, 'a long park');
    expect((await e.reveal(`${U}|image.prompt`)).closest('.edit-field')!.querySelector('.edit-field__counter')!.textContent).toBe('11/500');
    // the kind stays for this mount of the editor, through other places too
    await e.tab('scene'); await e.tab('unit');
    expect(e.find(`${U}|audio.speaker`)!.tagName).toBe('INPUT');
    e.unmount();
    const again = await open();
    expect((await again.reveal(`${U}|audio.speaker`)).tagName).toBe('TEXTAREA');
  });

  it('typed participants change the limit of the look blocks at once', async () => {
    const e = await open();
    await e.put(`${S}|participants`, 'anna');
    expect(e.html(e.frame())).toMatchSnapshot();
  });

  it('the same field changed on the server → the conflict note', async () => {
    const e = await open();
    await e.put(`${U}|image.shot`, 'close');
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].image!.shot = 'medium';
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1' })); });
    await settle();
    expect(e.html('.quick-field[data-field="image.shot"]')).toMatchSnapshot();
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
    expect(e.q('.edit-quick').textContent).not.toContain('Позиция не выбрана');
    expect(e.take()).toMatchSnapshot();
    expect(e.html('.edit-page')).toMatchSnapshot('screen');
  });

  const cases: Array<[string, (e: Awaited<ReturnType<typeof open>>) => Promise<void>]> = [
    ['book', async (e) => {
      await e.tab('book');
      for (const f of ['title', 'author', 'language', 'country', 'epoch', 'render_style', 'lighting_default', 'narration_voice']) await e.put(`book|${f}`, `${f}!`);
    }],
    ['chapter', async (e) => { await e.put('chapter:ch-0|title', 'Начало'); }],
    ['scene', async (e) => {
      await e.tab('scene');
      for (const f of ['scene_title', 'type', 'style', 'participants', 'location.id', 'env.time', 'env.lighting', 'env.weather', 'env.mood', 'env.atmosphere', 'env.country', 'env.epoch', 'look_patch.anna.clothes']) {
        await e.put(`${S}|${f}`, f === 'participants' ? 'anna' : `${f}!`);
      }
    }],
    ['audio', async (e) => {
      await e.put(`${S}|audio.voice`, 'yura'); await e.put(`${S}|audio.full_text`, 'Новый\nтекст');
    }],
    ['unit', async (e) => {
      for (const f of ['text', 'audio.speaker', 'audio.text', 'image.shot', 'image.prompt', 'image.negative', 'video.action']) await e.put(`${U}|${f}`, f === 'image.shot' ? 'close' : `${f}!`);
    }],
    ['location', async (e) => {
      for (const f of ['name', 'description', 'environment.time', 'environment.mood']) await e.put(`location:park|${f}`, `${f}!`);
    }],
    ['hero', async (e) => {
      await e.put('hero:yura|name', 'Георгий');
    }],
  ];
  // The bodies are the ones of the former button «Сохранить»: the snapshots did not change.
  it.each(cases)('«Сохранить»: %s', async (target, edit) => {
    // The fields of a unit are in two places; on the phone closing the sheet would save the first ones.
    h.desktop = target === 'unit';
    const e = await open();
    await edit(e);
    expect(draftCount.value).toBeGreaterThan(0);
    e.take();
    await e.leave();
    expect(document.querySelector('.save-result')?.textContent ?? '').toBe('');
    expect(e.take()).toMatchSnapshot();
    expect(draftCount.value).toBe(0);
  });

  it('«Сохранить»: page', async () => {
    const e = await open('_pages', 'pg-cover', 0);
    for (const f of ['text', 'audioText', 'voice', 'style', 'prompt', 'hold']) await e.put(`page:pg-cover|${f}`, f === 'hold' ? '7' : `page:pg-cover|${f}!`);
    e.take();
    await e.leave();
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
  // Chapters — in «Глава» (П8), units and scenes — «⋮» of the current card (§5).
  const choose = async (e: Awaited<ReturnType<typeof open>>, action: string) => {
    if (action.endsWith('chapter')) await e.tab('chapter');
    else { await e.close(); await e.click('.card-menu__button'); }
    await e.click(`[data-action="${action}"]`);
  };

  it.each(['chapter', 'scene', 'unit', 'locations'] as const)('the add dialog of «%s»', async (name) => {
    const e = await open();
    if (name === 'locations') { await e.tab(name); await e.click('.book-screen__add'); } else await choose(e, `add-${name}`);
    expect(e.html('.modal')).toMatchSnapshot('dialog');
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly);
    for (const [i, el] of inputs.entries()) await type(el, i === 0 && name === 'locations' ? 'forest' : 'Новое');
    e.take(); h.player = [];
    const buttons = [...document.querySelectorAll('.modal button')];
    await e.click(buttons[buttons.length - 1]);
    expect(e.take()).toMatchSnapshot('requests');
    expect(position.value).toMatchSnapshot('position');
    expect(document.querySelector('.modal')).toBeNull();
  });

  it('the add module dialog has no name field: POST …/units takes only id', async () => {
    const e = await open();
    await choose(e, 'add-unit');
    expect(document.querySelector('#structure-title')).toBeNull();
    const editable = [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly);
    expect(editable).toHaveLength(0);
    expect(e.html('.modal')).toMatchSnapshot('dialog');
    const buttons = [...document.querySelectorAll('.modal button')];
    e.take();
    await e.click(buttons[buttons.length - 1]);
    expect(e.take()).toMatchSnapshot('requests');
  });

  it.each(['chapter', 'scene', 'unit', 'locations'] as const)('the delete dialog of «%s»', async (name) => {
    if (name === 'scene') {
      const ch = (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!;
      ch.scenes!.push({ scene_id: 'sc-9', units: [{ id: 'iu0000', text: 'ещё' }] } as never);
    }
    const e = await open();
    if (name === 'locations') { await e.tab('locations'); await e.click('[data-entity-id="park"]'); }
    // Edits nothing has saved yet: no field of theirs was left.
    act(() => { setField(U, 'image.shot', 'close', 'wide'); setField('location:park', 'name', 'Сад', 'Парк'); });
    if (name === 'locations') await e.click('.book-screen .edit-card__head button'); else await choose(e, `delete-${name}`);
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
    await e.tab('unit');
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

  it.each([['a scene', 'ch-0', 'sc-1', 1], ['a page', '_pages', 'pg-cover', 0]] as const)('%s without narration: a thin line instead of the track; the track comes with the narration', async (_what, ch, sc, i) => {
    h.fail = (_m, p) => (p.includes('/waveform') ? Object.assign(new Error('audio not ready'), { status: 404 }) : null);
    const e = await open(ch, sc, i);
    const line = e.q('.edit-no-audio');
    expect(line.textContent).toBe('Озвучка ещё не сгенерирована');
    expect(line.querySelector('button')).toBeNull();
    expect(e.c.querySelector('[data-wave], .edit-panel--timeline, .edit-timeline__btn')).toBeNull();
    h.fail = null;
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1' })); }); await settle();
    expect(e.c.querySelector('.edit-no-audio')).toBeNull();
    expect(e.c.querySelector('[data-wave]')).toBeTruthy();
  });

  it('a page silent on purpose, or a failed answer → neither the track nor the line', async () => {
    let e = await open('_pages', 'pg-epi', 0);
    expect(e.c.querySelector('.edit-no-audio, .edit-panel--timeline')).toBeNull();
    cleanup(); clearPosition();
    h.fail = (_m, p) => (p.includes('/waveform') ? Object.assign(new Error('boom'), { status: 500 }) : null);
    e = await open();
    expect(e.c.querySelector('.edit-no-audio, .edit-panel--timeline')).toBeNull();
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
    const negative = await e.reveal(`${U}|image.negative`) as HTMLInputElement;
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes![0].units![1].image!.negative = 'crowd';
    e.take();
    await act(async () => { emitExternal(bookResource('b1')); }); await settle();
    expect(e.find(`${U}|image.negative`)).toBe(negative);
    expect(negative.value).toBe('crowd');
    expect(e.take()).toMatchSnapshot();
  });
});

describe('fixed bugs', () => {
  it('a failed re-read after adding a location is shown', async () => {
    const e = await open();
    await e.tab('locations');
    await e.click('.book-screen__add');
    for (const input of [...document.querySelectorAll<HTMLInputElement>('.modal input')].filter((i) => !i.readOnly)) await type(input, 'forest');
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
    await e.click('.quick-block__more');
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
    h.desktop = false;
    h.holdBook = new Promise<void>((r) => { release = r; });
    navigateTo({ chapterId: 'ch-0', sceneId: 'sc-1', unitId: null, chunkId: null, unitIndex: 1 });
    const { container } = render(<EditPage />);
    await wait(20);
    expect(container.querySelector('.edit-quick .progress')).toBeTruthy();
    act(() => { bookIdSignal.value = ''; });
    release();
    await settle();
    expect(container.querySelector('.edit-quick .progress')).toBeNull();
  });

  it('the delete warning agrees with the gender of chapter and scene', async () => {
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes!.push({ scene_id: 'sc-9', units: [] } as never);
    const e = await open();
    const edit = () => act(() => { setField(U, 'image.shot', 'close', 'wide'); });
    await e.tab('chapter');
    edit();
    await e.click('[data-action="delete-chapter"]');
    expect(document.querySelector('.modal')!.textContent).toContain('правки в ней');
    await e.press('Отмена');
    await e.close();
    edit(); // the closed sheet has saved the first one
    await e.click('.card-menu__button');
    await e.click('[data-action="delete-scene"]');
    expect(document.querySelector('.modal')!.textContent).toContain('правки в ней');
  });

  it('bug 7: the book re-read under the open dialog — the chapter is cleared with the scenes it has now', async () => {
    const e = await open();
    await e.tab('chapter');
    await e.click('[data-action="delete-chapter"]');
    (h.book as BookData).chapters!.find((x) => x.chapter_id === 'ch-0')!.scenes!.push({ scene_id: 'sc-9', units: [] } as never);
    await act(async () => { h.prepared.forEach((f) => f({ bookId: 'b1' })); });
    await settle();
    h.player = [];
    const buttons = [...document.querySelectorAll('.modal button')];
    await e.click(buttons[buttons.length - 1]);
    expect(h.player).toContainEqual(['chapter', 'ch-0', ['sc-1', 'sc-9'], 'build_b1']);
  });
});

it('the fixture is loaded', async () => {
  const e = await open();
  await waitFor(() => expect(e.c.querySelector('.quick-block')).toBeTruthy());
});
