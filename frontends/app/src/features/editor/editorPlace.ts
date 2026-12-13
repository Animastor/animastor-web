// The open place of the editor (EDITOR_LAYOUT_V2.md §6.5): it survives a shell
// change (desktop ↔ mobile remounts the page) and other routes, like the draft.
// The full-screen views are kept by the history — bookScreen.ts.
import { signal } from '@preact/signals';
import { closeBookScreens } from './bookScreen';
import type { FrameId } from './frames';

/** The chosen button of the frame: the open sheet on the phone, the inspector on
 *  desktop. null — nothing chosen: no sheet, and the inspector shows «Модуль». */
export const openFrame = signal<FrameId | null>(null);
/** The opened row of the quick block, by field; a state of the screen, not of the draft. */
export const quickField = signal<string | null>(null);
/** «Ещё» of a page is open. */
export const quickMore = signal(false);

export function resetEditorPlace(): void {
  openFrame.value = null;
  quickField.value = null;
  quickMore.value = false;
  closeBookScreens();
}
