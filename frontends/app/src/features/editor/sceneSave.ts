// What «Save» of the Chapter / Scene / Audio / Unit tabs sends
// (ANDROID_WEB_PARITY.md, 2026-12-12 «Сохранение редактора»). Pure, tested on
// the same cases as the Android twin ui/SceneSave.kt.
//
// PATCH /book/:id/scene/:ch/:sc applies `fields` to the UNIT when the body has
// `unit_id` and to the SCENE when it does not — so a body never mixes the two:
//   chapter → { title }           (no unit_id)
//   scene   → scene fields        (no unit_id)
//   audio   → audio.voice / audio.full_text of the scene (no unit_id)
//   unit    → unit_id + unit fields
// ONLY changed fields are sent. A repeated `text` rebuilds audio.full_text on
// the server (a manual edit of it is lost), a repeated '' creates nulls — both
// make the ready layers stale for nothing.

export type SceneSaveTab = 'chapter' | 'scene' | 'audio' | 'unit';

export const SCENE_FIELD_KEYS = [
  'scene_title', 'type', 'style', 'participants', 'location.id',
  'env.time', 'env.lighting', 'env.weather', 'env.mood', 'env.atmosphere', 'env.country', 'env.epoch',
] as const;
export const UNIT_FIELD_KEYS = [
  'text', 'audio.speaker', 'audio.text', 'image.shot', 'image.prompt', 'image.negative', 'video.action',
] as const;
/** Form key → contract path: the bare `voice` would land at scene.voice, which nobody reads. */
const AUDIO_FIELDS: Readonly<Record<string, string>> = { voice: 'audio.voice', full_text: 'audio.full_text' };

type Values = Record<string, string>;

/**
 * The form value of a field, remembering the server value it started from.
 * An untouched field follows a newer server value; a typed one is kept.
 */
export function seedField(values: Values, baseline: Values, key: string, server: string): string {
  if (!(key in values) || values[key] === baseline[key]) values[key] = server;
  if (!(key in baseline) || values[key] === server) baseline[key] = server;
  return values[key];
}

/** The form keys of a tab whose value differs from what the server sent. */
export function changedKeys(tab: SceneSaveTab, values: Values, baseline: Values): string[] {
  const keys: readonly string[] = tab === 'chapter' ? ['chapter_title']
    : tab === 'scene' ? SCENE_FIELD_KEYS
    : tab === 'audio' ? Object.keys(AUDIO_FIELDS)
    : UNIT_FIELD_KEYS;
  return keys.filter((k) => k in values && values[k] !== (baseline[k] ?? ''));
}

export interface ScenePatchBody {
  fields: Record<string, string>;
  unit_id?: string;
  title?: string;
}

/** The PATCH body of a tab; null — nothing changed, no request. */
export function buildScenePatch(
  tab: SceneSaveTab, values: Values, baseline: Values, unitId: string | null = null,
): ScenePatchBody | null {
  const changed = changedKeys(tab, values, baseline);
  if (changed.length === 0) return null;
  if (tab === 'chapter') {
    const title = values['chapter_title'].trim();
    return title ? { fields: {}, title } : null; // a chapter name is never cleared
  }
  const fields: Record<string, string> = {};
  for (const k of changed) fields[tab === 'audio' ? AUDIO_FIELDS[k] : k] = values[k];
  if (tab !== 'unit') return { fields };
  // Without the id the server would write unit fields into the scene.
  if (!unitId) throw new Error('No unit id');
  return { fields, unit_id: unitId };
}
