// Shared TS models — 1:1 with frontend/.../repository/{ConnectorModels,AiChatModels,
// ChatSessionModels,BookModels}.kt. Mapped when the consuming screen is implemented
// (per 04-MAPPING-TABLES §4). JSON field names use snake_case as served by backend.

// ─────────────────────────────────────────────────────
// Connectors
// ─────────────────────────────────────────────────────

export interface ConnectorSummary {
  name: string;
  label: string;
  type: string;
  workflow: string;
  status: string; // "compatible" | "incompatible" | "registered" | "unknown"
  version: string;
  description: string;
  enabled: boolean;
}

export interface ConnectorListResponse {
  connectors: ConnectorSummary[];
}

export interface ConnectorGroupedResponse {
  audio: ConnectorSummary[];
  image: ConnectorSummary[];
  video: ConnectorSummary[];
  unknown: ConnectorSummary[];
  audio_active_count: number;
  image_active_count: number;
  video_active_count: number;
}

export interface SubBinding {
  nodeId?: string | null;
  label?: string | null;
  entityType?: string | null;
  required?: boolean;
  arrayPosition?: number | null;
  expectedClass?: string | null;
  nodeClass?: string | null;
}

export interface BindingDef {
  nodeId?: string | null;
  field?: string | null;
  label: string;
  entityType?: string | null;
  required: boolean;
  dataType?: string | null;
  kind?: string | null;
  defaultValue?: unknown;
  min?: unknown;
  max?: unknown;
  type?: string | null; // "multi" for multi-bindings
  bindings?: SubBinding[] | null;
  expectedClass?: string | null;
  nodeClass?: string | null;
}

export interface GuideFieldDef {
  frameIdx?: string | null;
  strength?: string | null;
  imageSource?: string | null;
}

export interface GuideBinding {
  label: string;
  nodeId?: string | null;
  nodeClass?: string | null;
  fields?: GuideFieldDef | null;
}

export interface GuideNodes {
  nodeType: string;
  bindings: GuideBinding[];
}

export interface ConnectorDetail {
  name: string;
  workflow: string;
  workflowHash?: string | null;
  label: string;
  description: string;
  type: string;
  version: string;
  metadata?: Record<string, unknown> | null;
  inputs: Record<string, BindingDef>;
  outputs: Record<string, BindingDef>;
  parameters: Record<string, BindingDef>;
  guideNodes?: GuideNodes | null;
  hasGuideNodes: boolean;
}

export interface CompatibilityStatus {
  name?: string;
  workflow?: string;
  compatible: boolean;
  hashMatch?: boolean;
  nodesChecked?: number;
  nodesTotal?: number;
  warnings: string[];
  errors: string[];
  workflowHash?: string | null;
  lastValidated?: string | null;
}

export interface ConnectorStatusRequest {
  enabled: boolean;
}
export interface ConnectorStatusResponse {
  ok: boolean;
  error?: string | null;
  enabled?: boolean | null;
}

export interface UpdateBindingRequest {
  section: string;
  entityKey: string;
  nodeId?: string | null;
  field?: string | null;
}
export interface UpdateBindingResponse {
  ok: boolean;
  error?: string | null;
}

export interface UpdateParameterRequest {
  paramKey: string;
  value: unknown;
}
export interface UpdateParameterResponse {
  ok: boolean;
  error?: string | null;
  previousValue?: unknown;
  currentValue?: unknown;
  warnings?: string[] | null;
}

export interface ConnectorParameterValues {
  values: Record<string, unknown>;
}

export interface AddConnectorRequest {
  name: string;
  connector: Record<string, unknown>;
}
export interface AddConnectorResponse {
  ok: boolean;
  error?: string | null;
  name?: string | null;
  warnings?: string[] | null;
  message?: string | null;
}

export interface ConnectorReloadResult {
  ok: boolean;
  connectorsLoaded?: number;
  warnings?: string[];
  errors?: string[];
}

// ─────────────────────────────────────────────────────
// Workflows
// ─────────────────────────────────────────────────────

export interface WorkflowDetail {
  name: string;
  nodes: number;
  nodeTypes: Record<string, string>;
  hash?: string | null;
  hasConnector: boolean;
  connectorName?: string | null;
}

export interface WorkflowHashResponse {
  name: string;
  hash?: string | null;
}

// ─────────────────────────────────────────────────────
// AI chat
// ─────────────────────────────────────────────────────

export interface AiMessage {
  role: string;
  content: string;
}

export interface AiChatRequest {
  messages: AiMessage[];
  book_id?: string | null;
  lang?: string | null;
  mode?: string | null;
  topic_id?: string | null;
  scene_id?: string | null;
  character_id?: string | null;
  session_id?: string | null;
}

export interface ToolCallResult {
  tool: string;
  result?: string | null;
  error?: string | null;
  applied?: number | null;
  book_id?: string | null;
}

export interface AiChatResponse {
  reply: string;
  book_edited: boolean;
  book_id?: string | null;
  session_id?: string | null;
  tool_results?: ToolCallResult[] | null;
  patches_applied: number;
  // Consumer-side source provenance (LLM Sharing Phase 3): safe token only —
  // 'private-local' | 'shared' | 'cloud' | 'system'. Never endpoint/owner detail.
  ai_source?: string | null;
}

export interface ChatSessionApi {
  id: string;
  book_id?: string;
  title: string;
  mode: string;
  topic_id: string;
  message_count: number;
  /** First ~40 chars of the first user message (server list preview). */
  preview?: string;
  created_at: number;
  updated_at: number;
}

export interface SessionListResponse {
  sessions: ChatSessionApi[];
}

export interface SessionResponse {
  session: ChatSessionApi;
}

export interface CreateSessionRequest {
  book_id: string;
  title?: string | null;
  topic_id?: string | null;
  mode?: string | null;
}

export interface SessionMessagesResponse {
  messages: SessionMessageApi[];
}

export interface SessionMessageApi {
  id: number;
  book_id: string;
  session_id?: string | null;
  scene_id?: string | null;
  role: string;
  message: string;
  created_at: number;
}

// ─────────────────────────────────────────────────────
// Book — full models for Navigate (stage 5) and Edit (stage 6).
// 1:1 with BookModels.kt / SceneUnit.kt / CharPassport.kt etc.
// ─────────────────────────────────────────────────────

export interface BookManifest {
  book_id?: string | null;
  build_id?: string | null;
  vbook_version?: string | null;
  created_at?: string | null;
}

export interface BookMeta {
  title?: string | null;
  author?: string | null;
  language?: string | null;
  book_id?: string | null;
  defaults?: { narration_voice?: string | null } | null;
  /** VBook 5: the cover page (VBOOK_V5_API.md §2) — null when the book has none. */
  cover?: BookPage | null;
  structure?: BookStructure | null;
  /** VBook 5 step 4c: the PG value (book.json never carries it). */
  layer_config?: LayerConfigResponse | null;
}

// ─────────────────────────────────────────────────────
// VBook 5 — pages, parts, playback order (animastor-docs
// 05-frontend/VBOOK_V5_API.md §1–§4). Thin client: order, labels,
// readiness, durations and media versions come from the server only.
// ─────────────────────────────────────────────────────

export type PageKind = 'cover' | 'part_title' | 'epigraph' | 'chapter_title';

export interface PageAudio {
  voice?: string | null;
  text?: string | null;
}

/** Page text layer (`VBOOK_FORMAT_V5.md` §6.5): how the text is laid over the background. */
export type TextLayerFont =
  | 'pt-serif' | 'pt-sans' | 'old-standard' | 'cormorant-garamond'
  | 'playfair' | 'lora' | 'alegreya' | 'ruslan';
export type TextLayerWeight = 'regular' | 'bold';
export type TextLayerZone = 'top' | 'center' | 'bottom';
export type TextLayerAlign = 'left' | 'center' | 'right';
export type TextLayerEffect = 'auto' | 'none' | 'shadow' | 'plate';

export interface TextLayer {
  font: TextLayerFont;
  weight: TextLayerWeight;
  italic: boolean;
  /** `auto` or a share of the page height in [0.02, 0.2]. */
  size: 'auto' | number;
  zone: TextLayerZone;
  align: TextLayerAlign;
  /** `auto` or `#rrggbb` (the server lower-cases it). */
  color: 'auto' | string;
  effect: TextLayerEffect;
}

export type TextRendering = 'overlay' | 'model';

/** A page: one picture for its whole duration (+ its own audio, optional). */
export interface BookPage {
  page_id: string;
  /** Edit counter (backend ≥ editor 0.13.0): sent back as `if_rev`. */
  rev?: number;
  kind: PageKind;
  /** The text on the picture (verbatim). */
  text?: string | null;
  /** null — a page without narration. */
  audio?: PageAudio | null;
  style?: string | null;
  image?: { prompt?: string | null } | null;
  /** Duration of a page without audio; null → the server default (5 s). */
  hold_seconds?: number | null;
  source_start?: number | null;
  source_end?: number | null;
  /** The full normalized text layer returned by the server. */
  text_layer?: TextLayer | null;
  /** null — by the image profile of the book language; overlay / model — this page's choice. */
  text_rendering?: TextRendering | null;
  /** Ready label from the server («Обложка», «Титул: Глава первая»). */
  display_label?: string | null;
}

export interface BookPart {
  part_id: string;
  label?: string | null;
  number_text?: string | null;
  title?: string | null;
  header_line?: string | null;
  first_segment_index?: number | null;
  title_page?: BookPage | null;
  epigraph_page?: BookPage | null;
}

export interface BookStructure {
  chapters_order?: string[] | null;
  parts?: BookPart[] | null;
}

/** GET /book playback_order[] — the one order of playback, navigation and generation. */
export interface PlaybackOrderItem {
  kind: 'page' | 'scene';
  page_id?: string | null;
  page_kind?: PageKind | null;
  scene_id?: string | null;
  /** The chapter the element belongs to (a part page — the chapter opening the part; the cover — null). */
  chapter_id: string | null;
  /** Generation / media pair: a page is `_pages` / page_id. */
  gen_chapter_id: string;
  gen_scene_id: string;
  label: string;
}

/** Readiness of a layer (решение 20) — the same everywhere. */
export type ReadinessState = 'ready' | 'stale' | 'pending' | 'missing' | 'placeholder' | 'none';

export interface MediaRef {
  /** Versioned URL (`?v=`), absolute path under /api/v1. */
  url: string;
  version: string;
}

/** GET /book/:id/playback-queue element (VBOOK_V5_API.md §4.1). */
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
  audio: MediaRef | null;
  // scene
  scene_id?: string;
  storyboard?: string | null;
  video?: MediaRef | null;
  // page
  page_id?: string;
  page_kind?: PageKind;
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
  total_scenes?: number;
  windows_done?: boolean;
}

export interface BookBible {
  country?: string | null;
  epoch?: string | null;
  render_rules?: { style?: string | null; lighting_default?: string | null } | null;
  locations?: Record<string, BookLocation> | null;
}

export interface SceneEnvironment {
  time?: string | null;
  season?: string | null;
  lighting?: string | null;
  weather?: string | null;
  mood?: string | null;
  atmosphere?: string | null;
  country?: string | null;
  epoch?: string | null;
}

export interface SceneLocation {
  id?: string | null;
  environment?: SceneEnvironment | null;
}

export interface SceneAudio {
  voice?: string | null;
  full_text?: string | null;
}

export interface CharPassport {
  appearance?: string | null;
  clothes?: string | null;
  // video_tokens: legacy string OR array of 1-4 short visual features (agent scheme)
  video_tokens?: string | string[] | null;
}

export interface UnitAudio {
  speaker?: string | null;
  text?: string | null;
}

export interface UnitImage {
  shot?: string | null;
  prompt?: string | null;
  negative?: string | null;
}

export interface UnitVideo {
  action?: string | null;
}

import type { BehaviourGlobals, Hero, HeroIssue } from '../features/heroes/heroModel';

export interface BookData {
  manifest?: BookManifest | null;
  book?: BookMeta | null;
  bible?: BookBible | null;
  chapters?: BookChapter[] | null;
  /** VBook v4: one object per hero (characters/<id>.json) — features/heroes/heroModel. */
  heroes?: Hero[] | null;
  /** Hero files the loader could not use + warnings (VBOOK_FORMAT_V4.md §10.3). */
  hero_issues?: HeroIssue[] | null;
  /** Global behaviour document (behaviour.json): defaults + global rules. */
  behaviour?: BehaviourGlobals | null;
  locations?: Record<string, BookLocation> | null;
  /** VBook 5: the one order of playback / navigation / generation, labels included. */
  playback_order?: PlaybackOrderItem[] | null;
}

export interface BookChapter {
  chapter_id?: string | null;
  /** Look assigned to a hero for the whole chapter (scene.looks wins). */
  looks?: Record<string, string> | null;
  /** chapter / prologue / epilogue / preface / introduction / afterword / appendix / body. */
  type?: string | null;
  /** Stored word of the book («Глава»); show display_label. */
  label?: string | null;
  number_text?: string | null;
  /** The chapter name (editable; PATCH …/scene/:ch/:sc `title`). */
  title?: string | null;
  header_line?: string | null;
  part_id?: string | null;
  segment_index?: number | null;
  /** Ready label from the server; null for `body`. */
  display_label?: string | null;
  title_page?: BookPage | null;
  scenes?: BookScene[] | null;
}

export interface BookScene {
  scene_id?: string | null;
  /** Edit counter (backend ≥ editor 0.13.0): sent back as `if_rev`. */
  rev?: number;
  scene_title?: string | null;
  /** Ready label from the server («Сцена N»). */
  display_label?: string | null;
  type?: string | null;
  style?: string | null;
  location?: SceneLocation | null;
  audio?: SceneAudio | null;
  /** Computed by GET /book: audio.full_text says the same as the units. null — a dialogue scene; absent — an older backend. */
  full_text_in_sync?: boolean | null;
  participants?: string[] | null;
  /** Look assigned to a hero in this scene: look id or "base" (VBOOK_FORMAT_V4.md §4a). */
  looks?: Record<string, string> | null;
  /** One-off field replacement on top of the resolved look, this scene only. */
  look_patch?: Record<string, CharPassport> | null;
  units?: BookUnit[] | null;
}

// SceneUnit.kt equivalent (Navigate tree leaf + Edit fields)
export interface BookUnit {
  id?: string | null;
  type?: string | null;
  text?: string | null;
  participants?: string[] | null;
  /** Hero of this frame → emotion (VBOOK_BEHAVIOUR.md §3); its keys are the frame's heroes. */
  state?: Record<string, string | null> | null;
  audio?: UnitAudio | null;
  image?: UnitImage | null;
  video?: UnitVideo | null;
}

export interface BookCharacter {
  id?: string | null;
  name?: string | null;
  passport?: CharPassport | null;
}

// VOICE_REFERENCES.md: {timbre, manner, timbre_source, reference}; the audio
// reference itself lives in the content folder (build_<id>/voices/).
export interface BookVoiceEntry {
  timbre?: string | null;
  manner?: string | null;
  timbre_source?: 'cleaned' | 'user' | 'analysis' | null;
  reference?: {
    file: string; ref_text: string; source: 'designed' | 'uploaded'; sha256: string;
    verification: 'passed' | 'failed'; locked: boolean; candidate_id?: string;
  } | null;
}

// Per-character behavior — keyed by character_id, same pattern as voices.
// Server stores behavior.json schema v2 ({schema_version, rules, characters});
// the API keeps this flat v2.1-shaped map under `behaviors` and adds the
// read-only `behavior_rules` (see api/behaviors.ts). Character entry — the
// Character Behavior contract (schema-tolerant: unknown keys preserved):
//   baseline    — how the character behaves normally
//   quirks      — recurring habits, one entry each
//   reactions   — trigger → reaction patterns
// Deliberately deferred: frequency/intensity, priority, extraction, runtime use.
export interface BehaviorReaction {
  trigger?: string | null;
  reaction?: string | null;
}

/** Behaviour rule (read-only in phase 0; animastor-docs VBOOK_BEHAVIOUR.md). */
export interface BookBehaviorRule {
  id: string;
  scope?: 'global' | 'character' | string;
  character_id?: string | null;
  when?: { emotion?: string[]; unit_type?: string[] } | null;
  then?: { action?: string } | null;
  strength?: number;
  probability?: number;
  cooldown_iu?: number;
  priority?: number;
  enabled?: boolean;
  [key: string]: unknown;
}

export interface BookBehaviorEntry {
  baseline?: string | null;
  quirks?: string[] | null;
  reactions?: BehaviorReaction[] | null;
  [key: string]: unknown;
}

export interface BookLocationEnvironment {
  time?: string | null;
  season?: string | null;
  lighting?: string | null;
  weather?: string | null;
  mood?: string | null;
  atmosphere?: string | null;
}

export interface BookLocation {
  /** Edit counter (backend ≥ editor 0.13.0): sent back as `if_rev`. */
  rev?: number;
  name?: string | null;
  description?: string | null;
  environment?: BookLocationEnvironment | null;
}

// ─────────────────────────────────────────────────────
// Book import / export (File screen, stage 3)
// ─────────────────────────────────────────────────────

export interface ImportResponse {
  format: 'vbook' | 'txt';
  book_id: string;
  build_id?: string | null;
  title?: string | null;
  state?: string | null;
  chapter_count?: number;
  scene_count?: number;
  was_existing?: boolean;
  dedup?: boolean;
}

type ReadinessCounts = Record<ReadinessState, number>;

/** GET /book/:id/assets-state — VBook 5 (counters from the one readiness). */
export interface AssetsStateResponse {
  book_id?: string | null;
  scope?: string | null;
  total?: number;
  audio_ready?: number;
  image_ready?: number;
  video_ready?: number;
  audio_placeholder?: number;
  has_audio?: boolean;
  has_image?: boolean;
  has_video?: boolean;
  all_audio_ready?: boolean;
  all_image_ready?: boolean;
  all_video_ready?: boolean;
  has_assets?: boolean;
  scope_total?: number;
  scope_audio_ready?: number;
  scope_image_ready?: number;
  scope_video_ready?: number;
  scope_all_audio_ready?: boolean;
  scope_all_image_ready?: boolean;
  scope_all_video_ready?: boolean;
  scope_iu_total?: number;
  scope_iu_ready?: number;
  states?: { audio: ReadinessCounts; image: ReadinessCounts; video: ReadinessCounts };
  scenes?: { total: number; audio_ready: number; image_ready: number; video_ready: number };
  pages?: { total: number; audio_total: number; audio_ready: number; image_ready: number };
}

/** The playback order of the book as the server gives it (VBook 5) — never
 *  rebuilt from chapters[].scenes. */
export function playbackOrder(book: BookData | null | undefined): PlaybackOrderItem[] {
  return book?.playback_order ?? [];
}

/** True when the book has something to play or navigate (scenes or pages). */
export function hasPlaybackElements(book: BookData | null | undefined): boolean {
  return playbackOrder(book).length > 0;
}

/** The position anchor of the first element (the cover page if any) — the
 *  generation pair; null for a book without elements. */
export function firstElementPosition(book: BookData | null | undefined): { chapterId: string; sceneId: string } | null {
  const first = playbackOrder(book)[0];
  return first ? { chapterId: first.gen_chapter_id, sceneId: first.gen_scene_id } : null;
}

/**
 * Server labels of a position (VBook 5, thin client): a page → its
 * display_label («Обложка», «Титул: Глава первая»); a scene → the chapter's
 * display_label (null for a `body` chapter) and the scene's display_label
 * («Сцена N»). Nothing is computed or translated on the client.
 */
export interface PositionLabels {
  isPage: boolean;
  chapter: string | null;
  scene: string | null;
  sceneTitle: string | null;
  units: number;
}
export function positionLabels(book: BookData | null | undefined, chapterId: string | null, sceneId: string | null): PositionLabels | null {
  if (!book || !chapterId) return null;
  if (chapterId === PAGES_CHAPTER) {
    if (!sceneId) return null;
    const page = findPage(book, sceneId);
    const label = page?.display_label ?? playbackOrder(book).find((o) => o.gen_scene_id === sceneId)?.label ?? null;
    return { isPage: true, chapter: null, scene: label, sceneTitle: null, units: 0 };
  }
  const ch = book.chapters?.find((c) => c.chapter_id === chapterId);
  if (!ch) return null;
  const sc = ch.scenes?.find((s) => s.scene_id === sceneId);
  return {
    isPage: false,
    chapter: ch.display_label?.trim() || null,
    scene: sc?.display_label?.trim() || null,
    sceneTitle: sc?.scene_title?.trim() || null,
    units: sc?.units?.length ?? 0,
  };
}

/** «Глава первая — Утро / Сцена 2 — Заголовок / Юнит 3»; empty parts are skipped. */
export function formatPositionLabel(l: PositionLabels, unitLabel: string | null): string {
  const head = [l.chapter, l.scene ? (l.sceneTitle ? `${l.scene} — ${l.sceneTitle}` : l.scene) : null].filter(Boolean).join(' / ');
  return [head, unitLabel].filter(Boolean).join(' / ');
}

/** The page of a book by id: cover, part pages, chapter title pages. */
export function findPage(book: BookData | null | undefined, pageId: string): BookPage | null {
  if (!book) return null;
  const cover = book.book?.cover;
  if (cover && cover.page_id === pageId) return cover;
  for (const part of book.book?.structure?.parts ?? []) {
    if (part.title_page?.page_id === pageId) return part.title_page;
    if (part.epigraph_page?.page_id === pageId) return part.epigraph_page;
  }
  for (const ch of book.chapters ?? []) {
    if (ch.title_page?.page_id === pageId) return ch.title_page;
  }
  return null;
}

/** The generation / media chapter of pages (VBOOK_V5_API.md §1). */
export const PAGES_CHAPTER = '_pages';

// unitIndex() equivalent — Android returns unitOffset+1 when the scene exists.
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

// ─────────────────────────────────────────────────────
// Generate screen (stage 4) — worker counts / progress panel /
// agent status / layer config
// ─────────────────────────────────────────────────────

// GET /worker/counts — WorkerCounts.kt
export interface WorkerCounts {
  audio: number;
  image: number;
  video: number;
  vbook: number;
  active_audio: number;
  active_image: number;
  active_video: number;
  active_vbook: number;
  active_scenes: number;
  // The caller's OWN private workers (visibility isolation — Experimental
  // Beta). Never mixed into the global audio/image/video numbers: those carry
  // the system/shared pool only. Absent/0 for guests and anonymous callers.
  private_audio?: number;
  private_image?: number;
  private_video?: number;
  private_active_audio?: number;
  private_active_image?: number;
  private_active_video?: number;
  // PHYSICAL union the caller can use: system pool ∪ own private workers,
  // each physical worker counted ONCE (dedup by worker_id). The UI counters
  // use these — NOT audio+private_audio, which double-counts an own worker
  // with an active public share policy (D3 puts it in both capacity buckets;
  // sharing grants access to an existing worker, it does not create one).
  available_audio?: number;
  available_image?: number;
  available_video?: number;
  available_active_audio?: number;
  available_active_image?: number;
  available_active_video?: number;
}

// Generator rows — ProgressPanelResponse/ProgressTask: the row model the Generator
// renders; filled from the generate API v2 aggregate (features/generation/
// generateApi.ts aggregateToPanel). The former GET /progress-panel was removed
// 2026-11-28 (ORCHESTRATION_V2 §11.3).
export interface ProgressPanelResponse {
  book_id?: string | null;
  tasks: ProgressTask[];
  overall_percent: number;
  any_incomplete: boolean;
}

export interface ProgressTask {
  task_id?: string | null;
  type: string;
  scope: string;
  chapter_id?: string | null;
  scene_id?: string | null;
  scene_label?: string | null;
  chapter_label?: string | null;
  end_scene_label?: string | null;
  end_chapter_label?: string | null;
  target_count: number;
  started_at?: number | null;
  ready: number;
  total: number;
  percent: number;
  done: boolean;
  visible: boolean;
  indeterminate: boolean;
  cancelled: boolean;
  // The status fields the Generator rows read (@animastor/web-generator
  // models.ts ProgressTask); generate API v2 rows (features/generation/
  // generateApi.ts aggregateToPanel) fill them from the §9 aggregate.
  status?: string | null;
  blocked?: boolean;
  blocked_reason?: string | null;
  interrupted?: boolean;
  failed?: boolean;
  failed_scene?: { chapter_id?: string | null; scene_id?: string | null } | null;
  error_class?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  retrying?: boolean;
  retry_no?: number | null;
  retry_max?: number | null;
  retry_at?: number | null;
  /** VBook 5: scenes / pages of the layer apart (by_layer[layer].items). */
  items?: { scenes: { done: number; total: number }; pages: { done: number; total: number } } | null;
}

// GET /book/{id}/agent-status — AgentStatusResponse
export interface AgentStatusResponse {
  active: boolean;
  session_id?: string | null;
  session_status?: string | null;
  progress_msg?: string | null;
  source_type?: string | null;
  window_index?: number | null;
  created_scenes?: number | null;
  total_scenes?: number | null;
  remaining_cached?: number | null;
  window_size?: number | null;
  window_start_scene?: number | null;
  window_total_scenes?: number | null;
  window_scene_index?: number | null;
  step_type?: string | null;
}

// GET/PUT /book/{id}/layer-config — LayerConfigResponse / LayerConfigUpdate
// Parallel / Subagent AI Analysis (Milestone #2): analysis_mode selects
// the orchestrator path (sequential = legacy, parallel = concurrent
// characters+locations); analysis_parallelism caps in-flight LLM calls
// (1..8). Both fields are OPTIONAL on the response — backend may omit
// them, in which case the UI falls back to defaults.
export interface LayerConfigResponse {
  book_id?: string | null;
  audio_enabled: boolean;
  image_enabled: boolean;
  video_enabled: boolean;
  vbook_enabled: boolean;
  chunk_size: number;
  audio_timeout_minutes?: number | null;
  image_timeout_minutes?: number | null;
  video_timeout_minutes?: number | null;
  analysis_mode?: 'sequential' | 'parallel';
  analysis_parallelism?: number | null;
  /** IMAGE_REFERENCES.md §2; absent on a server before stage 2. */
  image_profile?: 'passport' | 'reference';
  /** Actual path reason: null | 'no_reference_worker' (IMAGE_REFERENCES.md §8.1). */
  image_path_reason?: string | null;
  image_reference_mode?: 'quality' | 'draft';
}

export interface LayerConfigUpdate {
  audio_enabled?: boolean | null;
  image_enabled?: boolean | null;
  video_enabled?: boolean | null;
  vbook_enabled?: boolean | null;
  chunk_size?: number | null;
  audio_timeout_minutes?: number | null;
  image_timeout_minutes?: number | null;
  video_timeout_minutes?: number | null;
  analysis_mode?: 'sequential' | 'parallel' | null;
  analysis_parallelism?: number | null;
  image_profile?: 'passport' | 'reference';
  image_path_reason?: string | null;
  image_reference_mode?: 'quality' | 'draft';
}

// GET /book/{id}/status — BookStatus (lazy book; served camelCase by backend)
export interface BookStatus {
  bookId?: string | null;
  state?: string | null;
  source?: string | null;
  title?: string | null;
  author?: string | null;
  language?: string | null;
  hasSource?: boolean;
  hasCharacters?: boolean;
  hasBible?: boolean;
  totalChapters?: number;
  parsedChapters?: number;
  totalScenes?: number;
  parsedScenes?: number;
  characterCount?: number;
  locationCount?: number;
  sourceSize?: number;
  updatedAt?: string | null;
  ready?: boolean;
}

// GET /api/v1/books — RecentBook / RecentBooksResponse (session restore across clients)
export interface RecentBook {
  book_id: string;
  build_id?: string | null;
  title?: string | null;
  state?: string | null;
  source_type?: string | null;
  file_hash?: string | null;
  /** Source shape: ISO string (manifest) or epoch seconds (PG) — use updated_at_ms. */
  updated_at?: number | string;
  parsed_chapters?: number;
  total_scenes?: number;
  // «Мои книги» (2026-11-22)
  /** Book format: 4 (or "4.x") — current; "3.1"/null with unsupported — legacy. */
  vbook_version?: number | string | null;
  /** true — a book of an unsupported format (VBook 3.1): only deletion is allowed. */
  unsupported?: boolean;
  /** updated_at normalized to epoch ms. */
  updated_at_ms?: number | null;
  /** When the owner last opened the book (POST /book/:id/opened), epoch ms. */
  last_opened_at?: number | null;
  /** Anything DELETE /book/:id/cache would remove; null — unknown. */
  has_generated_content?: boolean | null;
}

export interface RecentBooksResponse {
  books: RecentBook[];
}

// POST /book/{id}/cancel-worker — CancelWorkerRequest
export interface CancelWorkerRequest {
  type?: string | null;
  task_id?: string | null;
}

// SSE /book/{id}/progress-stream — ProgressEvent (ProgressStream.kt)
// Parallel / Subagent AI Analysis (Milestone #2) — adds the 'analysis'
// event shape emitted by backend parallel-analysis-orchestrator.js. The
// 'analysis' type is ADDITIVE: existing 'vbook' / 'generation_complete' /
// 'import_complete' types are unchanged. snake_case fields are preserved
// as the server emits them; the handler reads the few it needs.
export interface ProgressEvent {
  type?: string;
  layer?: string;
  chapterId?: string | null;
  sceneId?: string | null;
  ready?: number | null;
  // VBook fields (type == "vbook")
  stage?: string | null;
  scene_index?: number | null;
  total_scenes?: number | null;
  window_size?: number | null;
  window_scene_index?: number | null;
  window_total_scenes?: number | null;
  window_start_scene?: number | null;
  message?: string | null;
  // Parallel analysis fields (type == "analysis"). Mirrors the orchestrator's
  // fireAnalysis() payload — see backend/src/services/agent/parallel-analysis-orchestrator.js.
  task?: string | null;             // 'characters' | 'locations' | 'voices'
  status?: string | null;           // 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
  completed_tasks?: number | null;  // tasks done so far (incl. failed)
  failed_tasks?: number | null;
  total_tasks?: number | null;
  duration_ms?: number | null;
  error?: string | null;
  // analysis_parallel heartbeat (type == "vbook", stage == "analysis_parallel")
  // { analysis_completed, analysis_failed, analysis_total, analysis_mode }
  analysis_completed?: number | null;
  analysis_failed?: number | null;
  analysis_total?: number | null;
  analysis_mode?: string | null;
}

// ─────────────────────────────────────────────────────
// Edit screen (stage 6) — scene timeline + waveform
// 1:1 with TimelineModels.kt
// ─────────────────────────────────────────────────────

// GET /scene/{b}/{ch}/{sc}/waveform — WaveformData/WaveformPeak
export interface WaveformPeak {
  pos: number;
  neg: number;
}

export interface WaveformData {
  peaks: WaveformPeak[];
  duration_sec: number;
  peak_count: number;
}

// GET /scene/{b}/{ch}/{sc}/timings — SceneTiming/IuTimingBoundary
export interface IuTimingBoundary {
  unit_id: string;
  scene_order: number;
  start_ms: number | null;
  end_ms: number | null;
  estimated_duration_sec?: number;
  text_proportion?: number;
}

export interface SceneTiming {
  units: IuTimingBoundary[];
  total_duration_ms: number;
}

// PUT /scene/{b}/{ch}/{sc}/timings — TimingsUpdateRequest/Response
export interface TimingBoundary {
  unit_id: string;
  start_ms: number;
  end_ms: number;
}

export interface TimingsUpdateRequest {
  build_id: string;
  units: TimingBoundary[];
}

export interface TimingsUpdateResponse {
  units: TimingBoundary[];
  recalculated: boolean;
}

// ─────────────────────────────────────────────────────
// Play screen (stage 7) — scene status + storyboard
// 1:1 with LayerConfig.kt (SceneStatusResponse) and StoryboardResponse.kt
// ─────────────────────────────────────────────────────

// GET /scene/{b}/{ch}/{sc}/status — SceneStatusResponse
export interface SceneStatusResponse {
  book_id?: string | null;
  chapter_id?: string | null;
  scene_id?: string | null;
  build_id?: string | null;
  scene_type?: string | null;
  audio_ready: boolean;
  video_ready: boolean;
  image_ready: boolean;
  /** VBook 5: readiness states and content versions per layer. */
  state?: { audio: ReadinessState; image: ReadinessState; video: ReadinessState };
  version?: { audio: string | null; image: string | null; video: string | null };
}

// GET /scene/{b}/{ch}/{sc}/storyboard — StoryboardResponse/IuItem
export interface StoryboardResponse {
  book_id?: string | null;
  chapter_id?: string | null;
  scene_id?: string | null;
  build_id: string;
  /** VBook 5: exact length of the ready audio, or null. */
  duration_sec?: number | null;
  duration_source?: string | null;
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
  /** VBook 5: the unit picture — versioned URL + readiness. */
  image?: { url: string; state: ReadinessState } | null;
}

/**
 * GET /api/v1/config — backend-served editor limits. Served from the backend so
 * the editor enforces the SAME value the server validates on save; if it later
 * becomes a user setting, the endpoint reads it from a settings store and this
 * model stays unchanged.
 */
export interface AppConfig {
  limits?: {
    /** Max chars for a frame prompt (image.prompt / video.action). */
    image_prompt_max_chars?: number;
  };
}
