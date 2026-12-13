// BottomSheet — the phone sheet of the editor (EDITOR_LAYOUT_V2.md §2, §7.1,
// §8): fits its content, never taller than 90 % of the screen; the handle is
// dragged down to close and up to the maximum height; «✕», the backdrop,
// Escape and the browser Back button close it. The sheet is a history layer
// (app/historyLayers): it is open while the open layer is its own view, so Back
// closes the sheet first and the screen below it next. Closing loses nothing —
// the draft stays (§6.5).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { t } from '../../../app/i18n';
import { IconClose } from '../../../app/icons';
import { historyLayer, popLayer, pushLayer } from '../../../app/historyLayers';
import { useDialogBehaviour } from './useDialogBehaviour';

/** Swipe distance (px) that closes the sheet or expands it to the maximum. */
const SWIPE_THRESHOLD = 60;
/** One id per mounted sheet, so two sheets never mistake each other's layer. */
let sheetSeq = 0;

/** `under` — the view the sheet lies over: it stays on screen (bookScreen.ts). */
export interface SheetView { kind: 'sheet'; id: string; under: unknown }

const isSheetView = (view: unknown): view is SheetView =>
  !!view && typeof view === 'object'
  && (view as { kind?: unknown }).kind === 'sheet'
  && typeof (view as { id?: unknown }).id === 'string';

export function BottomSheet({ open, title, onClose, children, status, footer }: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: JSX.Element | JSX.Element[];
  /** In the header, next to «✕». */
  status?: JSX.Element;
  /** Stays under the scrolled content. */
  footer?: JSX.Element;
}): JSX.Element | null {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [id] = useState(() => `sheet-${++sheetSeq}`);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ y: number; dy: number } | null>(null);
  /** The parent asked to open and the layer of this sheet is not pushed yet. */
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const topView = (): unknown => historyLayer.peek()?.view;
  const isTopMine = (): boolean => {
    const view = topView();
    return isSheetView(view) && view.id === id;
  };
  const layer = historyLayer.value?.view;
  const isOpen = isSheetView(layer) && layer.id === id;

  const close = (): void => {
    if (isTopMine()) popLayer();
    onCloseRef.current();
  };

  useDialogBehaviour({ open: isOpen, containerRef: sheetRef, onClose: close });

  // The `open` prop is the parent's wish; the history layer is the truth.
  useEffect(() => {
    if (open) {
      if (pushedRef.current || isTopMine()) { pushedRef.current = true; return; }
      pushedRef.current = true;
      pushLayer({ kind: 'sheet', id, under: topView() ?? null } satisfies SheetView);
      return;
    }
    if (!pushedRef.current) return;
    pushedRef.current = false;
    if (isTopMine()) popLayer();
    // isTopMine reads the current history; the effect follows the prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  // Unmounted while open (the window became wide, §6.5): its entry goes too.
  // The parent is not told — the open place is kept for the inspector.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (isTopMine()) popLayer(); }, []);

  // Browser Back, «‹ Назад» or leaveLayers closed our entry → tell the parent.
  useEffect(() => {
    if (pushedRef.current && !isOpen) {
      pushedRef.current = false;
      onCloseRef.current();
    }
  }, [isOpen]);

  if (!isOpen) return null;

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
          {status}
          <button type="button" class="bottom-sheet__close" aria-label={t('edit_close')} onClick={close}>
            <IconClose width={20} height={20} />
          </button>
        </div>
        <div class="bottom-sheet__body">{children}</div>
        {footer && <div class="bottom-sheet__foot">{footer}</div>}
      </div>
    </div>
  );
}
