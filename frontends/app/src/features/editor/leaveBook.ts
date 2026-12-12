// The question before the open book is replaced or deleted (EDITOR_LAYOUT_V2.md
// §6.5). Moving inside the book never asks: the draft stays.
import { signal } from '@preact/signals';
import { draftCount } from './draftStore';

/** Set while the question is on screen (DraftControls.LeaveBookDialog). */
export const leaveQuestion = signal<((ok: boolean) => void) | null>(null);

/** True — go on (nothing unsaved, saved, or the person gave the edits up). */
export function confirmLeaveBook(): Promise<boolean> {
  if (draftCount.value === 0) return Promise.resolve(true);
  if (leaveQuestion.value) return Promise.resolve(false); // already asking
  return new Promise((resolve) => {
    leaveQuestion.value = (ok) => { leaveQuestion.value = null; resolve(ok); };
  });
}
