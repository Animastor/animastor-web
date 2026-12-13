// @vitest-environment happy-dom
// The cards of the phone and the tablet take the proportions of their own
// picture (EDITOR_LAYOUT_V2.md §2): a tall 9:16 card is narrow, a wide 3:2 card
// is flat, and the П7 cap of 40 % of the window height is a max-width that
// follows the same ratio.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/preact';
import type { BookUnit } from '../../../api/models';
import type { TapeItem } from '../editorTape';
import { CarouselCard } from './CarouselCard';

vi.mock('../../../api/client', () => ({ mediaUrl: (p: string) => `/api/v1${p}` }));

const item = (key: string): TapeItem => ({
  kind: 'unit', key, chapterId: 'ch-0', sceneId: 'sc-1',
  unit: { id: 'iu0001' } as BookUnit, unitIndex: 0,
});

/** The browser reports the picture's size after it has been decoded. */
function loaded(img: Element, width: number, height: number): void {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
  fireEvent.load(img);
}

function cardOf(kind: 'prev' | 'current' | 'next') {
  const { container } = render(
    <CarouselCard kind={kind} bid="b1" bld="build_b1" item={item(`ch-0:sc-1:${kind}`)} onClick={() => {}} />,
  );
  return container.querySelector<HTMLElement>('.edit-unit-card')!;
}

afterEach(cleanup);

describe('a card takes the proportions of its picture', () => {
  it('a vertical 9:16 picture — the width / height ratio is 9 / 16', () => {
    const card = cardOf('current');
    loaded(card.querySelector('img')!, 1080, 1920);
    expect(card.classList.contains('edit-unit-card--aspect')).toBe(true);
    expect(Number(card.style.getPropertyValue('--card-ar'))).toBeCloseTo(9 / 16, 6);
  });

  it('a horizontal 3:2 picture — the width / height ratio is 3 / 2', () => {
    const card = cardOf('prev');
    loaded(card.querySelector('img')!, 1536, 1024);
    expect(Number(card.style.getPropertyValue('--card-ar'))).toBeCloseTo(3 / 2, 6);
  });

  it('the ratio follows the picture that is on screen now', () => {
    const { container, rerender } = render(
      <CarouselCard kind="current" bid="b1" bld="build_b1" item={item('a')} onClick={() => {}} />,
    );
    loaded(container.querySelector('img')!, 1080, 1920);
    rerender(<CarouselCard kind="current" bid="b1" bld="build_b1" item={item('b')} onClick={() => {}} />);
    expect(container.querySelector<HTMLElement>('.edit-unit-card')!.classList.contains('edit-unit-card--aspect')).toBe(false);
  });

  it('a card without a picture keeps its slot and its floor', () => {
    const { container } = render(
      <CarouselCard kind="current" bid="b1" bld="build_b1" item={null} onClick={() => {}} />,
    );
    const card = container.querySelector<HTMLElement>('.edit-unit-card')!;
    expect(card.classList.contains('edit-unit-card--aspect')).toBe(false);
    expect(card.style.getPropertyValue('--card-ar')).toBe('');
  });
});

describe('the П7 cap uses that ratio', () => {
  const css = readFileSync('src/styles/base.css', 'utf8');

  it('the cap is a max-width of 40 % of the window height times the ratio', () => {
    expect(css).toContain('.edit-carousel > .edit-unit-card--aspect,');
    expect(css).toContain('.edit-carousel__current--aspect {');
    expect(css).toContain('max-width: calc(40dvh * var(--card-ar));');
  });

  it('a capped card has no empty strip below the picture', () => {
    expect(css).toContain('.edit-carousel__current > .edit-unit-card--aspect {');
    expect(css).toContain('min-height: 0;');
  });

  it('«⋮» is under the collapse button of the carousel', () => {
    const z = (selector: string) => Number(/z-index:\s*(\d+)/.exec(css.split(`\n${selector} {`)[1]!.split('}')[0])![1]);
    expect(z('.edit-panel__collapse')).toBeGreaterThan(z('.card-menu'));
  });
});
