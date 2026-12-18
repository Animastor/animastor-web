// Image profile of a book (IMAGE_REFERENCES.md §2): how its frames are drawn —
// from the passport text or from the hero references — and the mode of the latter.
// Stored in layer-config; a change only makes ready images out of date, it starts nothing.
import { ApiError, getJson, putJson } from '../../api/client';
import { t, tf } from '../../app/i18n';
import type { LayerConfigResponse } from '../../api/models';
import type { ImagesAffected } from '../heroes/heroModel';

export interface ImageProfile {
  image_profile: 'passport' | 'reference';
  image_reference_mode: 'quality' | 'draft';
  image_path_reason?: string | null;
}
export type ImagePath = Pick<ImageProfile, 'image_profile' | 'image_path_reason'>;

const path = (bookId: string): string => `/book/${encodeURIComponent(bookId)}`;

/** null — a server before stage 2: it has no such setting and the card is not shown. */
export function imageProfileOf(cfg: Pick<LayerConfigResponse, 'image_profile' | 'image_path_reason' | 'image_reference_mode'> | null | undefined): ImageProfile | null {
  if (cfg?.image_profile !== 'passport' && cfg?.image_profile !== 'reference') return null;
  return {
    image_profile: cfg.image_profile,
    image_reference_mode: cfg.image_reference_mode === 'draft' ? 'draft' : 'quality',
    image_path_reason: cfg.image_path_reason ?? null,
  };
}

/** The book's actual image path (IMAGE_REFERENCES.md §2, §8.1); null — an old server. */
export function imagePathOf(cfg: Pick<LayerConfigResponse, 'image_profile' | 'image_path_reason'> | null | undefined): ImagePath | null {
  const p = imageProfileOf(cfg);
  return p ? { image_profile: p.image_profile, image_path_reason: p.image_path_reason } : null;
}

/** «Путь книги: по референсам» | «Путь книги: по тексту: нет ноды с Edit-2511». */
export function imagePathText(path: ImagePath | null | undefined): string | null {
  if (!path) return null;
  if (path.image_profile === 'reference') return tf('image_path_label', t('image_path_reference'));
  const reason = path.image_path_reason === 'no_reference_worker'
    ? 'image_path_text_no_worker'
    : 'image_path_text';
  return tf('image_path_label', t(reason));
}

/** READ: how many ready images and videos would go out of date with this mode. */
export function imageProfileAffected(bookId: string, mode: ImageProfile['image_reference_mode']): Promise<ImagesAffected> {
  return getJson(`${path(bookId)}/image-profile/affected?image_reference_mode=${mode}`, { cache: 'no-store' });
}

/** Only the mode is a setting now (IMAGE_REFERENCES.md §2: image_profile is ignored by the server). */
export function saveImageProfile(bookId: string, mode: ImageProfile['image_reference_mode']): Promise<LayerConfigResponse & { affected_count?: number | null }> {
  return putJson(`${path(bookId)}/layer-config`, { image_reference_mode: mode });
}

export function imageProfileErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'image_profile_busy') return t('image_profile_busy');
  if (e instanceof ApiError && e.code === 'book_not_registered') return t('layer_config_not_registered');
  return (e as Error)?.message || String(e);
}
