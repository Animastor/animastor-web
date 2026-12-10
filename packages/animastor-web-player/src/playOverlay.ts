// What the Play viewport shows over the picture and in the status row:
// the centred placeholder, the "Не сгенерировано" badge and the status text.
//
// Thin client: the only inputs about readiness are the server's — the number
// of SHOWN elements of GET /playback-queue (`shownCount`: mode ready or
// preview, i.e. uiState.sceneCount = queueRefs(queue).length), whether the
// current element is a draft (its queue mode is preview) and the engine's own
// "the current unit is not generated" flag, which itself comes from the
// storyboard states. No readiness is derived here.
//
// Rules (fix/player-not-generated-overlay, 09.12.2026; 0.3.0 — решение 21,
// поправка 10.12):
//   1. The queue has neither ready nor preview elements → only the centred
//      hint «Начните генерацию … «Генератор»»; no badge; the status row says
//      «Не сгенерировано» once — never the same text as the centred hint.
//   2. Otherwise a unit without a picture → the «Не сгенерировано» badge at
//      the TOP of the stage (`badge: 'top'`, never centred); the status row
//      shows the normal phase text.
//   3. While a preview element plays (or is paused / loaded) → the discreet
//      «Черновик» label (`draft: true`), top-left: it never covers the
//      subtitles (bottom) nor the badge (top centre).
// Android parity: PlayOverlay.kt (animastor-android), same rules and keys.
import type { PlaybackUiState } from './playbackStore';
import type { PlayerI18nKey } from './ports';

export interface PlayOverlayInput {
  /** A book is open (host session or adopted by the engine). */
  hasBook: boolean;
  /** Shown elements of GET /playback-queue: mode ready or preview. */
  shownCount: number;
  /** The current element plays in the draft (preview) mode. */
  currentPreview: boolean;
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
  /** The «Черновик» label (top-left) — a preview element is on the stage. */
  draft: boolean;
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
  const noPlayable = i.hasBook && i.shownCount === 0 && i.phase === 'IDLE';
  const error = i.errorMessage ? { text: `Error: ${i.errorMessage}` } : null;

  if (noPlayable) {
    return {
      placeholder: 'play_placeholder_no_generation',
      badge: 'none',
      draft: false,
      status: error ?? { key: 'iu_not_generated' },
    };
  }

  let placeholder: PlayerI18nKey | null = null;
  if (i.phase === 'IDLE') placeholder = i.hasBook ? 'play_generate_hint' : 'play_placeholder';

  return {
    placeholder,
    badge: i.missingPosition || i.iuMissing ? 'top' : 'none',
    draft: i.hasBook && i.currentPreview && i.phase !== 'IDLE',
    status: error ?? { key: phaseStatus(i) },
  };
}
