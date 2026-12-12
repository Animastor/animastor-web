// The full-screen views of the whole book over the editor (EDITOR_LAYOUT_V2.md
// §3, §8): «Книга», «Герои», «Локации» and the cards of one hero / location.
// Which one is open is kept by the browser history (app/historyLayers).
import { computed } from '@preact/signals';
import { historyLayer, leaveLayers, popLayer, pushLayer } from '../../app/historyLayers';

export type BookScreen =
  | { kind: 'book' } | { kind: 'heroes' } | { kind: 'locations' }
  | { kind: 'hero'; id: string } | { kind: 'location'; id: string };

/** null — the editor itself. */
export const bookScreen = computed(() => (historyLayer.value?.view ?? null) as BookScreen | null);

export const sameScreen = (a: BookScreen | null, b: BookScreen | null): boolean =>
  a?.kind === b?.kind && (a && 'id' in a ? a.id : null) === (b && 'id' in b ? b.id : null);

const LIST_OF = { hero: 'heroes', location: 'locations' } as const;

// Where the focus goes after the screens are closed.
let opener: HTMLElement | null = null;

/**
 * Open a screen. A card opened from its own list lies over the list («Назад» →
 * the list); from anywhere else it stands alone («Назад» → the editor).
 * `from` — the pressed button: Safari does not focus buttons on a click.
 */
export function openBookScreen(screen: BookScreen, from?: HTMLElement | null): void {
  const now = bookScreen.peek();
  if (sameScreen(now, screen)) return;
  if (!now) opener = from ?? (document.activeElement as HTMLElement | null);
  if (now && 'id' in screen && now.kind === LIST_OF[screen.kind]) pushLayer(screen);
  else leaveLayers(() => pushLayer(screen));
}

export const openHero = (id: string, from?: HTMLElement | null): void => openBookScreen({ kind: 'hero', id }, from);
export const openLocation = (id: string, from?: HTMLElement | null): void => openBookScreen({ kind: 'location', id }, from);

/** «‹ Назад». */
export const backFromBookScreen = popLayer;
/** Straight to the editor. */
export const closeBookScreens = (): void => leaveLayers();

export function returnFocus(): void {
  const el = opener;
  opener = null;
  if (el?.isConnected && el !== document.body) el.focus({ preventScroll: true });
}
