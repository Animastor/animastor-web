// The editor tape (VBOOK_V5_API.md «Лента редактора»): one flat list the unit
// carousel, the arrows, the rail and the zoom of the editor walk over.
//   a scene of playback_order → its units, in their JSON order;
//   a page (cover, part title, epigraph, chapter title) → ONE element.
// The order is the server's playback_order only; chapters[].scenes[] is read
// as a dictionary of scene contents, never walked to find a neighbour. Page
// labels are the server's too. Android twin: ui/EditorTape.kt.
import type { BookData, BookScene, BookUnit, PageKind } from '../../api/models';
import { findPage, playbackOrder } from '../../api/models';

export interface TapeUnit {
  kind: 'unit';
  /** Stable id of the element within the book. */
  key: string;
  chapterId: string;
  sceneId: string;
  /** null — a scene without units: it still takes one element, so the arrows never skip it. */
  unit: BookUnit | null;
  unitIndex: number;
}

export interface TapePage {
  kind: 'page';
  key: string;
  /** The generation / media pair of a page: `_pages` / page_id. */
  chapterId: string;
  sceneId: string;
  pageId: string;
  /** The chapter the page belongs to (the cover — null). */
  ownerChapterId: string | null;
  /** Ready server label («Обложка», «Титул: Глава первая»). */
  label: string;
  /** The page kind of playback_order: the card's type badge. */
  pageKind: PageKind | null;
  /** The text on the page picture; null — the page has none. */
  text: string | null;
  unitIndex: 0;
}

export type TapeItem = TapeUnit | TapePage;

const pairKey = (chapterId: string, sceneId: string): string => `${chapterId}:${sceneId}`;

export function buildEditorTape(book: BookData | null | undefined): TapeItem[] {
  const scenes = new Map<string, BookScene>();
  for (const ch of book?.chapters ?? []) {
    for (const sc of ch.scenes ?? []) {
      if (ch.chapter_id && sc.scene_id) scenes.set(pairKey(ch.chapter_id, sc.scene_id), sc);
    }
  }
  const tape: TapeItem[] = [];
  for (const el of playbackOrder(book)) {
    const chapterId = el.gen_chapter_id;
    const sceneId = el.gen_scene_id;
    const key = pairKey(chapterId, sceneId);
    if (el.kind === 'page') {
      tape.push({
        kind: 'page', key, chapterId, sceneId, pageId: sceneId,
        ownerChapterId: el.chapter_id ?? null, label: el.label,
        pageKind: el.page_kind ?? null, text: findPage(book, sceneId)?.text ?? null,
        unitIndex: 0,
      });
      continue;
    }
    const units = scenes.get(key)?.units ?? [];
    if (units.length === 0) tape.push({ kind: 'unit', key: `${key}:0`, chapterId, sceneId, unit: null, unitIndex: 0 });
    units.forEach((unit, unitIndex) => {
      tape.push({ kind: 'unit', key: `${key}:${unitIndex}`, chapterId, sceneId, unit, unitIndex });
    });
  }
  return tape;
}

/** The tape index of a position; a unit index past the end of its scene means
 *  the last unit (a unit was deleted). -1 — the element is not in the book. */
export function tapeIndexOf(
  tape: TapeItem[], pos: { chapterId: string | null; sceneId: string | null; unitIndex: number },
): number {
  let found = -1;
  for (let i = 0; i < tape.length; i++) {
    const it = tape[i];
    if (it.chapterId !== pos.chapterId || it.sceneId !== pos.sceneId) {
      if (found >= 0) break;
      continue;
    }
    if (found >= 0 && it.unitIndex > pos.unitIndex) break;
    found = i;
  }
  return found;
}

/**
 * The part of the tape the desktop rail shows around an element: one scene with
 * the pages that stand right before it (cover, part pages, chapter title). The
 * sections cut the tape without gaps, so the whole book never gets into the DOM.
 */
export function tapeSection(tape: TapeItem[], index: number): TapeItem[] {
  const at = tape[index];
  if (!at) return [];
  let end = index;
  while (end < tape.length && tape[end].kind === 'page') end++;
  const scene = tape[end];
  if (scene) while (end < tape.length && sameElement(tape[end], scene)) end++;
  let start = index;
  while (start > 0 && sameElement(tape[start - 1], at)) start--;
  while (start > 0 && tape[start - 1].kind === 'page') start--;
  return tape.slice(start, end);
}

function sameElement(a: TapeItem, b: TapeItem): boolean {
  return a.chapterId === b.chapterId && a.sceneId === b.sceneId;
}
