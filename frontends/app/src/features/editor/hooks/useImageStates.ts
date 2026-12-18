// Which pictures of the tape are outdated, and their versions: one request for
// the whole book, GET /book/:id/image-states (VBOOK_V5_API.md §4.6). Read when the
// book is opened and again after what can change it: a save or another write of
// this client, a change made elsewhere, a finished generation, the closed
// «Герои» screen. A step of the carousel asks for nothing.
//
// The request failed (or an older backend has no such route) → nothing is marked;
// the versions already known stay, so the pictures on screen are not loaded again.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getJson } from '../../../api/client';
import { onPlaybackPrepared } from '../../../state/generateStore';
import { bookResource, onResourceInvalidated } from '../../../state/resourceInvalidations';
import { bookScreen } from '../bookScreen';
import { unitId } from '../carousel/tapeItem';
import type { TapeItem } from '../editorTape';

/** One event often comes with another (a saved hero and its closed screen). */
export const IMAGE_STATES_SETTLE_MS = 100;

export interface TapeImageState {
  /** There is a picture, but the frame changed after it was made. */
  stale: boolean;
  /** Drawn from the text for want of a node with Edit-2511 — not stale. */
  noReference: boolean;
  /** null — there is no picture, or nothing is known about it. */
  version: string | null;
}
export type ImageStateOf = (item: TapeItem | null) => TapeImageState;

interface ImageStatesResponse {
  items?: Array<{
    gen_chapter_id: string;
    gen_scene_id: string;
    units?: Record<string, { state: 'ready' | 'stale' | 'pending' | 'missing' | 'no_reference'; reason?: string; version: string | null }>;
  }>;
}

const UNKNOWN: TapeImageState = { stale: false, noReference: false, version: null };
/** The one picture of a page. */
const PAGE_UNIT = 'page';

const keyOf = (chapterId: string, sceneId: string, unit: string): string => `${chapterId}\n${sceneId}\n${unit}`;

function readStates(answer: ImageStatesResponse): Map<string, TapeImageState> {
  const out = new Map<string, TapeImageState>();
  for (const item of answer.items ?? []) {
    for (const [unit, { state, version }] of Object.entries(item.units ?? {})) {
      out.set(keyOf(item.gen_chapter_id, item.gen_scene_id, unit), {
        stale: state === 'stale',
        noReference: state === 'no_reference',
        version,
      });
    }
  }
  return out;
}

const unmarked = (states: Map<string, TapeImageState>): Map<string, TapeImageState> =>
  new Map([...states].map(([key, { version }]) => [key, { stale: false, noReference: false, version }]));

export function useImageStates(bid: string): ImageStateOf {
  const [known, setKnown] = useState<{ bid: string; states: Map<string, TapeImageState> } | null>(null);
  const reread = useRef<() => void>(() => {});

  useEffect(() => {
    if (!bid) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reading = false;
    let again = false; // changed while the answer was on its way
    const read = async (): Promise<void> => {
      if (reading) { again = true; return; }
      reading = true;
      do {
        again = false;
        let states: Map<string, TapeImageState> | null = null;
        try {
          states = readStates(await getJson<ImageStatesResponse>(`/book/${encodeURIComponent(bid)}/image-states`, { signal: stop.signal, quiet: true }));
        } catch { /* nothing is marked */ }
        if (stop.signal.aborted) return;
        const fresh = states;
        setKnown((was) => (fresh ? { bid, states: fresh } : was?.bid === bid ? { bid, states: unmarked(was.states) } : null));
      } while (again);
      reading = false;
    };
    reread.current = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void read(); }, IMAGE_STATES_SETTLE_MS);
    };
    void read();
    const offs = [
      onResourceInvalidated((e) => { if (e.resource === bookResource(bid)) reread.current(); }),
      onPlaybackPrepared((prep) => { if (prep.bookId === bid) reread.current(); }),
    ];
    return () => {
      stop.abort();
      clearTimeout(timer);
      reread.current = () => {};
      offs.forEach((off) => off());
    };
  }, [bid]);

  // «Герои» (the list or a card) was closed: portraits and looks are written there
  // past the draft.
  const kind = bookScreen.value?.kind;
  const heroes = kind === 'heroes' || kind === 'hero';
  const wasHeroes = useRef(heroes);
  useEffect(() => {
    if (wasHeroes.current && !heroes) reread.current();
    wasHeroes.current = heroes;
  }, [heroes]);

  const states = known?.bid === bid ? known.states : null;
  return useCallback((item) => {
    if (!states || !item) return UNKNOWN;
    const unit = item.kind === 'page' ? PAGE_UNIT : item.unit && unitId(item.unit, item.unitIndex);
    return (unit && states.get(keyOf(item.chapterId, item.sceneId, unit))) || UNKNOWN;
  }, [states]);
}
