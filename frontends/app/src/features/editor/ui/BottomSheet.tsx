// BottomSheet — the phone sheet of the editor (EDITOR_LAYOUT_V2.md §2, §7.1):
// fits its content, never taller than 90 % of the screen; the handle is dragged
// down to close and up to the maximum height; «✕», Escape, the backdrop and the
// browser Back button close it. П5: an open sheet owns one history entry, so
// Back closes the sheet instead of leaving the editor; a button close removes
// that entry. Closing loses nothing — the draft stays (§6.5).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { t } from '../../../app/i18n';
import { IconClose } from '../../../app/icons';
import { useDialogBehaviour } from './useDialogBehaviour';

/** Swipe distance (px) that closes the sheet or expands it to the maximum. */
const SWIPE_THRESHOLD = 60;
/** One id per open sheet, so nested/older entries are never mistaken for ours. */
let sheetSeq = 0;

interface HistoryState { __bottomSheet?: number }

const sheetMarker = (state: unknown): number | undefined =>
  state && typeof state === 'object' ? (state as HistoryState).__bottomSheet : undefined;

export function BottomSheet({ open, title, onClose, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: JSX.Element | JSX.Element[];
}): JSX.Element | null {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ y: number; dy: number } | null>(null);
  const idRef = useRef(0);
  const historyDoneRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useDialogBehaviour({ open, containerRef: sheetRef, onClose });

  // ── П5: one history entry while open ──
  useEffect(() => {
    if (!open) return;
    const id = ++sheetSeq;
    idRef.current = id;
    historyDoneRef.current = false;
    const previous = history.state;
    history.pushState({ ...(previous && typeof previous === 'object' ? previous : {}), __bottomSheet: id }, '');

    const onPopState = (): void => {
      // Our own history.back() (a button close) already reported the close.
      if (historyDoneRef.current) { historyDoneRef.current = false; return; }
      // A real browser Back removed our entry; the cleanup must not go back again.
      historyDoneRef.current = true;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      // Closed by the parent, not by us: take our entry out quietly.
      if (!historyDoneRef.current && sheetMarker(history.state) === id) {
        historyDoneRef.current = true;
        history.back();
      }
    };
  }, [open]);

  const close = (): void => {
    if (sheetMarker(history.state) === idRef.current) {
      historyDoneRef.current = true;
      history.back();
    }
    onCloseRef.current();
  };

  if (!open) return null;

  const onPointerDown = (event: PointerEvent): void => {
    drag.current = { y: event.clientY, dy: 0 };
    try { (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); } catch { /* not supported */ }
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (drag.current) drag.current.dy = event.clientY - drag.current.y;
  };
  const finishSwipe = (): void => {
    const dy = drag.current?.dy ?? 0;
    drag.current = null;
    if (dy > SWIPE_THRESHOLD) close();
    else if (dy < -SWIPE_THRESHOLD) setExpanded(true);
  };

  return (
    <div class="bottom-sheet-backdrop" role="presentation" onClick={close}>
      <div
        ref={sheetRef}
        class={'bottom-sheet' + (expanded ? ' bottom-sheet--expanded' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          class="bottom-sheet__grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishSwipe}
          onPointerCancel={() => { drag.current = null; }}
        >
          <span class="bottom-sheet__handle" aria-hidden="true" />
        </div>
        <div class="bottom-sheet__head">
          <h2 class="bottom-sheet__title">{title}</h2>
          <button type="button" class="bottom-sheet__close" aria-label={t('edit_close')} onClick={close}>
            <IconClose width={20} height={20} />
          </button>
        </div>
        <div class="bottom-sheet__body">{children}</div>
      </div>
    </div>
  );
}
