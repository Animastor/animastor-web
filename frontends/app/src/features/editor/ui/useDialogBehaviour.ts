// Shared behaviour of the editor dialogs (BottomSheet now, the desktop
// inspector later): focus goes inside, Tab stays inside, Escape closes, the
// page under the dialog does not scroll, and the focus returns to the trigger.
// EDITOR_LAYOUT_V2.md §7.1 (П5 is history — that part lives in BottomSheet).
import { useEffect, useRef } from 'preact/hooks';
import type { MutableRef } from 'preact/hooks';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

export function useDialogBehaviour({ open, containerRef, onClose }: {
  open: boolean;
  containerRef: MutableRef<HTMLElement | null>;
  onClose: () => void;
}): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement as HTMLElement | null;
    const root = containerRef.current;
    const first = focusables(root)[0] ?? root;
    first?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // A dialog opened from here (a confirmation, the unsaved list) is on top: the
    // keys are its own, wherever in the page it is rendered.
    const covered = (): boolean => [...document.querySelectorAll('[aria-modal="true"]')]
      .some((el) => el !== root && !el.contains(root));

    const onKeyDown = (event: KeyboardEvent): void => {
      if (covered()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables(containerRef.current);
      if (items.length === 0) {
        event.preventDefault();
        containerRef.current?.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      const active = document.activeElement;
      const inside = containerRef.current?.contains(active as Node) ?? false;
      if (event.shiftKey && (active === firstItem || !inside)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (active === lastItem || !inside)) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus?.();
    };
    // The dialog is one open/closed unit: onClose comes through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
