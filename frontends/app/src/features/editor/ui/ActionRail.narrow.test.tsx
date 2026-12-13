// @vitest-environment happy-dom
// The rail on a narrow phone (EDITOR_LAYOUT_V2.md §3) with the real styles:
// under 420px — icons only, the names stay for the screen reader and the hint.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/preact';
import { EditorRail, framesOf } from '../EditorRail';

const NAMES = ['Модуль', 'Сцена', 'Аудио', 'Глава', 'Герои', 'Локации', 'Книга'];
const width = (px: number): void => (window as unknown as { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }).happyDOM.setViewport({ width: px, height: 740 });
let style: HTMLStyleElement;

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  style = document.createElement('style');
  style.textContent = readFileSync('src/styles/base.css', 'utf8');
  document.head.append(style);
});
afterEach(() => { cleanup(); style.remove(); });

const rail = () => {
  const { container } = render(<EditorRail orientation="horizontal" frames={framesOf({ kind: 'unit', unit: {} })} active={null} at={null} />);
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('.action-rail__btn')];
  return { bar: container.querySelector('.action-rail')!, buttons, shown: buttons.map((b) => getComputedStyle(b.querySelector('.action-rail__label')!).display !== 'none') };
};

it.each([360, 419])('%ipx: seven icons without labels, named by aria-label and title; the bar does not scroll', (px) => {
  width(px);
  const { bar, buttons, shown } = rail();
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(NAMES);
  expect(buttons.map((b) => b.title)).toEqual(NAMES);
  expect(shown).toEqual(Array(7).fill(false));
  expect(buttons.every((b) => b.querySelector('svg'))).toBe(true);
  expect(getComputedStyle(bar).overflowX).not.toBe('auto');
  expect(getComputedStyle(buttons[0]).minWidth).toMatch(/^0/);
});

it.each([420, 820])('%ipx: with labels', (px) => {
  width(px);
  expect(rail().shown).toEqual(Array(7).fill(true));
});
