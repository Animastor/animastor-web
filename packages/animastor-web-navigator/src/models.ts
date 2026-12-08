// Navigator-local book model types (VBook 5).
//
// Structural (NOT nominal) — they mirror the subset of the host api/models
// types the Navigator reads. The host adapter bridges the real BookData; the
// package never imports the host's api/models module.
//
// Thin client (VBOOK_V5_API.md §6): the order of rows is `playback_order`, the
// row captions are the server's `label` / `display_label`, the readiness of an
// element is the `state` of GET /playback-queue. Nothing is numbered, ordered
// or judged ready on the client.

export interface BookData {
  chapters?: BookChapter[] | null;
  playback_order?: PlaybackOrderItem[] | null;
}

export interface BookChapter {
  chapter_id?: string | null;
  type?: string | null;
  title?: string | null;
  /** Ready-made caption («Глава первая — Утро», «Пролог»); null for a `body` chapter. */
  display_label?: string | null;
  scenes?: BookScene[] | null;
}

export interface BookScene {
  scene_id?: string | null;
  scene_title?: string | null;
  /** «Сцена N» — numbered by the server inside the chapter. */
  display_label?: string | null;
  type?: string | null;
  style?: string | null;
  units?: BookUnit[] | null;
}

export interface BookUnit {
  id?: string | null;
  type?: string | null;
  text?: string | null;
}

export interface PlaybackOrderItem {
  kind: 'page' | 'scene';
  page_id?: string | null;
  page_kind?: string | null;
  scene_id?: string | null;
  chapter_id: string | null;
  gen_chapter_id: string;
  gen_scene_id: string;
  label: string;
}

/** Readiness of one layer (решение 20). */
export type ReadinessState = 'ready' | 'stale' | 'pending' | 'missing' | 'placeholder' | 'none';

/** The subset of a GET /playback-queue element the Navigator reads. */
export interface QueueItem {
  index: number;
  kind: 'page' | 'scene';
  gen_chapter_id: string;
  gen_scene_id: string;
  state: { audio: ReadinessState; image: ReadinessState; video: ReadinessState };
  playable: boolean;
  /** Versioned storyboard URL of a scene (absolute /api/v1 path). */
  storyboard?: string | null;
}

export interface PlaybackQueue {
  items: QueueItem[];
}

/** The storyboard subset: unit pictures by `image.url` (state `ready`). */
export interface StoryboardResponse {
  ius?: Array<{ unit_id?: string | null; image?: { url: string; state: ReadinessState } | null }> | null;
}

/** The generation pair of pages (VBOOK_FORMAT_V5 §media). */
export const PAGES_CHAPTER = '_pages';

/** Server URLs are absolute (/api/v1/…); the host HttpPort takes API-relative paths. */
export function apiPath(url: string): string {
  return url.startsWith('/api/v1/') ? url.slice('/api/v1'.length) : url;
}

/**
 * Compute the 1-based display index for a unit inside its scene.
 * Mirrors api/models.unitIndex — same algorithm, structural BookData input.
 */
export function unitIndex(book: BookData | null, chapterId: string | null, sceneId: string | null, unitOffset: number): number {
  if (!book || !chapterId || !sceneId) return 0;
  for (const ch of book.chapters ?? []) {
    if (ch.chapter_id === chapterId) {
      for (const sc of ch.scenes ?? []) {
        if (sc.scene_id === sceneId) return unitOffset + 1;
      }
    }
  }
  return 0;
}
