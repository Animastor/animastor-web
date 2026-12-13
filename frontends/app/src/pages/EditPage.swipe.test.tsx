// @vitest-environment happy-dom
// The carousel of the phone and the tablet under the finger (EDITOR_LAYOUT_V2.md
// §2): what is a swipe, what is a tap, what is left to the page and the system.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  book: null as unknown,
  post: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
  patch: vi.fn(async (_p: string, _b: unknown): Promise<unknown> => ({})),
  del: vi.fn(async (_p: string): Promise<unknown> => ({})),
}));

vi.mock('../app/desktop', () => ({ useDesktopShell: () => false }));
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
  postJson: h.post, postJsonLong: h.post, patchJson: h.patch, putJson: vi.fn(async () => ({ units: [] })),
  deleteJson: h.del, deleteJsonBody: h.del, postForm: vi.fn(),
}));

import { readFileSync } from 'node:fs';
import { EditPage } from './EditPage';
import { installFakeHistory } from '../app/fakeHistory';
import { activateDraft, clearDraft } from '../features/editor/draftStore';
import { resetEditorPlace } from '../features/editor/editorPlace';
import { editorPlaces } from '../features/editor/editorTestKit';
import { tapeBook } from '../features/editor/tapeFixture';
import { narrator, yura } from '../features/heroes/heroFixtures';
import { clearPosition, navigateTo, position } from '../state/positionStore';

const WIDTH = 360;
const CARD = 160;
const U = 'unit:ch-0/sc-1/iu0001';
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const settle = () => wait(30);
/** Longer than the cards move. */
const arrived = () => wait(260);
let reduced = false;

async function open(chapterId = 'ch-0', sceneId = 'sc-1', unitIndex = 1) {
  navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex });
  const { container: c } = render(<EditPage />);
  await settle();
  const strip = () => c.querySelector<HTMLElement>('.edit-carousel')!;
  Object.defineProperty(c.querySelector('.edit-unit-card--current')!, 'offsetWidth', { configurable: true, value: CARD });
  /** One finger along the points, `step` ms between them; lifted at the last one. */
  const swipe = async (points: Array<[number, number]>, { step = 100, on = strip() as Element, lift = true } = {}) => {
    let time = 1000;
    const send = (type: string, [x, y]: [number, number]) => {
      const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(e, 'timeStamp', { value: time });
      time += step;
      on.dispatchEvent(e);
    };
    await act(async () => {
      send('pointerdown', points[0]);
      for (const p of points.slice(1)) send('pointermove', p);
      if (lift) send('pointerup', points[points.length - 1]);
    });
  };
  return { c, strip, swipe, at: () => position.value.unitIndex, shift: () => strip().style.transform, ...editorPlaces(c, settle) };
}

beforeEach(() => {
  vi.clearAllMocks();
  installFakeHistory();
  reduced = false;
  window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: WIDTH });
  activateDraft('b1'); clearDraft(); resetEditorPlace();
  h.book = Object.assign(tapeBook(), { heroes: [yura, narrator], locations: {} });
  document.documentElement.setAttribute('lang', 'ru');
  Element.prototype.scrollIntoView = () => {};
});
afterEach(async () => { cleanup(); await settle(); clearPosition(); });

describe('a swipe changes the position', () => {
  it('to the right — the previous one, to the left — the next one', async () => {
    const e = await open();
    await e.swipe([[120, 200], [160, 202], [190, 204]]); await arrived();
    expect(e.at()).toBe(0);
    await e.swipe([[240, 200], [200, 202], [170, 204]]); await arrived();
    expect([e.at(), e.shift()]).toEqual([1, '']);
  });

  it('the cards follow the finger; a short slow one brings them back', async () => {
    const e = await open();
    await e.swipe([[200, 200], [185, 200], [170, 200]], { lift: false });
    expect(e.shift()).toBe('translateX(-30px)');
    cleanup();
    const again = await open();
    await again.swipe([[200, 200], [185, 200], [170, 200]]); await arrived();
    expect([again.at(), again.shift()]).toEqual([1, '']);
  });

  it('a quick flick is enough; a finger that stopped is not a flick', async () => {
    const e = await open();
    await e.swipe([[160, 200], [178, 200], [195, 200]], { step: 16 }); await arrived();
    expect(e.at()).toBe(0);
    cleanup();
    const again = await open();
    await again.swipe([[160, 200], [195, 200], [195, 200], [195, 200]], { step: 200 }); await arrived();
    expect(again.at()).toBe(1);
  });

  it.each([
    ['vertical', [[180, 200], [186, 260], [80, 320]]],
    ['from the left edge', [[20, 200], [120, 200], [200, 200]]],
    ['from the right edge', [[340, 200], [240, 200], [150, 200]]],
  ] as Array<[string, Array<[number, number]>]>)('%s — nothing moves', async (_name, points) => {
    const e = await open();
    await e.swipe(points, { lift: false });
    expect(e.shift()).toBe('');
    await e.swipe(points); await arrived();
    expect(e.at()).toBe(1);
  });

  it('the first element: the cards give way a little and return', async () => {
    const e = await open('_pages', 'pg-cover', 0);
    await e.swipe([[120, 200], [200, 200], [220, 200]], { lift: false });
    expect(e.shift()).toBe('translateX(25px)');
    await e.swipe([[120, 200], [200, 200], [220, 200]]); await arrived();
    expect([position.value.sceneId, e.shift()]).toEqual(['pg-cover', '']);
  });

  it('prefers-reduced-motion: at once', async () => {
    reduced = true;
    const e = await open();
    await e.swipe([[120, 200], [160, 200], [200, 200]]);
    expect([e.at(), e.shift(), e.strip().style.transition]).toEqual([0, '', '']);
  });

  it('saves what was typed on the unit that is left', async () => {
    const e = await open();
    const field = await e.reveal(`${U}|image.prompt`);
    field.focus();
    await e.put(`${U}|image.prompt`, 'сад');
    expect(h.patch).not.toHaveBeenCalled();
    await e.swipe([[120, 200], [160, 200], [200, 200]]); await arrived();
    expect(h.patch.mock.calls).toEqual([['/book/b1/scene/ch-0/sc-1', { unit_id: 'iu0001', fields: { 'image.prompt': 'сад' } }]]);
  });
});

describe('a tap stays a tap', () => {
  it('the click that ends a swipe opens nothing; the next one works', async () => {
    const e = await open();
    const next = e.c.querySelector('.edit-unit-card--next')!;
    await e.swipe([[200, 200], [185, 200], [170, 200]], { on: next });
    await act(async () => { fireEvent.click(next); }); await arrived();
    expect(e.at()).toBe(1);
    await act(async () => { fireEvent.click(e.c.querySelector('.edit-unit-card--prev')!); }); await settle();
    expect(e.at()).toBe(0);
  });

  it('a trembling finger is a tap; «⋮» opens its menu and starts no swipe', async () => {
    const e = await open();
    const prev = e.c.querySelector('.edit-unit-card--prev')!;
    await e.swipe([[100, 200], [104, 203]], { on: prev });
    await act(async () => { fireEvent.click(prev); }); await settle();
    expect(e.at()).toBe(0);
    const dots = e.c.querySelector('.card-menu__button')!;
    await e.swipe([[200, 200], [120, 200], [60, 200]], { on: dots }); await arrived();
    expect(e.at()).toBe(0);
    await act(async () => { fireEvent.click(dots); });
    expect(e.c.querySelector('.card-menu__list')).toBeTruthy();
  });
});

describe('the current card', () => {
  it('has the outline of the accent, the neighbours do not; the strip leaves vertical scrolling to the page', async () => {
    const css = readFileSync('src/styles/base.css', 'utf8');
    const rule = (selector: string) => css.split(`\n${selector} {`)[1]!.split('}')[0];
    expect(rule('.edit-unit-card--current')).toContain('border: 2px solid var(--accent)');
    expect(rule('.edit-unit-card')).not.toContain('--accent');
    expect(rule('.edit-carousel')).toContain('touch-action: pan-y');
    const e = await open();
    expect(e.c.querySelectorAll('.edit-unit-card--current')).toHaveLength(1);
  });
});
