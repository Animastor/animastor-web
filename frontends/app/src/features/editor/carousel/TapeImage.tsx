import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';

// The picture of a tape element with its «not generated» fallback — shared by
// the carousel cards, the desktop stage and the rail.
export function TapeImage({ src, alt = '', imgClass, missing, onRatio, children }: {
  src: string | null;
  alt?: string;
  imgClass: string;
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
        class={imgClass} src={src} alt={alt} loading="lazy" decoding="async"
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
