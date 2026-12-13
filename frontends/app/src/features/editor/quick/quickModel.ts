// Pure rules of the quick block (EDITOR_LAYOUT_V2.md §4, task 6): the camera
// shots of §4.1 and the heroes of one frame (§4.2).
import type { BookScene, BookUnit } from '../../../api/models';
import { t } from '../../../app/i18n';
import type { StrKey } from '../../../app/i18n';
import { NARRATOR_ID } from '../../heroes/heroModel';
import type { Hero } from '../../heroes/heroModel';

const SHOT_KEY: Record<string, StrKey> = {
  wide: 'shot_wide',
  medium: 'shot_medium',
  close: 'shot_close',
  detail: 'shot_detail',
  environment: 'shot_environment',
  reaction: 'shot_reaction',
};

/** The six codes of the AI visual rules; the book stores the English one. */
export const SHOT_CODES = Object.keys(SHOT_KEY) as readonly string[];

export interface ShotOption {
  /** What is written to the book. */
  value: string;
  label: string;
  /** A value outside the six: shown as it is, not replaced while it stays. */
  custom: boolean;
}

/**
 * «Не задан», the six codes, then the current value when it is not one of them.
 * The format does not limit the shot, so an unknown code is kept as typed.
 */
export function shotOptions(current: string): ShotOption[] {
  const out: ShotOption[] = [{ value: '', label: t('shot_unset'), custom: false }];
  for (const code of SHOT_CODES) out.push({ value: code, label: t(SHOT_KEY[code]), custom: false });
  if (current && !SHOT_CODES.includes(current)) out.push({ value: current, label: current, custom: true });
  return out;
}

/** Human label of a shot value; an unknown one is shown as it is. */
export function shotLabel(current: string): string {
  const key = SHOT_KEY[current];
  return key ? t(key) : current || t('shot_unset');
}

/**
 * Heroes of THIS frame — the same rule as backend/src/image/prompt-builder.js
 * (`resolveFrameParticipants`): keys of `unit.state` in `scene.participants`
 * order, an extra key after them; no keys → the scene participants.
 */
export function frameHeroIds(unit: BookUnit | null | undefined, scene: BookScene | null | undefined): string[] {
  const sceneIds = (Array.isArray(scene?.participants) ? scene.participants : []).filter((id): id is string => !!id);
  const state = unit?.state;
  const unitIds = state && typeof state === 'object'
    ? Object.keys(state).filter((id) => typeof id === 'string' && id !== '')
    : [];
  if (!unitIds.length) return sceneIds;
  const inUnit = new Set(unitIds);
  const inScene = new Set(sceneIds);
  return [...sceneIds.filter((id) => inUnit.has(id)), ...unitIds.filter((id) => !inScene.has(id))];
}

/**
 * The heroes to show as chips: the frame without the narrator — a voice, not
 * somebody in the picture. The format fixes the id and the role (VBOOK_FORMAT_V4.md).
 */
export function chipHeroIds(unit: BookUnit | null | undefined, scene: BookScene | null | undefined, heroes: Hero[]): string[] {
  const voices = new Set([NARRATOR_ID, ...heroes.filter((h) => h.role === 'narrator').map((h) => h.id)]);
  return frameHeroIds(unit, scene).filter((id) => !voices.has(id));
}

/**
 * The text for a closed row: whole when it fits, else the longest start with
 * «…» — in place of the punctuation before it («Никого.» → «Никого…»).
 */
export function cutPreview(text: string, fits: (shown: string) => boolean): string {
  if (fits(text)) return text;
  const chars = [...text];
  const cut = (n: number): string => chars.slice(0, n).join('').replace(/[\s.,;:!?…–—-]+$/u, '') + '…';
  let [low, high] = [0, chars.length - 1];
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(cut(mid))) low = mid; else high = mid - 1;
  }
  return cut(low);
}
