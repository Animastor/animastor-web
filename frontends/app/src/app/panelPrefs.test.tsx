// @vitest-environment happy-dom
// «Файл» and «Навигатор» on desktop: the editor has a setting of its own
// (EDITOR_LAYOUT_V2.md §7.2).
import { afterEach, beforeEach, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/preact';
import { useDesktopPanelPrefs } from './panelPrefs';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());
const use = (path: string) => renderHook(({ p }: { p: string }) => useDesktopPanelPrefs(p), { initialProps: { p: path } });
const OPEN = { filePanelCollapsed: false, navigatorPanelCollapsed: false };
const FOLDED = { filePanelCollapsed: true, navigatorPanelCollapsed: true };

it('folded in the editor, open elsewhere, until chosen otherwise', () => {
  const { result, rerender } = use('/edit');
  expect(result.current[0]).toEqual(FOLDED);
  rerender({ p: '/play' });
  expect(result.current[0]).toEqual(OPEN);
});

it('a choice in the editor and a choice elsewhere do not touch each other, and are remembered', () => {
  const { result, rerender } = use('/edit');
  act(() => result.current[1]({ navigatorPanelCollapsed: false }));
  rerender({ p: '/generate' });
  expect(result.current[0]).toEqual(OPEN);
  act(() => result.current[1]({ filePanelCollapsed: true }));
  rerender({ p: '/edit' });
  expect(result.current[0]).toEqual({ filePanelCollapsed: true, navigatorPanelCollapsed: false });
  cleanup();
  expect(use('/edit').result.current[0]).toEqual({ filePanelCollapsed: true, navigatorPanelCollapsed: false });
  expect(use('/play').result.current[0]).toEqual({ filePanelCollapsed: true, navigatorPanelCollapsed: false });
});

it('a broken value is the default', () => {
  localStorage.setItem('animastor_desktop_panels_editor', '{');
  expect(use('/edit').result.current[0]).toEqual(FOLDED);
});
