// @vitest-environment happy-dom
// The carousel of the phone and the tablet (EDITOR_LAYOUT_V2.md §2, §7.1): three
// slots of fixed width, the current one in the middle and larger; a card has the
// proportions of its picture inside its slot, without a picture — 3:4.
// happy-dom has no layout: the sizes are counted from the rules of base.css.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/preact';
import type { BookUnit } from '../../../api/models';
import type { TapeItem } from '../editorTape';
import { Carousel } from './Carousel';

vi.mock('../../../api/client', () => ({ mediaUrl: (p: string) => `/api/v1${p}` }));

const css = readFileSync('src/styles/base.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Window { w: number; h: number }
const matches = (query: string, { w, h }: Window): boolean => query.split(' and ').every((part) => {
  const [, name, value] = /\(([\w-]+):\s*([^)]+)\)/.exec(part) ?? [];
  if (name === 'min-width') return w >= parseFloat(value);
  if (name === 'max-width') return w <= parseFloat(value);
  if (name === 'orientation') return (value === 'landscape') === w > h;
  return false;
});
/** The declarations of one selector in this window, later rules over earlier ones. */
function rule(selector: string, win: Window): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (text: string): void => {
    for (let at = 0; ;) {
      const open = text.indexOf('{', at);
      if (open < 0) return;
      let end = open + 1;
      for (let depth = 1; depth > 0; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
      const head = text.slice(at, open).trim();
      const body = text.slice(open + 1, end - 1);
      if (head.startsWith('@media')) { if (matches(head.slice(6), win)) walk(body); }
      else if (head === selector) for (const d of body.split(';')) {
        const colon = d.indexOf(':');
        if (colon > 0) out[d.slice(0, colon).trim()] = d.slice(colon + 1).trim();
      }
      at = end;
    }
  };
  walk(css);
  return out;
}
/** px of a CSS length with calc / min / clamp, var(), and the units of the carousel. */
function px(value: string, vars: Record<string, string>, win: Window, box: Window): number {
  let text = value;
  while (text.includes('var(')) text = text.replace(/var\((--[\w-]+)(?:,\s*([^()]+))?\)/, (_, name: string, other: string) => `(${vars[name] ?? other})`);
  const units: Record<string, number> = { rem: 16, px: 1, dvh: win.h / 100, cqw: box.w / 100, cqh: box.h / 100 };
  text = text.replace(/([\d.]+)(rem|px|dvh|cqw|cqh)/g, (_, n: string, u: string) => `(${Number(n) * units[u]})`)
    .replace(/calc/g, '').replace(/min/g, 'Math.min').replace(/clamp/g, 'clamp');
  return new Function('clamp', `return ${text}`)((a: number, b: number, c: number) => Math.max(a, Math.min(b, c))) as number;
}

/** The outer sizes of the slots and the cards; `box` — the column of the carousel. */
function sizes(win: Window, box: Window, current: number | null, side: number | null) {
  const row: Record<string, string> = { ...rule('.edit-carousel', win), ...(current ? { '--current-ar': String(current) } : {}) };
  const slot = px('var(--slot)', row, win, box);
  const card = (own: Record<string, string>, ratio: number | null) => {
    const vars: Record<string, string> = { ...row, ...rule('.edit-unit-card', win), ...own, ...(ratio ? { ...rule('.edit-unit-card--aspect', win), '--card-ar': String(ratio) } : {}) };
    const line = px('var(--line)', vars, win, box) * 2;
    const width = px(vars.width, vars, win, box);
    return { w: width + line, h: width / px(vars['aspect-ratio'], vars, win, box) + line };
  };
  return {
    slot, middle: slot * Number(row['--part']), gap: px('var(--gap)', row, win, box), max: px('var(--carousel-max)', row, win, box),
    current: card(rule('.edit-unit-card--current', win), current), side: card({}, side),
  };
}

const item = (key: string, sceneId = 'sc-1'): TapeItem => ({
  kind: 'unit', key, chapterId: 'ch-0', sceneId, unit: { id: key } as BookUnit, unitIndex: 0,
});
/** The browser reports the picture's size after it has been decoded. */
function loaded(img: Element, width: number, height: number): void {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
  fireEvent.load(img);
}
const show = (prev: TapeItem | null, current: TapeItem | null, next: TapeItem | null) => (
  <Carousel bid="b1" bld="build_b1" imageOf={() => ({ stale: false, noReference: false, version: null })} prev={prev} current={current} next={next} onStep={() => {}} onZoom={() => {}} />
);
const card = (c: Element, kind: string) => c.querySelector<HTMLElement>(`.edit-unit-card--${kind}`)!;
const ar = (el: HTMLElement, name = '--card-ar') => el.style.getPropertyValue(name);

afterEach(cleanup);

// [window, the width and the height of the carousel's column]
const WINDOWS: Array<[string, Window, Window]> = [
  ['1024×640, landscape', { w: 1024, h: 640 }, { w: 548, h: 385 }],
  ['1179×820, landscape', { w: 1179, h: 820 }, { w: 633, h: 565 }],
  ['820×1180', { w: 820, h: 1180 }, { w: 804, h: 0 }],
  ['360×740', { w: 360, h: 740 }, { w: 344, h: 0 }],
  ['740×360, a phone on its side', { w: 740, h: 360 }, { w: 724, h: 0 }],
];
const PICTURES: Array<[string, number | null]> = [['no picture', null], ['9:16', 9 / 16], ['3:2', 3 / 2], ['1:1', 1]];

describe.each(WINDOWS)('%s', (_name, win, box) => {
  it('three fixed slots fill the width, equal at the sides: the current card is in the middle', () => {
    const s = sizes(win, box, null, null);
    expect(2 * s.slot + s.middle + 2 * s.gap).toBeCloseTo(box.w - 8, 3); // nothing is cut by the edges
    const row = rule('.edit-carousel', win);
    expect(row['grid-template-columns']).toBe('var(--slot) calc(var(--slot) * var(--part)) var(--slot)');
    expect([row['justify-content'], row['justify-items'], row['align-items']]).toEqual(['center', 'center', 'center']);
    expect(s.middle / s.slot).toBeGreaterThanOrEqual(1.8);
  });

  it.each(PICTURES.flatMap(([a, x]) => PICTURES.map(([b, y]) => [a, b, x, y] as const)))(
    'current: %s, neighbour: %s — inside the slots, the current one is larger', (_a, _b, current, side) => {
      const s = sizes(win, box, current, side);
      expect(s.current.w).toBeLessThanOrEqual(s.middle + 0.01);
      expect(s.current.h).toBeLessThanOrEqual(s.max + 0.01);
      expect(s.side.w).toBeLessThanOrEqual(s.slot + 0.01);
      expect(s.side.h).toBeLessThanOrEqual(s.current.h + 0.5);
      expect(s.side.w).toBeLessThanOrEqual(s.current.w * 0.8 + 0.01);
      expect(s.side.w * s.side.h).toBeLessThan(s.current.w * s.current.h * 0.8);
    });

  it('a card without a picture is 3:4', () => {
    const s = sizes(win, box, null, null);
    for (const [c, line] of [[s.side, 2], [s.current, 4]] as const) expect((c.w - line) / (c.h - line)).toBeCloseTo(0.75, 4);
  });
});

describe('the height of the carousel', () => {
  it('portrait — 40 % of the window (П7); landscape — what the column leaves, at most 55 %', () => {
    const max = (win: Window, box: Window) => sizes(win, box, null, null).max;
    expect(max({ w: 820, h: 1180 }, { w: 804, h: 0 })).toBe(472);
    expect(max({ w: 360, h: 740 }, { w: 344, h: 0 })).toBe(296);
    expect(max({ w: 1024, h: 640 }, { w: 548, h: 385 })).toBe(385 - 152 - 28);
    expect(max({ w: 1024, h: 640 }, { w: 548, h: 600 })).toBe(352);
    expect(max({ w: 1024, h: 420 }, { w: 548, h: 165 })).toBe(128); // low window: the column scrolls
  });
});

describe('the collapse button', () => {
  it.each(WINDOWS)('%s: stands above the cards and covers none of them', (_name, win, box) => {
    const button = { ...rule('.edit-panel__collapse', win), ...rule('.edit-panel--carousel .edit-panel__collapse', win) };
    const bottom = parseFloat(button.top) * 16 + px(button.height, {}, win, box);
    expect(bottom).toBeLessThanOrEqual(px(rule('.edit-carousel', win)['margin-top'], rule('.edit-carousel', win), win, box));
  });
});

describe('two columns', () => {
  const columns = (w: number, h: number) => rule('.edit-preview', { w, h })['grid-template-columns'] !== undefined;
  it.each([[1024, 640, true], [900, 600, true], [1179, 820, true], [1180, 820, false], [1280, 800, false], [899, 600, false], [820, 1180, false], [1024, 1366, false], [1000, 1000, false], [360, 740, false], [740, 360, false]])(
    '%i×%i: %s', (w, h, two) => { expect(columns(w, h)).toBe(two); });

  it('each column scrolls by itself; the place line is as wide as the window', () => {
    const win = { w: 1024, h: 640 };
    expect(rule('.edit-preview', win)).toMatchObject({ display: 'grid', overflow: 'hidden' });
    expect(rule('.edit-preview__frame', win)).toMatchObject({ display: 'flex', overflow: 'hidden auto', 'container-type': 'size' });
    expect(rule('.edit-quick', win).overflow).toBe('hidden auto');
    expect(rule('.edit-place', win)['max-width']).toBe('none');
    expect(rule('.edit-preview__frame', { w: 820, h: 1180 }).display).toBe('contents');
  });
});

describe('a card takes the proportions of its picture', () => {
  it.each([['9:16', 1080, 1920], ['3:2', 1536, 1024]])('%s: the ratio is on the card, and on the row for the neighbours', (_n, w, h) => {
    const { container: c } = render(show(null, item('iu1'), null));
    loaded(card(c, 'current').querySelector('img')!, w, h);
    expect(Number(ar(card(c, 'current')))).toBeCloseTo(w / h, 6);
    expect(Number(ar(c.querySelector<HTMLElement>('.edit-carousel')!, '--current-ar'))).toBeCloseTo(w / h, 6);
  });

  it('the neighbour that becomes the current card keeps its proportions; the one without a picture has none', () => {
    const { container: c, rerender } = render(show(null, item('iu1'), item('iu2')));
    loaded(card(c, 'next').querySelector('img')!, 1080, 1920);
    expect(ar(card(c, 'current'))).toBe('');
    rerender(show(item('iu1'), item('iu2'), null));
    expect(Number(ar(card(c, 'current')))).toBeCloseTo(9 / 16, 6);
    expect(ar(card(c, 'prev'))).toBe('');
    // the same unit id in another scene is another picture
    rerender(show(null, item('iu2', 'sc-9'), null));
    expect(ar(card(c, 'current'))).toBe('');
  });

  it('a picture that is gone: the card is 3:4 again', () => {
    const { container: c } = render(show(null, item('iu1'), null));
    const img = card(c, 'current').querySelector('img')!;
    loaded(img, 1536, 1024);
    fireEvent.error(img);
    expect([ar(card(c, 'current')), card(c, 'current').classList.contains('edit-unit-card--aspect')]).toEqual(['', false]);
  });

});
