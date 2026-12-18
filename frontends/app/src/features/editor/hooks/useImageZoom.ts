// Full-size image of a tape element over the editor.
import { useCallback, useEffect, useState } from 'preact/hooks';
import { tapeImageUrl, tapeItemLabel } from '../carousel/tapeItem';
import type { TapeItem } from '../editorTape';
import type { ImageStateOf } from './useImageStates';

export function useImageZoom(bid: string, bld: string, imageOf: ImageStateOf) {
  // Full-size image zoom dialog (opens from the current carousel card).
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const [zoomFailed, setZoomFailed] = useState(false);

  // ── Full-size image zoom (opens from the current carousel card) ──
  // Uses the original image rather than the downscaled preview (preview is a
  // capped PNG; the zoom shows the full render). An outdated picture is shown as
  // it is, only the caption says so.
  const openZoom = useCallback((item: TapeItem | null) => {
    const { stale, noReference, version } = imageOf(item);
    const url = item && tapeImageUrl(bid, bld, item, 'full', version);
    if (!url) return;
    setZoomFailed(false);
    setZoom({ url, label: tapeItemLabel(item, stale, noReference) });
  }, [bid, bld, imageOf]);

  // Zoom dialog: Escape closes it + locks body scroll while open.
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

  return { zoom, zoomFailed, openZoom, closeZoom: () => setZoom(null), failZoom: () => setZoomFailed(true) };
}
