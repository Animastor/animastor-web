// The open place of the editor (EDITOR_LAYOUT_V2.md §6.5): it survives a shell
// change (desktop ↔ mobile remounts the page) and other routes, like the draft.
import { signal } from '@preact/signals';

/** Property tab; the default is the unit, like EditFragment. */
export const DEFAULT_TAB = 4;
export const editorTab = signal(DEFAULT_TAB);
/** The opened hero card; null — the grid. */
export const openHeroId = signal<string | null>(null);

export function resetEditorPlace(): void {
  editorTab.value = DEFAULT_TAB;
  openHeroId.value = null;
}
