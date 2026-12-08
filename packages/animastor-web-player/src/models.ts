// Player-local vendored model types (the navigator/file extraction precedent —
// docs/architecture/web-player-module-extraction-audit.md §8.1).
//
// VBook 5 (0.2.0): the player reads ONLY GET /playback-queue (order, labels,
// readiness, durations, versioned media URLs) and the scene storyboard —
// structural copies of the server shapes (animastor-docs
// 05-frontend/VBOOK_V5_API.md §4). There is no client-side scene list:
// sceneRefs() / scene_list traversal / GET /status are gone.

/** Readiness of a layer (VBOOK_FORMAT_V5 решение 20) — the server's word. */
export type ReadinessState = 'ready' | 'stale' | 'pending' | 'missing' | 'placeholder' | 'none';

/** Versioned media reference of the queue (`?v=` changes with the content). */
export interface QueueMedia {
  url: string;
  version: string;
}

/** GET /book/:id/playback-queue element (animastor-docs 05-frontend/VBOOK_V5_API.md §4.1). */
export interface PlaybackQueueItem {
  index: number;
  kind: 'page' | 'scene';
  label: string;
  chapter_id: string | null;
  gen_chapter_id: string;
  gen_scene_id: string;
  state: { audio: ReadinessState; image: ReadinessState; video: ReadinessState };
  playable: boolean;
  duration_sec: number | null;
  audio: QueueMedia | null;
  scene_id?: string;
  storyboard?: string | null;
  video?: QueueMedia | null;
  page_id?: string;
  page_kind?: string;
  has_audio?: boolean;
  hold_seconds?: number | null;
  image?: string | null;
}

export interface PlaybackQueue {
  book_id: string;
  build_id: string;
  total: number;
  playable: number;
  items: PlaybackQueueItem[];
  background: { image: string | null };
}

/**
 * One element of the player queue — a PLAYABLE item of GET /playback-queue
 * (решение 21: the player skips what is not playable). Identity = the
 * generation pair (`chapterId`/`sceneId`: a page is `_pages` / page_id).
 * Media URLs are the server's versioned URLs (absolute /api/v1 paths); the
 * player never builds a media URL or decides readiness itself.
 */
export interface SceneRef {
  chapterId: string;
  sceneId: string;
  kind?: 'scene' | 'page';
  /** Index of the element in the playback order (navigation / position). */
  index?: number;
  label?: string;
  /** Ready audio (versioned URL) — null/absent: no ready audio. */
  audioUrl?: string | null;
  /** Versioned storyboard URL of a scene. */
  storyboardUrl?: string | null;
  /** Ready whole-scene video (versioned URL). */
  videoUrl?: string | null;
  /** Ready page picture (versioned URL); null → curtains (решение 15). */
  imageUrl?: string | null;
  /** Exact duration (ready audio) or the page hold — the server's number. */
  durationSec?: number | null;
}

/** The playable elements of the queue, in order (thin client: no fallbacks). */
export function queueRefs(queue: PlaybackQueue): SceneRef[] {
  return (queue.items ?? []).filter((it) => it.playable).map((it) => ({
    chapterId: it.gen_chapter_id,
    sceneId: it.gen_scene_id,
    kind: it.kind,
    index: it.index,
    label: it.label,
    audioUrl: it.audio ? it.audio.url : null,
    storyboardUrl: it.kind === 'scene' ? (it.storyboard ?? null) : null,
    videoUrl: it.video ? it.video.url : null,
    imageUrl: it.kind === 'page' ? (it.image ?? null) : null,
    durationSec: it.duration_sec,
  }));
}

/** The server gives absolute /api/v1 URLs; the http port takes paths below /api/v1. */
export function apiPath(url: string): string {
  return url.startsWith('/api/v1/') ? url.slice('/api/v1'.length) : url;
}

/** GET /scene/{b}/{ch}/{sc}/storyboard — mirrors api/models.StoryboardResponse. */
export interface StoryboardResponse {
  book_id?: string | null;
  chapter_id?: string | null;
  scene_id?: string | null;
  build_id: string;
  duration_sec?: number | null;
  ius: StoryboardIu[];
}

export interface StoryboardIu {
  unit_id: string;
  scene_id?: string | null;
  text?: string | null;
  text_proportion?: number | null;
  estimated_duration_sec?: number | null;
  audio_file?: string | null;
  start_ms?: number | null;
  end_ms?: number | null;
  /** Server-computed playback duration (interval → estimate → default); the
   *  client never re-derives it (N1). */
  duration_ms?: number | null;
  /** The unit picture: versioned URL + readiness (VBook 5). */
  image?: { url: string; state: ReadinessState } | null;
}
