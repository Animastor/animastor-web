// Player-local vendored model types (the navigator/file extraction precedent —
// docs/architecture/web-player-module-extraction-audit.md §8.1).
//
// VBook 5 (0.2.0): the player reads ONLY GET /playback-queue (order, labels,
// readiness, durations, versioned media URLs) and the scene storyboard —
// structural copies of the server shapes (animastor-docs
// 05-frontend/VBOOK_V5_API.md §4). There is no client-side scene list:
// sceneRefs() / scene_list traversal / GET /status are gone.
//
// 0.3.0 (VBOOK_FORMAT_V5 решение 21, поправка 10.12; решение 23): «готово» и
// «можно показать» — разные вещи. The queue item's `mode` says how the player
// SHOWS it: ready → as before; preview → draft (silence on a timer, subtitles /
// frames by the storyboard; a page — its text over the curtains); none →
// skipped. `playable` stays the readiness answer (navigator / generator).

/** Readiness of a layer (VBOOK_FORMAT_V5 решение 20) — the server's word. */
export type ReadinessState = 'ready' | 'stale' | 'pending' | 'missing' | 'none';

/** How the player shows a queue element (решение 21, поправка 10.12). */
export type QueueMode = 'ready' | 'preview' | 'none';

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
  /** ready (= playable) | preview (draft) | none — absent on a pre-0.4 server. */
  mode?: QueueMode;
  /** Draft length (s) of a preview element; null otherwise. */
  preview_duration_sec?: number | null;
  /** A page in preview: the text of its picture. */
  preview_text?: string | null;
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
  /** Elements in preview mode (backend @animastor/player 0.4.0). */
  preview?: number;
  items: PlaybackQueueItem[];
  background: { image: string | null };
}

/**
 * One element of the player queue — an item of GET /playback-queue in mode
 * ready or preview (решение 21, поправка 10.12: what is not generated is shown
 * as a draft; `none` is skipped). Identity = the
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
  /** Exact duration (ready audio) / the page hold, or the draft length of a
   *  preview element — the server's number. */
  durationSec?: number | null;
  /** The element plays in the draft (preview) mode: no audio is requested. */
  preview?: boolean;
  /** A page in preview: its text, shown large over the curtains. */
  previewText?: string | null;
}

/** The element's display mode; a pre-0.4 server has no `mode` → by `playable`. */
export function itemMode(it: PlaybackQueueItem): QueueMode {
  if (it.mode === 'ready' || it.mode === 'preview' || it.mode === 'none') return it.mode;
  return it.playable ? 'ready' : 'none';
}

/** The shown elements of the queue (mode ready or preview), in order (thin
 *  client: the server decides the mode and the draft length). */
export function queueRefs(queue: PlaybackQueue): SceneRef[] {
  return (queue.items ?? []).filter((it) => itemMode(it) !== 'none').map((it) => {
    const preview = itemMode(it) === 'preview';
    return {
      chapterId: it.gen_chapter_id,
      sceneId: it.gen_scene_id,
      kind: it.kind,
      index: it.index,
      label: it.label,
      // a draft never requests audio (решение 23: there is no silent file)
      audioUrl: !preview && it.audio ? it.audio.url : null,
      storyboardUrl: it.kind === 'scene' ? (it.storyboard ?? null) : null,
      videoUrl: !preview && it.video ? it.video.url : null,
      imageUrl: it.kind === 'page' ? (it.image ?? null) : null,
      durationSec: preview ? (it.preview_duration_sec ?? null) : it.duration_sec,
      preview,
      previewText: preview && it.kind === 'page' ? (it.preview_text ?? null) : null,
    };
  });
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
