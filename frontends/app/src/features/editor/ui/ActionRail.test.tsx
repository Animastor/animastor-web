// @vitest-environment happy-dom
// ActionRail (EDITOR_LAYOUT_V2.md §3, §7.2): two groups with a separator, an
// icon + short label per button, a shape mark for the active button, roving
// tabindex with arrows, Enter/Space, aria-labels, and the phone hidden switch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';
import { IconEdit, IconImage, IconLibrary } from '../../../app/icons';
import { ActionRail } from './ActionRail';
import type { ActionRailItem } from './ActionRail';

const items: ActionRailItem[] = [
  { id: 'unit', label: 'Модуль', icon: <IconEdit />, group: 'frame', active: true },
  { id: 'scene', label: 'Сцена', icon: <IconImage />, group: 'frame' },
  { id: 'heroes', label: 'Герои', icon: <IconLibrary />, group: 'book', unsaved: true },
  { id: 'locations', label: 'Локации', icon: <IconLibrary />, group: 'book' },
];

const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.action-rail__btn')];

beforeEach(() => { document.documentElement.setAttribute('lang', 'ru'); });
afterEach(() => cleanup());

describe('ActionRail', () => {
  it('renders two labelled groups separated by a rule, each button with icon and label', () => {
    render(<ActionRail items={items} onSelect={() => {}} ariaLabel="Действия редактора" />);
    expect(document.querySelectorAll('.action-rail__group')).toHaveLength(2);
    expect(document.querySelectorAll('.action-rail__group')[0].getAttribute('aria-label')).toBe('Кадр');
    expect(document.querySelectorAll('.action-rail__group')[1].getAttribute('aria-label')).toBe('Книга');
    expect(document.querySelectorAll('.action-rail__separator')).toHaveLength(1);
    expect(buttons().map((b) => b.textContent)).toEqual(['Модуль', 'Сцена', 'Герои', 'Локации']);
    expect(buttons().every((b) => b.querySelector('svg') !== null)).toBe(true);
    expect(document.querySelector('.action-rail')!.getAttribute('aria-label')).toBe('Действия редактора');
  });

  it('marks the active button with shape and aria, not only colour', () => {
    render(<ActionRail items={items} activeId="scene" onSelect={() => {}} />);
    const [unit, scene] = buttons();
    expect(unit.getAttribute('aria-pressed')).toBe('true'); // item.active wins
    expect(unit.classList.contains('action-rail__btn--active')).toBe(true);
    expect(scene.getAttribute('aria-pressed')).toBe('true'); // from activeId
    expect(scene.classList.contains('action-rail__btn--active')).toBe(true);
    expect(scene.querySelector('.action-rail__mark')).toBeTruthy();
    expect(buttons()[3].getAttribute('aria-pressed')).toBe('false');
  });

  it('gives every button an aria-label; unsaved edits are announced', () => {
    render(<ActionRail items={items} onSelect={() => {}} />);
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Модуль', 'Сцена', 'Герои, есть несохранённые правки', 'Локации',
    ]);
    expect(buttons()[2].querySelector('.action-rail__dot')).toBeTruthy();
  });

  it('switches between horizontal and vertical; hidden removes the rail', () => {
    const { rerender } = render(<ActionRail items={items} onSelect={() => {}} />);
    expect(document.querySelector('.action-rail')!.classList.contains('action-rail--horizontal')).toBe(true);
    rerender(<ActionRail items={items} onSelect={() => {}} orientation="vertical" />);
    expect(document.querySelector('.action-rail')!.classList.contains('action-rail--vertical')).toBe(true);
    expect(document.querySelector('.action-rail')!.getAttribute('data-orientation')).toBe('vertical');
    rerender(<ActionRail items={items} onSelect={() => {}} hidden />);
    expect(document.querySelector('.action-rail')).toBeNull();
  });

  it('roving tabindex: arrows move and focus, Home/End jump', async () => {
    render(<ActionRail items={items} onSelect={() => {}} />);
    const [first, second, third, fourth] = buttons();
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(-1);

    first.focus();
    await act(async () => { fireEvent.keyDown(first, { key: 'ArrowRight' }); });
    expect(document.activeElement).toBe(second);
    expect(second.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);

    await act(async () => { fireEvent.keyDown(second, { key: 'ArrowDown' }); });
    expect(document.activeElement).toBe(third);
    await act(async () => { fireEvent.keyDown(third, { key: 'End' }); });
    expect(document.activeElement).toBe(fourth);
    await act(async () => { fireEvent.keyDown(fourth, { key: 'ArrowRight' }); });
    expect(document.activeElement).toBe(first); // wraps
    await act(async () => { fireEvent.keyDown(first, { key: 'ArrowLeft' }); });
    expect(document.activeElement).toBe(fourth);
    await act(async () => { fireEvent.keyDown(fourth, { key: 'Home' }); });
    expect(document.activeElement).toBe(first);
  });

  it('Enter and Space choose the focused button', async () => {
    const onSelect = vi.fn();
    render(<ActionRail items={items} onSelect={onSelect} />);
    const [first, second] = buttons();
    await act(async () => { fireEvent.keyDown(first, { key: 'Enter' }); });
    await act(async () => { fireEvent.keyDown(second, { key: ' ' }); });
    expect(onSelect.mock.calls).toEqual([['unit'], ['scene']]);
  });

  it('a click chooses the button too', async () => {
    const onSelect = vi.fn();
    render(<ActionRail items={items} onSelect={onSelect} />);
    await act(async () => { fireEvent.click(buttons()[3]); });
    expect(onSelect).toHaveBeenCalledWith('locations');
  });
});
