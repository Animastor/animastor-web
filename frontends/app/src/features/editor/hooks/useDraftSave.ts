// The one «Сохранить» of the editor: the buttons and Ctrl/Cmd+S.
import { useCallback, useEffect, useRef } from 'preact/hooks';
import type { OpenPlace } from '../DraftControls';
import { saveDraft } from '../draftSave';
import { draftCount } from '../draftStore';

export function useDraftSave(openPlace: OpenPlace): () => Promise<void> {
  const openPlaceRef = useRef(openPlace);
  openPlaceRef.current = openPlace;

  // ── Save — the whole draft of the book (features/editor/draftSave); a failed
  //    check opens its first field.
  const save = useCallback(async (): Promise<void> => {
    if (draftCount.value === 0) return;
    const { issues } = await saveDraft();
    if (issues[0]) openPlaceRef.current(issues[0].key, issues[0].field);
  }, []);

  // ── Ctrl/Cmd+S — desktop editor save (plan §5.2): the same explicit save
  //    path, triggered from the keyboard when a draft is dirty. Works on all
  //    desktop widths; harmless on touch where the shortcut rarely fires.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // e.code (physical key) is layout-independent: Ctrl+S / Cmd+S works on
      // RU and EN layouts alike (e.key would be 's' or 'ы' depending on layout).
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save]);

  return save;
}
