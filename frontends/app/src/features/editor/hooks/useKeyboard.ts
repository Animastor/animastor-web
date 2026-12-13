// The on-screen keyboard of a phone (EDITOR_LAYOUT_V2.md §7.1): the browser does
// not say that it is open, it only makes the visual viewport lower. While it is
// open, `--keyboard` on <html> is the height it covers (styles/base.css lifts
// the bottom of the editor and the sheet by it) and `--view-top` — how far the
// page was pushed up to show the field: the line with the save state follows.
import { useEffect, useState } from 'preact/hooks';

/** Lower than any keyboard, higher than a collapsing address bar. */
const MIN_KEYBOARD = 150;

export const isEditable = (el: Element | null): boolean =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
  || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file'].includes(el.type));

export function useKeyboardOpen(enabled: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!enabled || !view) return;
    const root = document.documentElement;
    // Some browsers resize the page together with the viewport: the height
    // without a keyboard is the greatest one seen at this width.
    let width = view.width;
    let full = Math.max(view.height, window.innerHeight);
    const update = (): void => {
      if (view.scale > 1.01) return; // a pinch zoom, not a keyboard
      if (Math.abs(view.width - width) > 1) { width = view.width; full = 0; } // turned
      full = Math.max(full, view.height, window.innerHeight);
      const now = full - view.height > MIN_KEYBOARD && isEditable(document.activeElement);
      const covered = now ? Math.max(0, window.innerHeight - view.offsetTop - view.height) : 0;
      root.style.setProperty('--keyboard', `${Math.round(covered)}px`);
      root.style.setProperty('--view-top', `${now ? Math.round(view.offsetTop) : 0}px`);
      root.toggleAttribute('data-keyboard', now);
      setOpen(now);
    };
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
      root.style.removeProperty('--keyboard');
      root.style.removeProperty('--view-top');
      root.removeAttribute('data-keyboard');
      setOpen(false);
    };
  }, [enabled]);
  return open;
}
