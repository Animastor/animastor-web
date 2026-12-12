// The open place of the editor (EDITOR_LAYOUT_V2.md §6.5): it survives a shell
// change (desktop ↔ mobile remounts the page) and other routes, like the draft.
// The full-screen views are kept by the history — bookScreen.ts.
import { signal } from '@preact/signals';
import { closeBookScreens } from './bookScreen';

/** Property tab; the default is the unit, like EditFragment. */
export const DEFAULT_TAB = 4;
export const editorTab = signal(DEFAULT_TAB);

export function resetEditorPlace(): void {
  editorTab.value = DEFAULT_TAB;
  closeBookScreens();
}
