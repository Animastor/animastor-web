// «Файл» and «Навигатор» of the desktop shell: folded or not, remembered. The
// editor has its own setting (EDITOR_LAYOUT_V2.md §7.2): there both are folded
// into the rail until the person opens them, and what is chosen in the editor
// does not move the panels of the Player and the Generator — nor back.
import { useState } from 'preact/hooks';

export interface DesktopPanelPrefs {
  filePanelCollapsed: boolean;
  navigatorPanelCollapsed: boolean;
}

const SHARED_KEY = 'animastor_desktop_panels';
const EDITOR_KEY = 'animastor_desktop_panels_editor';

const storageKey = (editor: boolean): string => (editor ? EDITOR_KEY : SHARED_KEY);

function read(editor: boolean): DesktopPanelPrefs {
  let value: Partial<DesktopPanelPrefs> | null = null;
  try { value = JSON.parse(localStorage.getItem(storageKey(editor)) || 'null') as Partial<DesktopPanelPrefs> | null; } catch { /* broken or unavailable */ }
  const folded = (v: unknown): boolean => (typeof v === 'boolean' ? v : editor);
  return { filePanelCollapsed: folded(value?.filePanelCollapsed), navigatorPanelCollapsed: folded(value?.navigatorPanelCollapsed) };
}

/** The panels of the open section; `path` — its route. */
export function useDesktopPanelPrefs(path: string): [DesktopPanelPrefs, (change: Partial<DesktopPanelPrefs>) => void] {
  const editor = path === '/edit' || path.startsWith('/edit/');
  const [shared, setShared] = useState(() => read(false));
  const [own, setOwn] = useState(() => read(true));
  const prefs = editor ? own : shared;
  return [prefs, (change) => {
    const next = { ...prefs, ...change };
    (editor ? setOwn : setShared)(next);
    try { localStorage.setItem(storageKey(editor), JSON.stringify(next)); } catch { /* storage may be unavailable */ }
  }];
}
