// A swipe over the carousel of the phone and the tablet (EDITOR_LAYOUT_V2.md
// §2): the cards follow the finger; a quarter of the card or a quick flick goes
// to the neighbour — the same step as a tap on its card — else they come back.
// Vertical movement belongs to the page (touch-action in base.css), the edges of
// the screen to the system «Назад».
import { useEffect, useRef } from 'preact/hooks';
import type { JSX, RefObject } from 'preact';

/** No gesture starts this close to the sides of the screen, px. */
const EDGE = 24;
/** The movement that tells a swipe from a tap and from scrolling, px. */
const SLOP = 8;
const PART = 0.25;
/** A flick: at least this far and this fast (px, px/ms) at the end. */
const FLICK_PATH = 30;
const FLICK_SPEED = 0.5;
const FLICK_WINDOW = 100;
/** Nowhere to go: the cards give way by this part of the movement. */
const ELASTIC = 0.25;
const SETTLE_MS = 180;

interface Swipe {
  id: number;
  x: number;
  y: number;
  /** The movement is a swipe, not a tap yet to come. */
  on: boolean;
  trail: Array<{ x: number; t: number }>;
}

const calm = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function useCarouselSwipe({ hasPrev, hasNext, onStep }: {
  hasPrev: boolean;
  hasNext: boolean;
  onStep: (delta: -1 | 1) => void;
}): JSX.HTMLAttributes<HTMLDivElement> & { ref: RefObject<HTMLDivElement> } {
  const ref = useRef<HTMLDivElement>(null);
  const swipe = useRef<Swipe | null>(null);
  /** The click that ends a swipe is not a tap on the card. */
  const muteClick = useRef(false);
  /** The cards are on their way: ends it at once. */
  const settling = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const place = (x: number, animated: boolean): void => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = animated ? `transform ${SETTLE_MS}ms ease-out` : '';
    el.style.transform = x === 0 && !animated ? '' : `translateX(${Math.round(x)}px)`;
  };

  /** Goes to `x`, then `then`, and the cards stand where they belong. */
  const settle = (x: number, then?: () => void): void => {
    const end = (): void => {
      clearTimeout(timer.current);
      settling.current = null;
      place(0, false);
      then?.();
    };
    if (calm()) { end(); return; }
    settling.current = end;
    place(x, true);
    timer.current = window.setTimeout(end, SETTLE_MS);
  };

  const card = (kind: 'prev' | 'current' | 'next') => ref.current?.querySelector<HTMLElement>(`.edit-unit-card--${kind}`) ?? null;
  /** From the middle of the current card to the middle of the neighbour. */
  const distance = (delta: -1 | 1): number => {
    const from = card('current')?.getBoundingClientRect();
    const to = card(delta === 1 ? 'next' : 'prev')?.getBoundingClientRect();
    return from && to ? Math.abs(to.left + to.width / 2 - from.left - from.width / 2) : 0;
  };

  const drop = (): void => {
    const was = swipe.current;
    swipe.current = null;
    if (was?.on) settle(0);
  };

  const onPointerDown = (e: PointerEvent): void => {
    muteClick.current = false;
    if (!e.isPrimary) { drop(); return; } // the second finger: a pinch
    if (e.button !== 0 || e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    if ((e.target as Element).closest('.card-menu')) return;
    settling.current?.(); // the next swipe does not wait for the last one
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, trail: [{ x: e.clientX, t: e.timeStamp }] };
  };

  const onPointerMove = (e: PointerEvent): void => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      if (Math.abs(dx) <= Math.abs(dy)) { swipe.current = null; return; }
      s.on = true;
      // Outside of the carousel the movement is still ours.
      try { ref.current?.setPointerCapture(e.pointerId); } catch { /* not supported */ }
    }
    s.trail.push({ x: e.clientX, t: e.timeStamp });
    while (s.trail.length > 2 && e.timeStamp - s.trail[0].t > FLICK_WINDOW) s.trail.shift();
    place((dx > 0 ? hasPrev : hasNext) ? dx : dx * ELASTIC, false);
  };

  const onPointerUp = (e: PointerEvent): void => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.on) { swipe.current = null; return; }
    muteClick.current = true;
    const dx = e.clientX - s.x;
    const delta = dx > 0 ? -1 : 1;
    const from = s.trail[0];
    // A finger that stopped before it was lifted is not a flick.
    const speed = (e.clientX - from.x) / Math.max(1, e.timeStamp - from.t);
    const far = Math.abs(dx) >= (card('current')?.offsetWidth ?? Infinity) * PART;
    const flick = Math.abs(dx) >= FLICK_PATH && Math.abs(speed) >= FLICK_SPEED && Math.sign(speed) === Math.sign(dx);
    if (!(delta === 1 ? hasNext : hasPrev) || !(far || flick)) { drop(); return; }
    swipe.current = null;
    settle(-delta * distance(delta), () => onStep(delta));
  };

  return {
    ref,
    onPointerDown, onPointerMove, onPointerUp,
    onPointerCancel: drop,
    onClickCapture: (e: MouseEvent) => {
      if (!muteClick.current) return;
      muteClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    // A mouse would drag the picture itself.
    onDragStart: (e: DragEvent) => e.preventDefault(),
  };
}
