// VBook 5: the «what is ready» line of the Generator — only the server counters
// of GET /assets-state (VBOOK_V5_API.md §4.5): scenes and pages apart, counted by
// readiness (a placeholder is not ready). Nothing is counted on the client.
import type { AssetsState } from '@animastor/web-generator-config';
import { tf } from '../../app/i18n';

/** «Сцены 12: озвучено 5, картинки 3 · Страницы 10: озвучено 2 из 4, картинки 6 · заглушки 1» —
 *  only the server counters of GET /assets-state (VBOOK_V5_API.md §4.5). */
export function assetsSummary(a: AssetsState | null): string | null {
  if (!a) return null;
  const parts: string[] = [];
  if (a.scenes && a.scenes.total > 0) parts.push(tf('gen_assets_scenes', a.scenes.total, a.scenes.audio_ready, a.scenes.image_ready));
  if (a.pages && a.pages.total > 0) parts.push(tf('gen_assets_pages', a.pages.total, a.pages.audio_ready, a.pages.audio_total, a.pages.image_ready));
  if ((a.audio_placeholder ?? 0) > 0) parts.push(tf('gen_assets_placeholder', a.audio_placeholder ?? 0));
  return parts.length ? parts.join(' · ') : null;
}

