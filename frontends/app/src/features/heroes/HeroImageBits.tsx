// Shared pieces of the hero card images: the full-size zoom dialog (the same
// carousel ZoomDialog, closed by X / backdrop / Escape) and the «Создаётся»
// placeholder with three softly pulsing dots.
import type { JSX } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { t } from '../../app/i18n';
import { ZoomDialog } from '../editor/carousel/ZoomDialog';

export interface HeroZoomState {
  zoom: { url: string; label: string } | null;
  zoomFailed: boolean;
  openZoom: (url: string | null | undefined, label: string) => void;
  closeZoom: () => void;
  failZoom: () => void;
}

/** Full-size zoom of a hero card picture; Escape and body scroll lock are here. */
export function useHeroImageZoom(): HeroZoomState {
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const openZoom = useCallback((url: string | null | undefined, label: string) => {
    if (!url) return;
    setFailed(false);
    setZoom({ url, label });
  }, []);
  const closeZoom = useCallback(() => setZoom(null), []);
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setZoom(null); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [zoom]);
  return {
    zoom,
    zoomFailed: failed,
    openZoom,
    closeZoom,
    failZoom: useCallback(() => setFailed(true), []),
  };
}

export function HeroZoomDialog({ state }: { state: HeroZoomState }): JSX.Element {
  return <ZoomDialog zoom={state.zoom} failed={state.zoomFailed} onClose={state.closeZoom} onFail={state.failZoom} />;
}

/** «Создаётся» + three dots that grow one after another (CSS animation; no animation with prefers-reduced-motion). */
export function CreatingDots(): JSX.Element {
  return (
    <span class="hero-creating" role="status" data-testid="hero-creating">
      <span class="hero-creating__text">{t('hero_img_cand_creating')}</span>
      <span class="hero-creating__dots" aria-hidden="true">
        <span class="hero-creating__dot">.</span>
        <span class="hero-creating__dot">.</span>
        <span class="hero-creating__dot">.</span>
      </span>
    </span>
  );
}
