// Saving without a button (EDITOR_LAYOUT_V2.md §6.5): the triggers that live
// with the editor screen — a field lost the focus, another unit, a closed sheet
// or full-screen view, the editor itself closed — and Ctrl/Cmd+S. Typing alone
// never sends. The app-wide ones (a hidden page, leaving it, the network is
// back) are in draftWiring.ts.
import { useEffect, useRef } from 'preact/hooks';
import { position } from '../../../state/positionStore';
import { bookScreen, sheetOpen } from '../bookScreen';
import type { OpenPlace } from '../DraftControls';
import { autosave, saveDraft } from '../draftSave';
import { draftCount } from '../draftStore';

/** A control of the draft: a field, or a part of one (the hero id of a look block). */
const CONTROL = '[data-draft-key], [data-draft-part]';

export function useDraftSave(openPlace: OpenPlace): void {
  const openPlaceRef = useRef(openPlace);
  openPlaceRef.current = openPlace;

  // ── A field lost the focus. Moving between the buttons of one control (the
  //    shots) is not a loss.
  useEffect(() => {
    const onFocusOut = (e: FocusEvent): void => {
      const control = (e.target as Element | null)?.closest?.(CONTROL);
      if (control && !control.contains(e.relatedTarget as Node | null)) autosave();
    };
    document.addEventListener('focusout', onFocusOut);
    return () => document.removeEventListener('focusout', onFocusOut);
  }, []);

  // ── Another unit; a sheet or a full-screen view closed or replaced. A field
  //    that went away with its place gives no focusout in every browser.
  const { chapterId, sceneId, unitIndex } = position.value;
  const screen = bookScreen.value;
  const layer = screen ? `${screen.kind}:${'id' in screen ? screen.id : ''}` : sheetOpen.value ? 'sheet' : '';
  const was = useRef({ unit: '', layer: '' });
  const unit = `${chapterId}|${sceneId}|${unitIndex}`;
  useEffect(() => {
    const before = was.current;
    was.current = { unit, layer };
    if ((before.unit && before.unit !== unit) || (before.layer && before.layer !== layer)) autosave();
  }, [unit, layer]);

  // ── Another section, or the page is mounted again for another width.
  useEffect(() => autosave, []);

  // ── Ctrl/Cmd+S: at once, with the field that is being typed into; a field that
  //    was held back is opened.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // e.code (physical key) is layout-independent: Ctrl+S / Cmd+S works on
      // RU and EN layouts alike (e.key would be 's' or 'ы' depending on layout).
      if (!(e.ctrlKey || e.metaKey) || e.code !== 'KeyS') return;
      e.preventDefault();
      if (draftCount.value === 0) return;
      void saveDraft().then(({ issues }) => { if (issues[0]) openPlaceRef.current(issues[0].key, issues[0].field); });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
