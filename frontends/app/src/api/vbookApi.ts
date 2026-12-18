// VBook 5 endpoints (animastor-docs 05-frontend/VBOOK_V5_API.md §3, §4):
// the player queue, the page panel, the cover and the chapter title page.
// Thin client: the server decides what becomes stale and returns the labels.

import { deleteJson, getJson, patchJson, postJson } from './client';
import type { BookPage, PlaybackQueue, TextLayer, TextRendering } from './models';

const enc = encodeURIComponent;

/** GET /book/:id/playback-queue — the only source of the player queue. */
export function getPlaybackQueue(bookId: string): Promise<PlaybackQueue> {
  return getJson<PlaybackQueue>(`/book/${enc(bookId)}/playback-queue`);
}

/** Editable fields of a page (PATCH /pages/:pageId `fields`). `audio: null` — no narration. */
export interface PageFields {
  text?: string;
  style?: string;
  'image.prompt'?: string;
  'audio.text'?: string;
  'audio.voice'?: string;
  audio?: null;
  hold_seconds?: number | null;
  /** Partial layer over the current one; `null` resets to the kind defaults. */
  text_layer?: Partial<TextLayer> | null;
  /** `null` — by profile; `overlay` / `model` — this page. */
  text_rendering?: TextRendering | null;
}

export interface PatchPageResponse {
  saved: boolean;
  /** The rev after the write; an older backend has none. */
  rev?: number;
  book_id: string;
  page_id: string;
  page: BookPage;
  /** Number of elements the change made stale (the server decides which). */
  dirty_scenes: number;
}

export function patchPage(bookId: string, pageId: string, fields: PageFields, guard: { if_rev?: number } = {}): Promise<PatchPageResponse> {
  return patchJson<PatchPageResponse>(`/book/${enc(bookId)}/pages/${enc(pageId)}`, { fields, ...guard });
}

export interface AddCoverResponse {
  saved: boolean;
  book_id: string;
  page: BookPage;
}

/** POST /book/:id/cover — 409 cover_exists, 400 title_required. */
export function addCover(bookId: string, title: string, author?: string): Promise<AddCoverResponse> {
  return postJson<AddCoverResponse>(`/book/${enc(bookId)}/cover`, author ? { title, author } : { title });
}

export interface DeleteCoverResponse {
  saved: boolean;
  book_id: string;
  page_id: string;
  cleanup: { complete: boolean; failed_steps?: string[] | null };
}

export function deleteCover(bookId: string): Promise<DeleteCoverResponse> {
  return deleteJson<DeleteCoverResponse>(`/book/${enc(bookId)}/cover`);
}

export interface RebuildTitlePageResponse {
  saved: boolean;
  chapter_id: string;
  created: boolean;
  page: BookPage;
  /** Number of elements the change made stale (the server decides which). */
  dirty_scenes: number;
}

/** POST /book/:id/chapters/:chapterId/title-page/rebuild — 409 no_title_page. */
export function rebuildTitlePage(bookId: string, chapterId: string): Promise<RebuildTitlePageResponse> {
  return postJson<RebuildTitlePageResponse>(`/book/${enc(bookId)}/chapters/${enc(chapterId)}/title-page/rebuild`);
}

export interface RebuildFullTextResponse {
  saved: boolean;
  chapter_id: string;
  scene_id: string;
  full_text: { state: 'auto' | 'manual'; rebuilt: boolean; in_sync: boolean };
  dirty_scenes: number;
}

/** POST …/scenes/:sceneId/full-text/rebuild — 409 not_narration / no_unit_text (EDITOR_LAYOUT_V2.md §6.6). */
export function rebuildFullText(bookId: string, chapterId: string, sceneId: string): Promise<RebuildFullTextResponse> {
  return postJson<RebuildFullTextResponse>(`/book/${enc(bookId)}/chapters/${enc(chapterId)}/scenes/${enc(sceneId)}/full-text/rebuild`);
}
