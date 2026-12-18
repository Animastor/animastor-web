import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../app/i18n';

// The picture of a tape element with its «not generated» fallback — shared by
// the carousel cards, the desktop stage and the rail. `children` lie over the
// picture and go away with it.
export function TapeImage({ src, alt = '', imgClass, stale = false, noReference = false, missing, onRatio, children }: {
  src: string | null;
  alt?: string;
  imgClass: string;
  /** The frame changed after the picture was made: dimmed. */
  stale?: boolean;
  /** Drawn from the text for want of a node: shown as a usual picture, only with a hint. */
  noReference?: boolean;
  missing: JSX.Element;
  /** The picture's width / height, once the browser knows it; null — there is no picture. */
  onRatio?: (ratio: number | null) => void;
  children?: ComponentChildren;
}) {
  const [failed, setFailed] = useState(false);
  // By URL, not by unit id: ids repeat from scene to scene.
  useEffect(() => { setFailed(false); }, [src]);
  if (!src || failed) return missing;
  return (
    <>
      <img
        class={imgClass + (stale ? ' tape-image--stale' : '')} src={src} alt={alt}
        title={stale ? t('image_stale_hint') : noReference ? t('image_no_reference_hint') : undefined} loading="lazy" decoding="async"
        onLoad={(e) => {
          const { naturalWidth, naturalHeight } = e.currentTarget;
          if (naturalWidth > 0 && naturalHeight > 0) onRatio?.(naturalWidth / naturalHeight);
        }}
        onError={() => { setFailed(true); onRatio?.(null); }}
      />
      {children}
    </>
  );
}
