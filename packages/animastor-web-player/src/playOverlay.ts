// What the Play viewport shows over the picture and in the status row:
// the centred placeholder, the "Не сгенерировано" badge and the status text.
//
// Thin client: the only inputs about readiness are the server's — the number
// of PLAYABLE elements of GET /playback-queue (`playableCount`, i.e.
// uiState.sceneCount = queueRefs(queue).length) and the engine's own "the
// current element/unit is not generated" flags, which themselves come from
// the queue/storyboard states. No readiness is derived here.
//
// Rules (fix/player-not-generated-overlay, 09.12.2026):
//   1. No playable element in the queue → only the centred hint
//      «Начните генерацию … «Генератор»»; no badge (it used to sit on top of
//      the hint); the status row says «Не сгенерировано» once — never the
//      same text as the centred hint.
//   2. Playable elements exist but the current one is not generated → the
//      badge sits at the TOP of the stage (`badge: 'top'`, never centred: it
//      must not cover the picture or the hints); the status row shows the
//      normal phase text (no second «Не сгенерировано»).
// Android parity: PlayOverlay.kt (animastor-android), same rules and keys.
import type { PlaybackUiState } from './playbackStore';
import type { PlayerI18nKey } from './ports';

export interface PlayOverlayInput {
  /** A book is open (host session or adopted by the engine). */
  hasBook: boolean;
  /** Playable elements of GET /playback-queue (the server's `playable`). */
  playableCount: number;
  phase: PlaybackUiState['phase'];
  errorMessage: string | null;
  /** External seek to an element that is not in the playable queue. */
  missingPosition: boolean;
  /** The current unit has no generated picture (engine flag). */
  iuMissing: boolean;
}

export interface PlayOverlayModel {
  /** Centred placeholder text key, or null. */
  placeholder: PlayerI18nKey | null;
  /** The «Не сгенерировано» badge: hidden or at the top of the stage. */
  badge: 'none' | 'top';
  /** Status row: an i18n key, or a literal error line. */
  status: { key: PlayerI18nKey } | { text: string };
}

function phaseStatus(i: PlayOverlayInput): PlayerI18nKey {
  switch (i.phase) {
    case 'LOADING_BOOK':
    case 'GENERATING':
    case 'DOWNLOADING':
    case 'IMPORTING_TXT':
    case 'BUFFERING':
      return 'play_loading';
    case 'SCENE_READY':
      return 'play_ready';
    case 'PLAYING':
      return 'play_playing';
    case 'PAUSED':
      return 'play_paused';
    case 'IDLE':
    default:
      if (!i.hasBook) return 'empty_state';
      return 'empty_state_book_loaded';
  }
}

export function playOverlay(i: PlayOverlayInput): PlayOverlayModel {
  const noPlayable = i.hasBook && i.playableCount === 0 && i.phase === 'IDLE';
  const error = i.errorMessage ? { text: `Error: ${i.errorMessage}` } : null;

  if (noPlayable) {
    return {
      placeholder: 'play_placeholder_no_generation',
      badge: 'none',
      status: error ?? { key: 'iu_not_generated' },
    };
  }

  let placeholder: PlayerI18nKey | null = null;
  if (i.phase === 'IDLE') placeholder = i.hasBook ? 'play_generate_hint' : 'play_placeholder';

  return {
    placeholder,
    badge: i.missingPosition || i.iuMissing ? 'top' : 'none',
    status: error ?? { key: phaseStatus(i) },
  };
}
