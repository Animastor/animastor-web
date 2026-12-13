// The places of the editor (EDITOR_LAYOUT_V2.md §3, §4): which button, quick
// field or page section holds a draft field. The rail marks its buttons with it
// and a jump to a field opens the right place. Pure.
import { parseTarget, targets } from './draftFields';
import type { DraftEntries } from './draftStore';

/** Buttons of the «кадр» group: a sheet on the phone, the inspector on desktop. */
export type FrameId = 'unit' | 'scene' | 'audio' | 'chapter';
/** Buttons of the «книга» group: full-screen views. */
export type BookButtonId = 'heroes' | 'locations' | 'book';

/** П2: these unit fields are in the quick block and nowhere else. */
export const QUICK_UNIT_FIELDS: ReadonlySet<string> = new Set(['text', 'image.prompt', 'video.action', 'image.shot', 'image.negative']);
/** A field inside another quick row: open the row of the value to reach it. */
export const QUICK_ROW_OF: Readonly<Record<string, string>> = { 'image.negative': 'image.prompt' };
/** Page fields under «Ещё» (the inspector on desktop). */
export const PAGE_MORE_FIELDS: ReadonlySet<string> = new Set(['voice', 'noAudio', 'prompt', 'hold']);

/** Where a field of a draft target is edited. */
export function fieldHome(key: string, field: string): FrameId | BookButtonId | 'quick' | 'more' {
  switch (parseTarget(key).kind) {
    case 'unit': return QUICK_UNIT_FIELDS.has(field) ? 'quick' : 'unit';
    case 'scene': return field.startsWith('audio.') ? 'audio' : 'scene';
    case 'chapter': return 'chapter';
    case 'page': return PAGE_MORE_FIELDS.has(field) ? 'more' : 'quick';
    case 'hero': return 'heroes';
    case 'location': return 'locations';
    default: return 'book';
  }
}

/** The buttons with unsaved edits inside: of THIS unit, scene and chapter, and of the whole book. */
export function unsavedButtons(
  entries: DraftEntries, at: { chapterId: string; sceneId: string; unitId: string } | null,
): Set<string> {
  const own = at && [targets.chapter(at.chapterId), targets.scene(at.chapterId, at.sceneId), targets.unit(at.chapterId, at.sceneId, at.unitId)];
  const out = new Set<string>();
  for (const [key, fields] of Object.entries(entries)) {
    const kind = parseTarget(key).kind;
    if (kind === 'page') continue;
    if ((kind === 'unit' || kind === 'scene' || kind === 'chapter') && !own?.includes(key)) continue;
    for (const field of Object.keys(fields)) out.add(fieldHome(key, field));
  }
  return out;
}
