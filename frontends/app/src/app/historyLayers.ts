// Layers over a page that have their own history entries (EDITOR_LAYOUT_V2.md
// §8): the address stays the same, the entry describes the layer in `state`.
// The open layer is always read from history, so the «‹ Назад» of the app, the
// browser button and the gesture do the same thing.
//
// Invariant: below the entry of depth N there are N-1 layer entries and then the
// plain entry of the page — go(-N) always lands on the page itself.
import { signal } from '@preact/signals';

export interface HistoryLayer { view: unknown; depth: number }

/** Entries of another page load (a reload, a restored browser tab) are stale. */
const SESSION = `${Date.now()}.${Math.random()}`;

/** The layer of the current history entry; null — the page itself. */
export const historyLayer = signal<HistoryLayer | null>(null);

interface LayerState { session: string; view: unknown; depth: number }
const stateLayer = (): LayerState | null =>
  (history.state as { layer?: LayerState } | null)?.layer ?? null;

// history.go() answers later, with popstate; what must happen after it waits here.
let moving = false;
let afterMove: (() => void) | null = null;

function go(steps: number, then?: () => void): void {
  moving = true;
  afterMove = then ?? null;
  history.go(-steps);
}

function onPop(): void {
  const then = afterMove;
  moving = false;
  afterMove = null;
  const layer = stateLayer();
  if (layer && layer.session !== SESSION) history.replaceState(null, '');
  historyLayer.value = layer?.session === SESSION ? { view: layer.view, depth: layer.depth } : null;
  then?.();
}

/** Open a layer over the page, or over the open layer. */
export function pushLayer(view: unknown): void {
  if (moving) { afterMove = () => pushLayer(view); return; }
  const depth = (historyLayer.peek()?.depth ?? 0) + 1;
  history.pushState({ layer: { session: SESSION, view, depth } }, '');
  historyLayer.value = { view, depth };
}

/** One step back: the layer below, or the page. */
export function popLayer(): void {
  if (!moving && historyLayer.peek()) go(1);
}

/** Close every layer, then go on (at once when none is open). */
export function leaveLayers(then: () => void = () => {}): void {
  if (moving) { afterMove = () => leaveLayers(then); return; }
  const layer = historyLayer.peek();
  if (layer) go(layer.depth, then);
  else then();
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onPop);
  // A reload opens the page without the layer: step down to its own entry.
  const stale = stateLayer();
  if (stale) {
    history.replaceState(null, '');
    history.go(-stale.depth);
  }
}
