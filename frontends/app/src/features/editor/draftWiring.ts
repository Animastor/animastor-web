// App-wide wiring of the editor draft (called once from main.tsx): the draft
// follows the open book, a hidden or closing page saves it and the browser warns
// before a reload with unsaved edits (EDITOR_LAYOUT_V2.md §6.5), the network that
// came back repeats a failed save, and a book changed by someone else is re-read
// before the next one.
import { effect } from '@preact/signals';
import { bookId } from '../../state/generateStore';
import { bookResource, onResourceInvalidated } from '../../state/resourceInvalidations';
import { activateDraft, draftBookId, draftCount, markBookStale } from './draftStore';
import { autosave, saveDraft, saveReport } from './draftSave';
import { resetEditorPlace } from './editorPlace';

// Best effort: the first request leaves even if the page closes (keepalive in
// api/client), the rest stays in the stored draft.
const onLeave = (e: BeforeUnloadEvent): void => {
  void saveDraft();
  e.preventDefault();
  e.returnValue = ''; // Chrome < 119 and Safari
};

const onVisibility = (): void => {
  if (document.visibilityState === 'hidden' && draftCount.peek() > 0) void saveDraft();
};
const onOnline = (): void => {
  if (saveReport.peek()?.network) autosave();
};

/** Returns the teardown (tests). */
export function wireEditorDraft(): () => void {
  const stops = [
    effect(() => {
      const id = bookId.value;
      if (id === draftBookId.peek()) return;
      activateDraft(id);
      saveReport.value = null;
      resetEditorPlace();
    }),
    effect(() => {
      // Registered only while needed: a permanent listener disables the back/forward cache.
      if (draftCount.value === 0) return;
      window.addEventListener('beforeunload', onLeave);
      return () => window.removeEventListener('beforeunload', onLeave);
    }),
    onResourceInvalidated((e) => {
      if (e.kind === 'EXTERNAL' && e.resource === bookResource(draftBookId.value)) markBookStale();
    }),
    () => document.removeEventListener('visibilitychange', onVisibility),
    () => window.removeEventListener('online', onOnline),
  ];
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return () => stops.forEach((stop) => stop());
}
