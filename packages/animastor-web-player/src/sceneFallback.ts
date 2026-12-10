// Pure scene-fallback decision (no DOM, no signals, no imports from
// playbackStore.ts) — docs/05-frontend/PLAYER_STATE_MACHINE_DESIGN.md
// §«Сцена без готового аудио». Android mirror: PlayerSceneFallback.kt
// (same rules, same fixtures in the JVM test).
//
// 0.3.0 (VBook 5 решение 21, поправка 10.12; решение 23): this is the path of a
// PREVIEW element of GET /playback-queue (no audio is requested — there is no
// silent file any more) and of ready audio that fails to download.
// A scene without audio is NOT an error: it is
// played as a placeholder — silence, the storyboard units in order, each for
// its server duration_ms (the same timeline the subtitles use), images or the
// "missing" placeholder — and the player moves on to the next scene.
// Only a scene with nothing at all to show (no audio, no unit with text or a
// ready image) is reported, and even then the book does not stop: the player
// skips to the next scene after NOTHING_TO_PLAY_SKIP_MS.

export type ScenePlaybackMode = 'AUDIO' | 'PLACEHOLDER' | 'NOTHING';

/** Minimal shape of a unit the decision needs (IuImageItem / RawIu satisfy it). */
export interface FallbackIu {
  text: string | null;
  /** CURTAINS — a page whose picture is not ready (VBook 5): shows the curtains. */
  status: 'READY' | 'NOT_GENERATED' | 'FAILED' | 'CURTAINS';
}

/** How long the "nothing to play" message stays before the skip. */
export const NOTHING_TO_PLAY_SKIP_MS = 2000;

/** A unit is playable when it has text (subtitle) or a ready image. */
export function isPlayableUnit(iu: FallbackIu): boolean {
  return (iu.text != null && iu.text.trim() !== '') || iu.status === 'READY';
}

/**
 * Decide how a fetched scene is played.
 * @param audioBytes size of the downloaded scene audio (0 = not ready / not fetched / failed)
 * @param ius        the storyboard units with image status
 */
export function resolveScenePlayback(audioBytes: number, ius: readonly FallbackIu[]): ScenePlaybackMode {
  if (audioBytes > 0) return 'AUDIO';
  return ius.some(isPlayableUnit) ? 'PLACEHOLDER' : 'NOTHING';
}

/** The message shown for a scene with nothing to play (raw, like the other player errors). */
export function nothingToPlayMessage(sceneKey: string): string {
  return `Scene ${sceneKey}: nothing to play (no audio and no text) — skipping`;
}
