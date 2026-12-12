// The body of PATCH /book/:id/scene/:ch/:sc for the chapter / scene / unit
// targets of the editor draft (EDITOR_LAYOUT_V2.md §6.1; ANDROID_WEB_PARITY.md
// 2026-12-12 «Сохранение редактора»). Pure.
//
// The server applies `fields` to the UNIT when the body has `unit_id` and to
// the SCENE when it does not — so a body never mixes the two:
//   chapter → { fields: {}, title }   (no unit_id)
//   scene   → scene fields, audio.*, look_patch.*   (no unit_id)
//   unit    → unit_id + unit fields
// ONLY changed fields are sent. A repeated `text` rebuilds audio.full_text on
// the server (a manual edit of it is lost), a repeated '' creates nulls — both
// make the ready layers stale for nothing.

export const SCENE_FIELD_KEYS = [
  'scene_title', 'type', 'style', 'participants', 'location.id',
  'env.time', 'env.lighting', 'env.weather', 'env.mood', 'env.atmosphere', 'env.country', 'env.epoch',
] as const;
/** Contract paths: the bare `voice` would land at scene.voice, which nobody reads. */
export const SCENE_AUDIO_KEYS = ['audio.voice', 'audio.full_text'] as const;
export const UNIT_FIELD_KEYS = [
  'text', 'audio.speaker', 'audio.text', 'image.shot', 'image.prompt', 'image.negative', 'video.action',
] as const;
export const LOOK_PATCH_PREFIX = 'look_patch.';

export interface ScenePatchBody {
  fields: Record<string, string>;
  unit_id?: string;
  title?: string;
}

const sceneKeys: readonly string[] = [...SCENE_FIELD_KEYS, ...SCENE_AUDIO_KEYS];
const unitKeys: readonly string[] = UNIT_FIELD_KEYS;

/** Changed fields of one target → the PATCH body; null — nothing to send. */
export function buildScenePatch(
  kind: 'chapter' | 'scene' | 'unit', changes: Readonly<Record<string, string>>, unitId: string | null = null,
): ScenePatchBody | null {
  if (kind === 'chapter') {
    const title = changes.title?.trim();
    return title ? { fields: {}, title } : null; // a chapter name is never cleared
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(changes)) {
    const own = kind === 'unit' ? unitKeys.includes(k) : sceneKeys.includes(k) || k.startsWith(LOOK_PATCH_PREFIX);
    if (own) fields[k] = k.startsWith(LOOK_PATCH_PREFIX) ? v.trim() : v;
  }
  if (Object.keys(fields).length === 0) return null;
  if (kind === 'scene') return { fields };
  // Without the id the server would write unit fields into the scene.
  if (!unitId) throw new Error('No unit id');
  return { fields, unit_id: unitId };
}
