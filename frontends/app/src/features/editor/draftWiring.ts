// App-wide wiring of the editor draft (called once from main.tsx): the draft
// follows the open book, the browser warns before a reload with unsaved edits
// (EDITOR_LAYOUT_V2.md §6.5), and a book changed by someone else is re-read
// before the next save.
import { effect } from '@preact/signals';
import { bookId } from '../../state/generateStore';
import { bookResource, onResourceInvalidated } from '../../state/resourceInvalidations';
import { activateDraft, draftBookId, draftCount, markBookStale } from './draftStore';
import { saveReport } from './draftSave';
import { resetEditorPlace } from './editorPlace';

const warn = (e: BeforeUnloadEvent): void => {
  e.preventDefault();
  e.returnValue = ''; // Chrome < 119 and Safari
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
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
    }),
    onResourceInvalidated((e) => {
      if (e.kind === 'EXTERNAL' && e.resource === bookResource(draftBookId.value)) markBookStale();
    }),
  ];
  return () => stops.forEach((stop) => stop());
}
