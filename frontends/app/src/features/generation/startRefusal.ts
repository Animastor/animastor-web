// The text of a POST /generate the server refused before any work (classifyStartError):
// one place for the Generator and for the commands of the hero card.
import { t, tf } from '../../app/i18n';
import { classifyStartError, layerLabels, voiceIdsLabel } from './commandErrors';
import type { StartErrorKind } from './commandErrors';

export function refusalText(err: Exclude<StartErrorKind, { kind: 'other' }>): string {
  switch (err.kind) {
    case 'layer_disabled':
      return tf('generate_layer_disabled', layerLabels(err.workerTypes, (type) =>
        type === 'audio' ? t('progress_label_audio') : type === 'image' ? t('progress_label_image')
          : type === 'video' ? t('progress_label_video') : type));
    case 'book_has_no_text': return t('generate_book_has_no_text');
    case 'voice_reference_required': return tf('voice_ref_required', voiceIdsLabel(err.characterIds, t('voice_narrator_lc')));
    case 'auto_exhausted': return tf('voice_auto_exhausted', voiceIdsLabel(err.characterIds, t('voice_narrator_lc')));
    case 'image_reference_required': return tf('image_ref_required', err.characterIds.join(', '));
    case 'image_reference_auto_exhausted': return tf('image_ref_exhausted', err.characterIds.join(', '));
  }
}

/** null — not a refusal of a generation command. */
export function startRefusalText(e: unknown, requested: string[]): string | null {
  const err = classifyStartError(e, requested);
  return err.kind === 'other' ? null : refusalText(err);
}
