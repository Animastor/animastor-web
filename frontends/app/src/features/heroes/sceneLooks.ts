// Scene tab — the one-off look patch of a scene (VBOOK_FORMAT_V4.md §4a.4).
//
// The scene editor shows «passport in this scene» blocks {hero id, fields};
// every field is a key of the editor draft,
// `look_patch.<hero_id>.<appearance|clothes|video_tokens>` — ONLY the changed
// ones are sent; '' removes a field (the backend drops empty maps). `passport.*`
// of a scene is gone in VBook 4 (400 legacy_field) and is never sent.

export const LOOK_PATCH_FIELDS = ['appearance', 'clothes', 'video_tokens'] as const;

/** Stands for the hero id of a block while no valid id is typed: such a block
 *  is kept in the draft but cannot be saved. */
export const NO_HERO_PREFIX = '?';

type PatchValue = string | string[] | null | undefined;

/** A stored patch value as the editor text (video_tokens: "a, b"). */
export function lookPatchText(value: PatchValue): string {
  if (Array.isArray(value)) return value.join(', ');
  return typeof value === 'string' ? value : '';
}
