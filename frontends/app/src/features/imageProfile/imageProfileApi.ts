// Image profile of a book (IMAGE_REFERENCES.md §2): how its frames are drawn —
// from the passport text or from the hero references — and the mode of the latter.
// Stored in layer-config; a change only makes ready images out of date, it starts nothing.
import { ApiError, getJson, putJson } from '../../api/client';
import { t } from '../../app/i18n';
import type { LayerConfigResponse } from '../../api/models';
import type { ImagesAffected } from '../heroes/heroModel';

export interface ImageProfile { image_profile: 'passport' | 'reference'; image_reference_mode: 'quality' | 'draft' }

const path = (bookId: string): string => `/book/${encodeURIComponent(bookId)}`;

/** null — a server before stage 2: it has no such setting and the card is not shown. */
export function imageProfileOf(cfg: Pick<LayerConfigResponse, 'image_profile' | 'image_reference_mode'> | null | undefined): ImageProfile | null {
  if (cfg?.image_profile !== 'passport' && cfg?.image_profile !== 'reference') return null;
  return { image_profile: cfg.image_profile, image_reference_mode: cfg.image_reference_mode === 'draft' ? 'draft' : 'quality' };
}

/** READ: how many ready images and videos would go out of date with this profile. */
export function imageProfileAffected(bookId: string, p: ImageProfile): Promise<ImagesAffected> {
  return getJson(`${path(bookId)}/image-profile/affected?image_profile=${p.image_profile}&image_reference_mode=${p.image_reference_mode}`, { cache: 'no-store' });
}

export function saveImageProfile(bookId: string, p: ImageProfile): Promise<LayerConfigResponse & { affected_count?: number | null }> {
  return putJson(`${path(bookId)}/layer-config`, p);
}

export function imageProfileErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'image_profile_busy') return t('image_profile_busy');
  if (e instanceof ApiError && e.code === 'book_not_registered') return t('layer_config_not_registered');
  return (e as Error)?.message || String(e);
}
