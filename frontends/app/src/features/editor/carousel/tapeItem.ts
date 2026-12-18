// What a tape element is called and where its picture is: shared by the carousel
// cards, the desktop stage, the rail and the zoom.
import { mediaUrl } from '../../../api/client';
import type { BookUnit } from '../../../api/models';
import { t, tf } from '../../../app/i18n';
import type { TapeItem } from '../editorTape';

// Unit id fallback (EditFragment: unit.id ?: "iu%04d").
export function unitId(u: BookUnit, index: number): string {
  return u.id ?? `iu${String(index).padStart(4, '0')}`;
}

/** The caption of a tape element: a page — its server label, a unit — «Модуль N»;
 *  with an outdated picture — «Модуль N · устарело»; a picture drawn from the text
 *  for want of a node — «Модуль N · без референса». */
export function tapeItemLabel(item: TapeItem, stale = false, noReference = false): string {
  const label = item.kind === 'page' ? item.label : `${t('navigate_unit')} ${item.unitIndex + 1}`;
  if (stale) return tf('image_stale_label', label);
  return noReference ? tf('image_no_reference_label', label) : label;
}

/** The picture of a tape element. A page has one file and one route — the
 *  player's GET /scene/:book/_pages/:page_id/image (revalidated by ETag); a
 *  unit has a capped preview and the original. null — nothing to show.
 *  `version` — of the picture on the server (useImageStates): a regenerated one
 *  has a new URL and is shown at once. */
export function tapeImageUrl(bid: string, bld: string, item: TapeItem, size: 'preview' | 'full', version: string | null = null): string | null {
  const pair = `${encodeURIComponent(bid)}/${encodeURIComponent(item.chapterId)}/${encodeURIComponent(item.sceneId)}`;
  const build = `?build_id=${encodeURIComponent(bld)}${version ? `&v=${encodeURIComponent(version)}` : ''}`;
  if (item.kind === 'page') return mediaUrl(`/scene/${pair}/image${build}`);
  if (!item.unit) return null;
  const iu = encodeURIComponent(unitId(item.unit, item.unitIndex));
  return mediaUrl(`/${size === 'full' ? 'iu-image' : 'preview'}/${pair}/${iu}${build}`);
}

// The type badge of a page card: page_kind in words. An unknown (or missing)
// kind still gets a word — the card is a page either way (VBOOK_V5_API.md §8).
export function pageKindLabel(kind: string | null | undefined): string {
  switch (kind) {
    case 'cover': return t('page_kind_cover');
    case 'chapter_title': return t('page_kind_chapter_title');
    case 'part_title': return t('page_kind_part_title');
    case 'epigraph': return t('page_kind_epigraph');
    default: return t('page_kind_unknown');
  }
}
