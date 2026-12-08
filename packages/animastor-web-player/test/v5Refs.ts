// VBook 5 test helper: a queue element (SceneRef) as GET /playback-queue
// gives it — versioned media URLs (absolute /api/v1 paths), no /status.
import type { SceneRef } from '../src/models';

export interface RefOpts {
  audio?: boolean;
  video?: boolean;
  version?: string;
  book?: string;
}

export function sceneRef(chapterId: string, sceneId: string, o: RefOpts = {}): SceneRef {
  const v = o.version ?? '1';
  const base = `/api/v1/scene/${o.book ?? 'book'}/${chapterId}/${sceneId}`;
  return {
    chapterId, sceneId, kind: 'scene',
    audioUrl: o.audio === false ? null : `${base}/audio?v=${v}`,
    storyboardUrl: `${base}/storyboard?v=${v}`,
    videoUrl: o.video ? `${base}/video?v=${v}` : null,
    durationSec: null,
  };
}

export function pageRef(pageId: string, o: { audio?: boolean; image?: boolean; durationSec: number; version?: string; book?: string }): SceneRef {
  const v = o.version ?? '1';
  const base = `/api/v1/scene/${o.book ?? 'book'}/_pages/${pageId}`;
  return {
    chapterId: '_pages', sceneId: pageId, kind: 'page',
    audioUrl: o.audio ? `${base}/audio?v=${v}` : null,
    imageUrl: o.image ? `${base}/image?v=${v}` : null,
    storyboardUrl: null, videoUrl: null,
    durationSec: o.durationSec,
  };
}

/** The storyboard image field of a ready unit picture. */
export function readyImage(unitId: string, v = '1') {
  return { url: `/api/v1/iu-image/book/ch/sc/${unitId}?v=${v}`, state: 'ready' as const };
}
