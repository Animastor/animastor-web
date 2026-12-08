// ═══════════════════════════════════════════════════════════════
//  Vendored wire types — layer config API contracts
// ═══════════════════════════════════════════════════════════════
//  Structural mirrors of api/models.ts types. The host passes
//  real wire payloads through the transport port; TypeScript
//  enforces structural compatibility without this package
//  importing the host's api/models module.

/** GET /book/{id}/layer-config response (api/models.ts:592). */
export interface LayerConfig {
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
}

/** Counts of one layer by readiness state (решение 20). */
export interface ReadinessCounts {
  ready: number; stale: number; pending: number; missing: number; placeholder: number; none: number;
}

/** GET /book/{id}/assets-state response — VBook 5 (VBOOK_V5_API.md §4.5):
 *  counted by readiness over playback_order, pages included. `audio_ready` is
 *  the number of `ready` (a placeholder is not ready); no total_chunks / *_real. */
export interface AssetsState {
  has_assets?: boolean;
  total?: number;
  audio_ready?: number;
  image_ready?: number;
  video_ready?: number;
  audio_placeholder?: number;
  states?: { audio: ReadinessCounts; image: ReadinessCounts; video: ReadinessCounts };
  scenes?: { total: number; audio_ready: number; image_ready: number; video_ready: number };
  pages?: { total: number; audio_total: number; audio_ready: number; image_ready: number };
}
