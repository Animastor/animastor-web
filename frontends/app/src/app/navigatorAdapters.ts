// Host-owned composition of NavigatorPorts
// (docs/architecture/navigator-module-extraction-audit.md, Phase 1 prep).
//
// This file is the ONLY seam where the app's shared infrastructure meets the
// Navigator contract: the Navigator surface consumes `navigatorPorts` and knows
// nothing about the modules below. When the physical package is cut, this wiring
// stays in the host app and becomes the composition root for @animastor/web-navigator.

import { signal } from '@preact/signals';
import { getJson } from '../api/client';
import { t } from './i18n';
import { leaveLayers } from './historyLayers';
import { navigate } from './router';
import { DESKTOP_SHELL_QUERY } from './desktop';
import { IconImageOff, IconPlay } from './icons';
import { bookId, buildId, onPlaybackPrepared } from '../state/generateStore';
import { navigateTo, position as positionSignal } from '../state/positionStore';
import { bookResource, onResourceInvalidated } from '../state/resourceInvalidations';
import { resilientReload, sharedRecovery } from '../state/resilientReloader';
import { getBookStructure, onBookStructureChanged, structurePathBookId } from '../state/bookStructure';
import { seekToPosition } from '@animastor/web-player';
import type { NavigatorPorts } from '@animastor/web-navigator';

// ShellModePort host implementation: the same query as useDesktopShell
// (min-width: 1180px), backed by a signal so a Navigator rendered through the
// port still re-renders when the shell breakpoint is crossed (behavior parity
// with useDesktopShell's matchMedia listener).
const desktopShell = signal<boolean>(
  typeof window !== 'undefined' ? window.matchMedia(DESKTOP_SHELL_QUERY).matches : false,
);
if (typeof window !== 'undefined') {
  const media = window.matchMedia(DESKTOP_SHELL_QUERY);
  const update = () => { desktopShell.value = media.matches; };
  media.addEventListener('change', update);
}

// Book structure (reports/2026-12-02/book-structure-refresh.md): the Navigator
// reads GET /book/:id on every mount (the mobile tab remounts on each switch).
// The host answers that one path from the shared structure store — the held
// copy when it cannot be stale, a fresh no-store fetch otherwise — and every
// other path goes straight to api/client.
function navigatorGetJson<T>(path: string): Promise<T> {
  const structureOf = structurePathBookId(path);
  if (structureOf) return getBookStructure(structureOf) as Promise<T>;
  return getJson<T>(path);
}

// The Navigator re-reads the structure on an EXTERNAL book invalidation. A
// structure change detected by the store (bootstrap window finished, a fresh
// copy differs from the held one) is delivered through the same port, to the
// Navigator only — the app-wide bus is not touched (Editor/Player keep their
// own semantics for EXTERNAL events).
function navigatorOnResourceInvalidated(
  fn: Parameters<typeof onResourceInvalidated>[0],
): () => void {
  const offBus = onResourceInvalidated(fn);
  const offStructure = onBookStructureChanged((id) => fn({ kind: 'EXTERNAL', resource: bookResource(id) }));
  return () => { offBus(); offStructure(); };
}

export const navigatorPorts: NavigatorPorts = {
  seek: { seekToPosition },
  bookSource: {
    bookId,
    buildId,
    onPlaybackPrepared: (fn) => onPlaybackPrepared((prep) => fn({ bookId: prep.bookId, buildId: prep.buildId })),
  },
  position: {
    position: positionSignal,
    // A tap in the desktop panel shows the element: a full-screen layer over
    // the editor would hide it.
    navigateTo: (p) => { leaveLayers(); navigateTo(p); },
  },
  invalidations: { onResourceInvalidated: navigatorOnResourceInvalidated, bookResource },
  reload: {
    resilientReload: (opts) => resilientReload(opts),
    sharedRecovery: () => sharedRecovery(),
  },
  shellMode: { isDesktop: () => desktopShell.value },
  navigation: { navigateToPlay: () => navigate('/play') },
  http: { getJson: navigatorGetJson },
  i18n: { t },
  icons: { Play: IconPlay, ImageOff: IconImageOff },
};
