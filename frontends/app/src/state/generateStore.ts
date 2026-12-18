// GenerateViewModel equivalent (stages 0/3/4). Holds bookId/buildId, generation
// status (RUNNING/ERROR/SUCCESS/IDLE), VBookStage, layer-config toggles, worker
// progress panel state (computeProgressRows), the generation timer, the SSE
// progress stream, and emits `playbackPrepared` which the playback coordinator
// (playbackStore.wirePlaybackCoordination) forwards to PlaybackViewModel.
// Stage 4 adds the Generate screen slice: layer config, worker counts, VBook
// progress, task-aware progress panel, and generation start/cancel actions.
// The File-screen slice (import/open/create/close flows + import/export
// bookkeeping) moved to state/fileStore.ts (audit blocker B1 split) — this
// store keeps ONLY the shared session identity (bookId/buildId + loadBook) and
// the shared status signal (phase) written by both slices. `errorMessage` is
// fileStore-owned since Step 20 (audit §31) — generation has NO ownership of
// the file-flow error state.
//
// IDENTITY PACKAGE EXTRACTION (web-generator-extraction-audit.md §21, Step
// 12): the identity contour — bookId/buildId signals, loadBook, the persisted
// session (localStorage write path + key constants), and the per-user
// stash/restore pair — is now PHYSICALLY OWNED by the
// @animastor/web-book-session package. This module RE-EXPORTS it 1:1 so every
// existing consumer (pages, adapters, main.tsx, authStore, fileStore seams,
// guards, tests) is untouched. buildId has two legal writers: loadBook
// (identity/file flows) and startGeneration via the controlled
// setGenerationBuildId adapter — no fork, one signal.
import { signal } from '@preact/signals';
import { getJson, postJson, postJsonLong, putJson, sse, POLL_REQUEST_TIMEOUT_MS } from '../api/client';
import { noteUserAction } from './loginPromptGate';
import { notePollFailure, pollsNeedLogin } from './pollLoginPause';
import type { SseEvent } from '../api/client';
import { requestPanelRefresh, sseEventRequestsPanelRefresh } from './panelRefresh';
import type {
  ProgressPanelResponse, WorkerCounts,
} from '../api/models';
import {
  loadLayerConfig as loadLayerConfigDomain,
  getAssetsState,
} from '@animastor/web-generator-config';
import type { AssetsState } from '@animastor/web-generator-config';
import { createLayerConfigSync } from '../features/generation/layerSync';
import { PAGES_CHAPTER, firstElementPosition, hasPlaybackElements } from '../api/models';
import { navigateTo, position } from './positionStore';
import { getBookStructure, peekBookStructure, refreshBookStructure } from './bookStructure';
import { t, vbookStageLabel } from '../app/i18n';
import { classifyStartError } from '../features/generation/commandErrors';
import { refusalText } from '../features/generation/startRefusal';
// Generate API v2 (ADR ORCHESTRATION_V2 §11.1–11.2): /generate, /generate/stop,
// /generate/progress, /generate/stream — wire types + pure helpers.
import {
  aggregateToPanel, parseGenStreamEvent, stopBody, toGenerateScope,
} from '../features/generation/generateApi';
import type { GenerateMode, GenerateResponse, GenLayer, GenProgress } from '../features/generation/generateApi';
// ── Identity contour (owned by @animastor/web-book-session — re-exported 1:1) ──
// Single source of truth for book identity; this module is only a
// consumption/re-export surface so existing consumer imports keep resolving.
export {
  bookId, buildId, loadBook,
  stashBookSessionForUser, restoreStashedBookSessionForUser,
  setGenerationBuildId, readPersistedBookSession,
} from '@animastor/web-book-session';
export type { PersistedBookSession } from '@animastor/web-book-session';
import {
  bookId, buildId,
} from '@animastor/web-book-session';
import {
  applyAgentStatus, applyAnalysisEvent, analysisOverallPercent as analysisOverallPercentDomain,
  computeProgressRows as computeProgressRowsDomain, createAnalyzingVBookProgress, createGenerationTimer, createIdleVBookProgress,
  isFailedVBookProgressDismissed,
  createInitialAnalysisProgress, createProgressTrackingState, elapsedSeconds, formatTimerText,
  failedSceneCaption, failureText, formatFailureText,
  hasAnyProgress as hasAnyProgressDomain, resetProgressTracking, retryCommandFor, retryLine,
  startGenerationTimer, stopGenerationTimer,
} from '@animastor/web-generator';
import {
  checkAgentStatus as checkVBookAgentStatusDomain,
  createVBookPollState,
  startVBookGeneration as startVBookGenerationDomain,
} from '@animastor/web-generator-vbook';
import type { AgentStatusWire, VBookAgentPorts } from '@animastor/web-generator-vbook';
import type {
  AgentStatusLike, AnalysisProgress, AnalysisStatus, AnalysisTaskRow,
  FailedSceneRef, GenerationTimerState, ProgressEventSink, ProgressPanelState, ProgressTrackingState,
  TaskLabels, TaskRow, VBookProgress, VBookStage,
} from '@animastor/web-generator';

export type GenerationStatus = 'IDLE' | 'RUNNING' | 'ERROR' | 'SUCCESS';
export type { VBookStage };

/** VBook 5: the event names the book only — the player reads the queue
 *  (order, readiness, versioned media, background) from GET /playback-queue. */
export interface PlaybackPrepared {
  bookId: string;
  buildId: string;
  softRefresh?: boolean;
}

export const generationStatus = signal<GenerationStatus>('IDLE');
/** Set to true after createBlankBook() succeeds, cleared when the user
 *  navigates to AI or dismisses the bubble. Used by the toolbar AI helper
 *  bubble to show contextual onboarding once. */
export const blankBookJustCreated = signal(false);

// Replays the `playbackPrepared` SharedFlow from MainActivity coordinator.
const playbackPreparedListeners = new Set<(prep: PlaybackPrepared) => void>();

export function onPlaybackPrepared(fn: (prep: PlaybackPrepared) => void): () => void {
  playbackPreparedListeners.add(fn);
  return () => {
    playbackPreparedListeners.delete(fn);
  };
}
export function emitPlaybackPrepared(prep: PlaybackPrepared): void {
  playbackPreparedListeners.forEach((f) => f(prep));
}

// ── Nav-icon generation status (MainActivity.updateNavIconStatus port) ──
// SUCCESS is self-clearing: pulse green ~12s (8 × 1.5s), hold solid green ~10s,
// then auto-reset to IDLE — matching Android's finite pulse animator + the
// autoResetJob delay(1500*8 + 10_000) in updateNavIconStatus.
const SUCCESS_PULSE_MS = 12_000;
const SUCCESS_HOLD_MS = 10_000;
const SUCCESS_TOTAL_MS = SUCCESS_PULSE_MS + SUCCESS_HOLD_MS;

// Explicit host-owned pulse state (Step 17 prep — audit §28): the former bare
// module-scope `let` trio (`navStatusTimer` / `navWatchdog` / `successSince`)
// folded into ONE explicit object with a single owner — the last hidden
// lifetime bindings in the cancel/teardown contour (§27.1). Semantics are
// byte-identical: wall-clock anchor, one-shot 22s auto-reset, a 1s
// self-healing watchdog that stops as soon as the status leaves SUCCESS
// (never ticking forever), and clearTimeout-on-rearm so an old timeout can
// never reset a NEW SUCCESS.
interface NavPulseState {
  statusTimer: ReturnType<typeof setTimeout> | null;
  watchdog: ReturnType<typeof setInterval> | null;
  /** Wall-clock time of the last SUCCESS set. The auto-reset deadline is anchored
   *  to this timestamp (not to "now" at each arming), so tab-switch navigation or
   *  a re-armed one-shot timer can never push the SUCCESS → IDLE transition
   *  indefinitely into the future. */
  successSince: number;
}
function createNavPulseState(): NavPulseState {
  return { statusTimer: null, watchdog: null, successSince: 0 };
}
const navPulse = createNavPulseState();

function clearNavStatusTimer(): void {
  if (navPulse.statusTimer != null) {
    clearTimeout(navPulse.statusTimer);
    navPulse.statusTimer = null;
  }
}

function armNavResetTimer(): void {
  clearNavStatusTimer();
  navPulse.statusTimer = setTimeout(() => {
    navPulse.statusTimer = null;
    if (generationStatus.value === 'SUCCESS') resetGenerationStatus();
  }, SUCCESS_TOTAL_MS);
}

/** Self-healing SUCCESS watchdog: even if the one-shot timer above is cleared
 *  or throttled, the icon returns to IDLE within ~1s after the 22s pulse+hold
 *  window elapsed (foreground; in a background tab browsers clamp intervals, so
 *  it self-heals as soon as timers resume — exactly when the user can see the
 *  icon again). The green indicator can never be left stuck. */
function ensureNavWatchdog(): void {
  if (navPulse.watchdog != null) return;
  navPulse.watchdog = setInterval(() => {
    if (generationStatus.value !== 'SUCCESS') return;
    if (Date.now() - navPulse.successSince >= SUCCESS_TOTAL_MS) resetGenerationStatus();
  }, 1000);
}

function setGenerationStatus(status: GenerationStatus): void {
  clearNavStatusTimer();
  generationStatus.value = status;
  if (status === 'SUCCESS') {
    navPulse.successSince = Date.now();
    armNavResetTimer();
    ensureNavWatchdog();
  } else {
    navPulse.successSince = 0;
    // Watchdog is only needed while SUCCESS is on screen; stop it when the
    // status leaves SUCCESS so it is not left ticking forever in the module.
    if (navPulse.watchdog != null) {
      clearInterval(navPulse.watchdog);
      navPulse.watchdog = null;
    }
  }
}

export function resetGenerationStatus(): void { setGenerationStatus('IDLE'); }

// ── Persisted book session ──
// MOVED to @animastor/web-book-session (Step 12 physical extraction): the
// localStorage write path, the key constants, the stash pair, and the
// controlled setGenerationBuildId adapter all live there now. This store
// consumes identity through the package re-exports above — no inline copy
// remains in the host.

// (The Edit «book changed» indicator — dirtySummary — is removed, owner
// decision 28.11: its only source was the /regenerate answer, removed with the
// legacy endpoints. Android parity: GenerateViewModel / EditFragment.)

// ═══════════════════════════════════════════════════════════════
//  FILE SLICE SEAMS (audit blocker B1 split)
//  The File contour moved to state/fileStore.ts; the File flows still reset
//  generation internals that live in THIS module. Those internals are exposed
//  here as a narrow, documented surface — wired into fileStore by the
//  composition root (app/fileAdapters.ts). Nothing here changes generation
//  behavior. The old closeBook's player release (the File leg of the
//  generateStore ⇄ playbackStore cycle) is now an injected call through
//  fileStore's `player` seam — this module no longer imports playbackStore.
// ═══════════════════════════════════════════════════════════════

// VBook poll-session state (host-owned, explicit object). Declared before the
// seams because they bump the token; the full agent-ports composition that
// consumes it lives below (see "VBook agent lifecycle").
const vbookPollState = createVBookPollState();

/** Full generation-session teardown used by fileStore.closeBook: stops the
 *  SSE progress stream + wall-clock timer, invalidates the VBook agent poll,
 *  clears in-flight worker tracking and the nav-icon generation status.
 *  (Previously inlined in the File-slice closeBook.) */
export function stopGenerationSession(): void {
  vbookPollState.token++;
  // Closing the book releases the click guard: the next book (or this one
  // reopened) may start; a still-running server window answers 409
  // bootstrap_in_progress and the client follows it.
  vbookPollState.bootstrapInFlight = false;
  stopProgressStream();
  stopTimer();
  setGenerationStatus('IDLE');
  resetProgressState();
}

/** Mirror isRegenerating (File open flows reset it before a new transition). */
export function setRegenerating(v: boolean): void { isRegenerating.value = v; }

/** Invalidate an in-flight VBook agent poll (poll-token bump on the explicit
 *  VBookPollState — the poller aborts on token mismatch; used by every File
 *  open flow). */
export function bumpVBookPollToken(): void { vbookPollState.token++; }

/** Mark the SSE import_complete handshake as not-yet-received so a stale
 *  latch from the previous import can't instantly finish the next poll. */
export function markImportIncomplete(): void { progressTracking.importCompleteReceived = false; }
/** Read-only: a new generation was started and the panel still waits for its first progress. */
export function isNewGenerationPending(): boolean { return progressTracking.newGenerationPending; }

// ═══════════════════════════════════════════════════════════════
//  SHARED BOOK-SESSION STATUS (audit B6 — single source of truth)
//  `phase` is written by BOTH slices: the File flows (now in state/fileStore.ts
//  — LOADING_BOOK / IMPORTING_TXT / SCENE_READY / IDLE) and the generation
//  slice below (GENERATING on restore, SCENE_READY on build finish, IDLE on
//  cancel). AppShell reads `phase` as the desktop bounce mirror, GeneratePage
//  mirrors it too. The signal stays HERE; fileStore writes it through the
//  injected session seam — never a fork.
//
//  `errorMessage` is NOT here: it is fileStore-owned since Step 20 (audit
//  §31) — its writers were all file flows, and the single generation write
//  (the old cancel settle clear) was a provable null-over-null in every
//  reachable state (§30.4) and was removed with the declaration.
// ═══════════════════════════════════════════════════════════════

export type PlayerPhase =
  | 'IDLE' | 'LOADING_BOOK' | 'GENERATING' | 'DOWNLOADING'
  | 'SCENE_READY' | 'PLAYING' | 'PAUSED' | 'IMPORTING_TXT';

export const phase = signal<PlayerPhase>('IDLE');

// ═══════════════════════════════════════════════════════════════
//  GENERATE SCREEN STATE (stage 4) — 1:1 with GenerateViewModel
//  uiState (GenUiState), isRegenerating, timer, layer config
// ═══════════════════════════════════════════════════════════════

export type { VBookProgress, TaskRow, TaskLabels, ProgressPanelState, AgentStatusLike, FailedSceneRef };

// GPU retry policy (2026-11-02) — pure task-status helpers re-exported for the
// view layer (pages consume the generation domain through this store).
export { failedSceneCaption, failureText, formatFailureText, retryLine };

export const vbookProgress = signal<VBookProgress>(createIdleVBookProgress());
export const isRegenerating = signal(false);

// ── Parallel AI Analysis per-task progress (Milestone #2) ──
// One row per AI analysis task (characters / locations / voices).
// The orchestrator emits { type:'analysis', task, status, ... } events
// over the existing SSE channel; this signal mirrors the orchestrator's
// view of the world so the UI can render one row per task with its
// own timer + status. resetAnalysisProgress() wipes the signal — called
// on cancel / new generation / book close.
//
// Wire contract is intentionally minimal: each row records its status
// and startedAt / finishedAt timestamps (epoch ms). duration_ms from
// the orchestrator is the final authoritative value when a task ends
// (the orchestrator computes it on the backend clock).
//
// The state machine itself is pure domain logic in
// state/generationProgress/analysis.ts; this section keeps only the
// host signal + the reset wrapper (the domain exposes the factory).
export type { AnalysisStatus, AnalysisTaskRow, AnalysisProgress };

/** Pure per-task analysis transition (domain fn — previously inline here).
 *  Re-exported to keep the store's public surface stable; the implementation
 *  and its unit tests live in state/generationProgress/analysis.ts. */
export { applyAnalysisEvent };

export const vbookAnalysisProgress = signal<AnalysisProgress>(createInitialAnalysisProgress());

/** Reset to a fresh empty state. Idempotent. */
export function resetAnalysisProgress(): void {
  vbookAnalysisProgress.value = createInitialAnalysisProgress();
}

/** Aggregate health flag for the overall row (domain fn re-exported
 *  for the existing host consumers; tests live in generationProgress/). */
export function analysisOverallPercent(p: AnalysisProgress): number {
  return analysisOverallPercentDomain(p);
}

// ── Layer config (GenerateFragment toggle chips) ──
export const vbookEnabled = signal(true);
export const audioEnabled = signal(true);
export const imageEnabled = signal(true);
export const videoEnabled = signal(true);
export const layerConfigLoaded = signal(false);
export const hasAssets = signal(false);
/** True while a layer-config PUT is unconfirmed — the toggle chips and the
 *  layer Generate buttons are disabled for exactly this window. */
export const layerConfigSaving = signal(false);
export const layerConfigSaveError = signal<string | null>(null);

// ── Parallel / Subagent AI Analysis (Milestone #2) ──
// analysisMode governs the orchestrator path the backend uses for the
// first AI phase (characters + locations). Defaults to 'sequential' so
// every existing book / user keeps legacy behaviour until the Settings
// page opts them in. analysisParallelism caps the number of concurrent
// LLM requests the orchestrator will dispatch (1..8). Both are sourced
// from /book/:id/layer-config on every loadLayerConfig call and from
// /agent-status on every progress poll so the Generate page always
// reflects the live backend decision.
export const analysisMode = signal<'sequential' | 'parallel'>('sequential');
export const analysisParallelism = signal<number>(3);
export const analysisConfigLoaded = signal(false);

// One PUT per user action: the writer coalesces the setters of a single
// action, serializes requests (never two in flight) and always sends the
// latest flags — a stale snapshot can no longer land after a newer one
// (E2E 02.11: image=true for 0.36 s after the user switched it off).
const layerSync = createLayerConfigSync(
  {
    audio_enabled: audioEnabled.value,
    image_enabled: imageEnabled.value,
    video_enabled: videoEnabled.value,
    vbook_enabled: vbookEnabled.value,
  },
  {
    persist: async (config) => {
      const id = bookId.value;
      if (!id) return;
      try {
        await putJson(`/book/${encodeURIComponent(id)}/layer-config`, config);
      } catch (e) {
        // VBook 5 step 4c: PG is the only store — a book without a `books` row
        // cannot keep its layer settings (409 book_not_registered).
        if ((e as { code?: string })?.code === 'book_not_registered') throw new Error(t('layer_config_not_registered'));
        throw e;
      }
    },
    onChange: (s) => {
      layerConfigSaving.value = s.pending;
      layerConfigSaveError.value = s.lastError;
    },
  },
);

export function setVBookEnabled(v: boolean): void { vbookEnabled.value = v; layerSync.request({ vbook_enabled: v }); }
export function setAudioEnabled(v: boolean): void { audioEnabled.value = v; layerSync.request({ audio_enabled: v }); }
export function setImageEnabled(v: boolean): void { imageEnabled.value = v; layerSync.request({ image_enabled: v }); }
export function setVideoEnabled(v: boolean): void { videoEnabled.value = v; layerSync.request({ video_enabled: v }); }

export async function loadLayerConfig(): Promise<void> {
  // VBook 5 (решение 22): the settings come with the book — `book.layer_config`
  // of GET /book (PostgreSQL); GET /layer-config only when the field is absent.
  const bid = bookId.value;
  const fromBook = bid ? await getBookStructure(bid).then((d) => d.book?.layer_config ?? null).catch(() => null) : null;
  const cfg = fromBook ?? await loadLayerConfigDomain(
    { getBookId: () => bookId.value },
    { getJson, putJson },
  );
  if (cfg) {
    audioEnabled.value = cfg.audio_enabled;
    imageEnabled.value = cfg.image_enabled;
    videoEnabled.value = cfg.video_enabled;
    vbookEnabled.value = cfg.vbook_enabled;
    analysisMode.value = cfg.analysis_mode === 'parallel' ? 'parallel' : 'sequential';
    const p = cfg.analysis_parallelism;
    if (typeof p === 'number' && Number.isFinite(p)) {
      analysisParallelism.value = Math.min(8, Math.max(1, p));
    }
    // Server state is the new baseline — but never clobber an unsaved click
    // (reset() is a no-op while a PUT is on the wire).
    layerSync.reset({
      audio_enabled: cfg.audio_enabled,
      image_enabled: cfg.image_enabled,
      video_enabled: cfg.video_enabled,
      vbook_enabled: cfg.vbook_enabled,
    });
  }
  layerConfigLoaded.value = true;
  analysisConfigLoaded.value = true;
}

export async function refreshAssetsState(): Promise<void> {
  if (pollsNeedLogin.value) return; // 401 — no use asking again until the user changes
  const s = await getAssetsState(
    { getBookId: () => bookId.value },
    // The package swallows the error: a 401 is noted here (pollLoginPause.ts).
    { getJson: <T,>(path: string) => getJson<T>(path).catch((e: unknown) => { notePollFailure(e); throw e; }), putJson },
  );
  hasAssets.value = s?.has_assets ?? false;
  assetsState.value = s;
}

/** The last GET /assets-state (VBook 5: counted by readiness, pages included). */
export const assetsState = signal<AssetsState | null>(null);

// ── Generation timer (wall-clock; Android: timerStartedAt/finalElapsedSeconds) ──
// Explicit state object (generationProgress/timer.ts) — the host owns ONE
// instance; all computation lives in the domain module.
const generationTimer: GenerationTimerState = createGenerationTimer();

export function getTimerStartedAt(): number { return generationTimer.startedAt; }
export function getFinalElapsedSeconds(): number { return generationTimer.finalElapsedSeconds; }
export { formatTimerText };
export function liveElapsedSeconds(): number { return elapsedSeconds(generationTimer); }

function startTimer(): void {
  startGenerationTimer(generationTimer);
}
function stopTimer(): void {
  stopGenerationTimer(generationTimer);
}

// ── Worker progress panel tracking (computeProgressRows state) ──
// Explicit state object (generationProgress/progressRows.ts): the previously
// module-scope Maps (taskReadyFloor/taskCompletedAt/taskFrozenElapsed) and
// latches (generationCompleted/newGenerationPending/importCompleteReceived)
// live here — passed into every domain computeProgressRows call.
const progressTracking: ProgressTrackingState = createProgressTrackingState();

/** Clear in-flight generation tracking (GenerateViewModel.resetProgressState).
 *  Used by the Settings clear-storyboard flow — the book stays open, only the
 *  progress tracking and playback state are reset. */
export function resetProgressState(): void {
  resetProgressTracking(progressTracking);
}

function hasAnyProgress(): boolean {
  return hasAnyProgressDomain(progressTracking);
}

/**
 * Build the progress panel state from server-computed worker list + local VBook
 * (port of GenerateViewModel.computeProgressRows — the pure computation lives
 * in generationProgress/progressRows.ts). This host wrapper binds the shared
 * session state (progressTracking + generationTimer), reads the host signals
 * at call time, and routes the finalize/idle side effects to this store. No
 * behavior change: the wiring is 1:1 with the previous inline implementation.
 */
export function computeProgressRows(
  panel: ProgressPanelResponse | null,
  vbookProg: VBookProgress | null,
  labels: TaskLabels
): ProgressPanelState {
  return computeProgressRowsDomain({
    tracking: progressTracking,
    timer: generationTimer,
    now: Date.now(),
    vbookStage: vbookProgress.value.stage,
    isRunning: generationStatus.value === 'RUNNING',
    vbookStageLabel,
    setRegenerating: (v) => { isRegenerating.value = v; },
    onGenerationFinalized: () => {
      stopProgressStream();
      if (vbookProg?.stage === 'COMPLETED') {
        vbookProgress.value = { ...vbookProgress.value, stage: 'IDLE' };
      }
      setGenerationStatus('SUCCESS');
      isRegenerating.value = false;
      void applyGenerationResults();
    },
    onRunningIdle: () => { setGenerationStatus('IDLE'); },
  }, panel, vbookProg, labels);
}

// ── VBook agent lifecycle (host composition over @animastor/web-generator-vbook) ──
// The orchestration DECISIONS (bootstrap-vs-next-window, agent-status merge,
// paused/inactive/safety-cap terminal classification, stale-token aborts)
// physically live in packages/animastor-web-generator-vbook. THIS store is
// only the composition seam: it binds host-owned capabilities (identity
// getter, api/client transport, poll-token authority, signal reads/writes,
// timer + SSE stream starts) into the package's ports. The poll token
// authority is the explicit VBookPollState object declared with the File
// seams above — bumpVBookPollToken / stopGenerationSession / cancelTask
// write it; the package's loops read it through the poll contract.
const vbookAgentPorts: VBookAgentPorts = {
  identity: { getBookId: () => bookId.value },
  transport: { getJson, postJsonLong },
  poll: {
    getPollToken: () => vbookPollState.token,
    bumpPollToken: () => { return ++vbookPollState.token; },
    // Repeated-click guard (bootstrap idempotency, @animastor/web-generator-vbook
    // 0.2.0, animastor-docs architecture/BOOTSTRAP_IDEMPOTENCY.md): a second
    // «Генерировать VBook» while POST /bootstrap | /bootstrap-next-window is in
    // flight sends nothing.
    isBootstrapInFlight: () => !!vbookPollState.bootstrapInFlight,
    setBootstrapInFlight: (v) => { vbookPollState.bootstrapInFlight = v; },
  },
  state: {
    getVBookProgress: () => vbookProgress.value,
    setVBookProgress: (p) => { vbookProgress.value = p; },
    setGenerationStatus,
    getIsRegenerating: () => isRegenerating.value,
    setIsRegenerating: (v) => { isRegenerating.value = v; },
    setNewGenerationPending: (v) => { progressTracking.newGenerationPending = v; },
    setImportCompleteReceived: (v) => { progressTracking.importCompleteReceived = v; },
    getImportCompleteReceived: () => progressTracking.importCompleteReceived,
  },
  lifecycle: {
    startTimer,
    stopTimer,
    startStream: startProgressStream,
    onVBookCleared: clearVBookProgress,
    // Host-owned finalization leg (applyGenerationResults stays HERE):
    // fetch/extract final book state, position/anchor checks, navigation
    // decision, playback notification. The package decides WHEN the window
    // finalized; the host decides WHAT happens next.
    onGenerationFinalized: () => applyGenerationResults(),
  },
};

/** The agent session whose FAILED row the user removed with ✕ (the backend
 *  keeps reporting the same terminal session until a new window runs). */
export const dismissedVBookFailureSessionId = signal<string | null>(null);

/** ✕ of the red VBook failure row — local only: no backend call, the failed
 *  window is not cancelled on the server (already terminal). The next
 *  generation command removes the row anyway (startVBookGeneration resets
 *  the progress; startGeneration calls this). */
export function dismissVBookFailure(): void {
  dismissedVBookFailureSessionId.value = vbookProgress.value.sessionId;
  clearVBookProgress();
}

/** Poll /agent-status once and update vbookProgress (checkVBookAgentStatus).
 *  A FAILED row the user removed is not resurrected by the 1.5s panel poll. */
export async function checkVBookAgentStatus(): Promise<VBookProgress> {
  const p = await checkVBookAgentStatusDomain(vbookAgentPorts);
  if (isFailedVBookProgressDismissed(p, dismissedVBookFailureSessionId.value)) {
    clearVBookProgress();
    return vbookProgress.value;
  }
  return p;
}

/** Start VBook AI-agent generation (bootstrap / bootstrap-next-window + poll). */
export async function startVBookGeneration(): Promise<void> {
  noteUserAction(); // «Генерировать VBook»: POST /bootstrap | /bootstrap-next-window
  await startVBookGenerationDomain(vbookAgentPorts);
}

export function clearVBookProgress(): void {
  vbookProgress.value = createIdleVBookProgress();
  // Parallel AI Analysis (Milestone #2): clear per-task rows in lockstep
  // with the legacy signal so a new generation / re-open never shows stale
  // per-task rows from the previous run. resetAnalysisProgress() is
  // idempotent — safe to call here even when the analysis signal was never
  // touched (e.g. sequential mode).
  resetAnalysisProgress();
}

// ═══════════════════════════════════════════════════════════════
//  SSE PROGRESS STREAM (ProgressStream.kt equivalent)
//  Advisory push channel; the 1.5s progress poll reconciles.
// ═══════════════════════════════════════════════════════════════

import { runSseStream } from '@animastor/web-generator-sse';
import type { SseStreamPort } from '@animastor/web-generator-sse';

// Explicit host-owned stream state (Step 14 prep — see
// docs/architecture/web-generator-extraction-audit.md §23): the former
// module-scope pair (`let sseController` / `let sseEpoch`) is folded into ONE
// explicit object with a single owner. The shape is exactly what a future
// extraction would pass by reference. Epoch semantics are UNCHANGED:
// monotonic counter, bumped on every start/stop, compared by
// @animastor/web-generator-sse to detect stale sessions.
interface SseStreamState {
  controller: AbortController | null;
  epoch: number;
}
function createSseStreamState(): SseStreamState {
  return { controller: null, epoch: 0 };
}
const sseStream = createSseStreamState();

// О1 (reports/2026-11-07/orch-v2-image-scene-run.md): the routing of the
// payload stays in @animastor/web-generator (routeProgressEvent); this host
// tap only notices `generation_complete` / v2 `progress` (with command_id)
// and asks the Generator's progress poll loop to re-poll NOW
// (state/panelRefresh.ts). The panel poll stays authoritative.
async function* tapPanelRefresh(events: AsyncGenerator<SseEvent>): AsyncGenerator<SseEvent> {
  for await (const ev of events) {
    if (ev.data && sseEventRequestsPanelRefresh(ev.data)) requestPanelRefresh('sse');
    yield ev;
  }
}

const sseStreamPort: SseStreamPort = {
  start(bId: string) {
    if (!sseStream.controller) sseStream.controller = new AbortController();
    return tapPanelRefresh(sse(`/book/${encodeURIComponent(bId)}/progress-stream`, sseStream.controller.signal));
  },
  stop() {
    sseStream.controller?.abort();
    sseStream.controller = null;
  },
};

export function startProgressStream(bId: string): void {
  stopProgressStream();
  if (!bId) return;
  ++sseStream.epoch;
  sseStream.controller = new AbortController();
  void runSseStream(
    sseStreamPort,
    () => sseStream.epoch,
    progressEventSink,
    progressTracking,
    bId,
  );
  startGenStream(bId);
}

export function stopProgressStream(): void {
  sseStream.epoch++;
  sseStream.controller?.abort();
  sseStream.controller = null;
  stopGenStream();
}

// ── Generation stream (generate API v2): GET /generate/stream ──
// The orchestration progress comes ONLY from this stream (PG NOTIFY on the
// server, no Redis). Every event carries the fresh ADR §9 aggregate (also
// right after connect / reconnect); it is kept in `genProgress` and the panel
// loop is asked to re-poll at once. The /progress-stream above stays for the
// VBook / analysis events only (they are not orchestration work — задача H).
/** The last §9 aggregate the stream delivered (null: none yet / stream stopped). */
export const genProgress = signal<GenProgress | null>(null);
const genStream = { controller: null as AbortController | null, epoch: 0 };
const GEN_STREAM_RETRY_MS = [1000, 2000, 5000, 10000];

async function runGenStream(bId: string, epoch: number, abort: AbortSignal): Promise<void> {
  let attempt = 0;
  while (genStream.epoch === epoch && !abort.aborted) {
    try {
      for await (const ev of sse(`/book/${encodeURIComponent(bId)}/generate/stream`, abort)) {
        if (genStream.epoch !== epoch) return;
        const parsed = ev.data ? parseGenStreamEvent(ev.data) : null;
        if (!parsed) continue;
        attempt = 0;
        genProgress.value = parsed.progress;
        requestPanelRefresh('sse');
      }
    } catch (e) {
      if (abort.aborted || genStream.epoch !== epoch) return;
      // 409 book_not_v2 / 401: the stream will not work for this book — stop retrying
      const status = (e as { status?: number }).status;
      if (status === 409 || status === 401 || status === 403 || status === 404) return;
    }
    if (abort.aborted || genStream.epoch !== epoch) return;
    const wait = GEN_STREAM_RETRY_MS[Math.min(attempt, GEN_STREAM_RETRY_MS.length - 1)];
    attempt += 1;
    await new Promise((r) => setTimeout(r, wait));
  }
}

function startGenStream(bId: string): void {
  stopGenStream();
  const epoch = ++genStream.epoch;
  genStream.controller = new AbortController();
  void runGenStream(bId, epoch, genStream.controller.signal);
}

function stopGenStream(): void {
  genStream.epoch++;
  genStream.controller?.abort();
  genStream.controller = null;
  genProgress.value = null;
}

/** GET /generate/progress (no-store) → the Generator panel input (computeProgressRows). */
export async function fetchGenProgressPanel(bId: string, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ProgressPanelResponse> {
  const agg = await getJson<GenProgress>(`/book/${encodeURIComponent(bId)}/generate/progress`, opts);
  // The poll carries the same aggregate as the stream. After a page reload the
  // stream is not reopened for a running command, so without this the notes of
  // the row («Готовим референсы», «Готовим голоса») would never appear.
  if (bookId.value === bId) genProgress.value = agg;
  return aggregateToPanel(agg);
}

// Analysis/progress SSE event routing (JSON parse + dispatch) lives in
// generationProgress/sseRouting.ts routeProgressEvent; this host adapter
// binds it to the store signals + the shared tracking state's
// importCompleteReceived latch. Malformed payloads are dropped silently.
const progressEventSink: ProgressEventSink = {
  getAnalysisProgress: () => vbookAnalysisProgress.value,
  setAnalysisProgress: (p) => { vbookAnalysisProgress.value = p; },
  setVBookProgress: (p) => { vbookProgress.value = p; },
};

// ═══════════════════════════════════════════════════════════════
//  GENERATION ACTIONS (GenerateViewModel equivalents)
// ═══════════════════════════════════════════════════════════════

export interface GenerationRequest {
  workerTypes: string[];
  scope: string;
  chapterId: string | null;
  sceneId: string | null;
  /** «Сгенерировать недостающее» = missing (default), «Перегенерировать» = all (ADR §11.2). */
  mode?: GenerateMode;
}
export type GenerationResult =
  | { ok: true; dirty: number; scope: string; commandId: string; existing: boolean; jobsCreated: number; skippedReady: number }
  | { ok: false; message: string; code?: 'layer_disabled' | 'no_user_action' | 'voice_reference_required' | 'auto_exhausted' | 'image_reference_required' | 'image_reference_auto_exhausted' | 'book_has_no_text' };

// ── Explicit user action (reports/2026-11-04/regenerate-sweep-fix.md) ──
// A GPU command (POST /generate) is sent ONLY from a click handler: the caller
// passes a UserAction built from the click event right there. Effects,
// timers, polls, SSE handlers and restore paths have no event and cannot build
// one, so they cannot send a command by construction. The action is also sent
// to the backend as `client_action` (additive field, ignored by older
// backends) so a command can be traced to the button that sent it.
export type CommandSource = 'generator.scope_dialog' | 'generator.retry_row';
export interface UserAction {
  kind: 'user_click';
  source: CommandSource;
  actionId: string;
  /** Event.isTrusted of the click (false for synthetic/programmatic clicks). */
  trusted: boolean;
  at: number;
}

function newActionId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return `ua-${hex}`;
}

/** Build the UserAction of a click — call ONLY inside an onClick handler. */
export function userAction(source: CommandSource, ev: { isTrusted?: boolean } | null | undefined): UserAction {
  return { kind: 'user_click', source, actionId: newActionId(), trusted: ev?.isTrusted === true, at: Date.now() };
}

function isUserAction(a: unknown): a is UserAction {
  const v = a as UserAction | null | undefined;
  return !!v && v.kind === 'user_click' && typeof v.source === 'string' && typeof v.actionId === 'string';
}

/** The last command the Generator sent (POST /generate answer). */
export const lastCommand = signal<{ commandId: string; existing: boolean; mode: GenerateMode; summary: GenerateResponse['summary'] | null } | null>(null);

/** What startGeneration armed before the POST /generate. */
interface ArmedStart {
  /** The click started the timer (no generation was being timed). */
  startedTimer: boolean;
  /** The timer as it was before the click (restored on a refusal). */
  timerBefore: GenerationTimerState;
  /** A generation session was already running before the click: the
   *  refusal leaves it alone (its stream, flags and status). */
  sessionWasRunning: boolean;
  /** The session flags / status as they were before the click (post171). */
  statusBefore: GenerationStatus;
  newGenerationPendingBefore: boolean;
}

/**
 * The server refused the command up front — 409 layer_disabled, 422
 * book_has_no_text, 409/422 voice_reference_required: no task was created,
 * nothing runs. Undo everything the click armed before the POST: the session
 * flags and status (IDLE — or, when a generation was already running, back to
 * what they were: they belong to that generation), the timer it started (back
 * to its previous value — a stop would show a fresh 0:00 "final" time) and the
 * progress stream it opened (kept when a generation was already running). The generic error path does NOT use this:
 * a transport error / 429 does not prove that nothing runs.
 */
function settleRefusedStart(armed: ArmedStart): void {
  if (armed.sessionWasRunning) {
    // post171: the flags and the status belong to the generation that is
    // running — back to what they were before this click.
    isRegenerating.value = true;
    progressTracking.newGenerationPending = armed.newGenerationPendingBefore;
    if (generationStatus.value !== armed.statusBefore) setGenerationStatus(armed.statusBefore);
  } else {
    isRegenerating.value = false;
    progressTracking.newGenerationPending = false;
    setGenerationStatus('IDLE');
    stopProgressStream();
  }
  if (armed.startedTimer) {
    generationTimer.startedAt = armed.timerBefore.startedAt;
    generationTimer.finalElapsedSeconds = armed.timerBefore.finalElapsedSeconds;
  }
}

export async function startGeneration(req: GenerationRequest, action: UserAction): Promise<GenerationResult> {
  const bId = bookId.value;
  if (!bId) return { ok: false, message: 'No book' };
  if (!isUserAction(action)) {
    // Fail-closed: no click → no command (and no RUNNING state either).
    console.warn('startGeneration refused: no explicit user action');
    return { ok: false, code: 'no_user_action', message: 'no_user_action' };
  }
  const armed: ArmedStart = {
    startedTimer: generationTimer.startedAt <= 0,
    timerBefore: { ...generationTimer },
    sessionWasRunning: isRegenerating.value,
    statusBefore: generationStatus.value,
    newGenerationPendingBefore: progressTracking.newGenerationPending,
  };
  setGenerationStatus('RUNNING');
  isRegenerating.value = true;
  progressTracking.newGenerationPending = true;
  // «Следующая команда генерации тоже убирает её»: a new GPU command removes
  // the red VBook failure row (it is a terminal notice, not live progress).
  if (vbookProgress.value.stage === 'FAILED') dismissVBookFailure();
  if (armed.startedTimer) startTimer();
  startProgressStream(bId);
  try {
    // VBook 5: a page position → its chapter for the «chapter» scope (playback_order)
    const pageChapterId = req.chapterId === PAGES_CHAPTER
      ? (peekBookStructure()?.data.playback_order ?? []).find((o) => o.gen_scene_id === req.sceneId)?.chapter_id ?? null
      : null;
    const scope = toGenerateScope(req.scope, req.chapterId, req.sceneId, pageChapterId);
    if (!scope) throw Object.assign(new Error('no position for the scope'), { status: 0 });
    // generate API v2: one client_action_id per click (the UserAction id);
    // the answer is {command_id, existing, summary} — no build_id.
    noteUserAction(); // a click: a 401 here opens sign-in even after «не сейчас»
    const res = await postJson<GenerateResponse>(`/book/${encodeURIComponent(bId)}/generate`, {
      scope,
      layers: req.workerTypes as GenLayer[],
      mode: req.mode ?? 'missing',
      client_action_id: action.actionId,
    });
    lastCommand.value = { commandId: res.command_id, existing: res.existing === true, mode: res.mode ?? req.mode ?? 'missing', summary: res.summary ?? null };
    phase.value = 'SCENE_READY';
    void refreshAssetsState();
    return {
      ok: true, dirty: 0, scope: req.scope, commandId: res.command_id, existing: res.existing === true,
      jobsCreated: res.summary?.jobs_created ?? 0, skippedReady: res.summary?.skipped_ready ?? 0,
    };
  } catch (e) {
    // Stage 155: 409 layer_disabled — the server created no task (every
    // requested layer is switched off). Nothing runs, so the session is not
    // left "regenerating"; the user gets an explicit "turn the layer on".
    const err = classifyStartError(e, req.workerTypes);
    // 2026-11-24: 422 book_has_no_text, 409 voice / image reference refusals — the same:
    // the text is localized by code, the hero card has «Создать заново».
    if (err.kind !== 'other') {
      settleRefusedStart(armed);
      return { ok: false, code: err.kind, message: refusalText(err) };
    }
    setGenerationStatus('ERROR');
    return { ok: false, message: err.message };
  }
}

/**
 * Stage 155 — «Повторить» / «Продолжить» for a blocked / interrupted task row.
 * Never automatic: the user presses the button and a NEW explicit POST /generate
 * command with the same worker type and scope is sent (the backend supersedes
 * the stopped task). Returns null when the row has nothing to repeat.
 */
export async function retryStoppedTask(row: TaskRow, action: UserAction): Promise<GenerationResult | null> {
  const cmd = retryCommandFor(row);
  if (!cmd) return null;
  return startGeneration(cmd, action);
}

/**
 * Apply whatever generation results are available — tell the player to re-read
 * its queue (GET /playback-queue, soft refresh: the position is kept). VBook 5:
 * the host builds no scene list and fetches no cover; new versions of media come
 * with new `?v=` URLs in the queue.
 */
export async function applyGenerationResults(): Promise<void> {
  if (!isRegenerating.value) stopTimer();
  const bid = bookId.value;
  if (!bid) return;
  try {
    const bookData = await refreshBookStructure(bid);
    if (!hasPlaybackElements(bookData)) {
      console.warn('applyGenerationResults: book has no elements — skipping playback refresh');
      return;
    }
    // Android parity (EditFragment.loadBookAndAutoPosition): a fresh generation
    // can finish with NO position selected — anchor it at the first element of
    // playback_order (the cover page when there is one).
    if (!position.value.chapterId) {
      const first = firstElementPosition(bookData);
      if (first) {
        navigateTo({ chapterId: first.chapterId, sceneId: first.sceneId, unitId: null, chunkId: null, unitIndex: 0 });
      }
    }
    emitPlaybackPrepared({ bookId: bid, buildId: buildId.value, softRefresh: true });
  } catch (e) {
    console.warn('applyGenerationResults failed:', (e as Error).message);
  }
}

// ── Cancel: request vs local session teardown (Step 14 prep, §23; ordering
// contract fixed in Step 14A, §24) ──
// The future extracted cancel contour owns ONLY the backend cancellation
// request (transport). Everything else — signal writes, timer/stream teardown,
// poll-token invalidation — is LOCAL SESSION TEARDOWN and stays host
// composition. The navigation/playback bridge (applyGenerationResults) is NOT
// part of a future cancel contour: the host finalization leg runs after the
// settle legs, exactly as before. The pre-await/post-await split of the
// state writes is PART of the preserved observable contract — see §24.

/** Backend cancellation request ONLY (transport; no host-state writes). */
async function requestCancelGeneration(bId: string): Promise<void> {
  try {
    // generate API v2: stop of the whole book ({} — commands, jobs and VBook sessions)
    await postJson(`/book/${encodeURIComponent(bId)}/generate/stop`, {});
  } catch (e) {
    console.warn('cancelGeneration: backend call failed:', (e as Error).message);
  }
}

/** Local session teardown legs that the OLD cancelGeneration ran BEFORE the
 *  backend cancellation request (transport-free): worker-tracking reset, poll
 *  invalidation, analysis freeze, timer/stream stop, status → IDLE.
 *  Observable-order contract (Step 14A, §24): these legs are SYNCHRONOUS and
 *  stateless w.r.t. the request result — they ran before `await postJson` in
 *  the pre-Step-14 code and MUST keep running before it. */
function teardownGenerationSessionLocal(): void {
  setGenerationStatus('IDLE');
  progressTracking.newGenerationPending = false;
  stopTimer();
  stopProgressStream();
  resetProgressState();
  vbookPollState.token++;
  // Parallel AI Analysis (Milestone #2): when the user cancels mid-run,
  // any in-flight analysis rows must be frozen as 'cancelled' so the UI
  // stops spinning. Backend will publish a 'cancelled' SSE event for
  // each running task shortly after; here we proactively freeze the
  // timers by clearing the signal. New events from the orchestrator
  // will re-populate the signal on the next run.
  resetAnalysisProgress();
}

/** Post-request settle legs — the ONLY host-state writes the OLD
 *  cancelGeneration performed AFTER `await postJson(...)` resolved
 *  (Step 14A, §24): `await` yields to the event loop, so anything a consumer
 *  (signal effect, poll tick, SSE event) runs while the request is in flight
 *  MUST observe the pre-cancel state — `phase` must not flip to IDLE before
 *  the backend confirmed cancellation. Restores that contract exactly.
 *
 *  Step 20 (audit §31): the old third leg `errorMessage = null` is GONE — the
 *  signal is fileStore-owned now. The write was provably redundant: it was a
 *  null-over-null in every state reachable by the cancel early-return
 *  (`bookId` non-empty; any file-flow failure also empties identity, §30.4).
 *  Observable cancel semantics are unchanged. */
function settleGenerationSessionAfterCancel(): void {
  isRegenerating.value = false;
  phase.value = 'IDLE';
}

/** Stop all generation (Stop All button). Composition — observable order is
 *  byte-compatible with the pre-Step-14 cancelGeneration: pre-await teardown
 *  legs → backend cancel request → post-await settle legs (phase/error) →
 *  conditional host finalization (navigation/playback bridge — deliberately
 *  NOT owned by the request leg). */
export async function cancelGeneration(): Promise<void> {
  const bId = bookId.value;
  if (!bId) return;
  teardownGenerationSessionLocal();
  await requestCancelGeneration(bId);
  settleGenerationSessionAfterCancel();
  if (hasAnyProgress()) {
    await applyGenerationResults();
  }
}

/** Cancel a specific worker type or task (row stop / section stop).
 *  Resolves true on success: the backend answered and — for a task_id cancel —
 *  listed that task in `task_ids` (2026-11-05, задача K: a stopped
 *  interrupted/blocked/failed row is cancelled only when the backend says so).
 *  Existing callers ignore the result. */
export async function cancelTask(type: string, taskId?: string | null): Promise<boolean> {
  const bId = bookId.value;
  if (!bId) return false;
  if (type === 'vbook') {
    clearVBookProgress();
    vbookPollState.token++;
  }
  try {
    // generate API v2: a row ■ stops its command, a section ■ its layer.
    // VBook is not an orchestration layer — it keeps cancel-worker (задача H); no cover worker (VBook 5).
    const body = stopBody(type, taskId ?? null);
    if (body) {
      const res = await postJson<{ ok?: boolean; command_id?: string } | null>(`/book/${encodeURIComponent(bId)}/generate/stop`, body);
      if (!taskId) return res?.ok === true;
      return res?.ok === true && res.command_id === taskId;
    }
    const res = await postJson<{ ok?: boolean; task_ids?: string[] } | null>(`/book/${encodeURIComponent(bId)}/cancel-worker`, {
      type,
      task_id: taskId ?? null,
    });
    if (!taskId) return true;
    return Array.isArray(res?.task_ids) && res.task_ids.includes(taskId);
  } catch (e) {
    console.warn('cancelTask: backend call failed:', (e as Error).message);
    return false;
  }
}

/** Task ids of stopped rows the user removed with «■ Снять» (задача K). The
 *  backend keeps a cancelled task ~30 s (TERMINAL_RETENTION_MS) as a
 *  «cancelled» row; the Generator hides it at once instead. */
export const dismissedTaskIds = signal<ReadonlySet<string>>(new Set());

/** «■ Снять» on a stopped (interrupted / blocked / failed) row: the same
 *  cancel-worker request as the ■ of an active row; on success the row
 *  disappears. Never sends a generate command. */
export async function dismissStoppedTask(row: TaskRow): Promise<boolean> {
  if (!row.taskId) return false;
  const ok = await cancelTask(row.type, row.taskId);
  if (ok) dismissedTaskIds.value = new Set([...dismissedTaskIds.value, row.taskId]);
  return ok;
}

/** Fill the VBook progress from the /agent-status poll taken at screen open
 *  (bug 8 of the recon): a window that is still running shows its spinner
 *  row again; a window that failed while the tab was closed shows the red
 *  FAILED row (unless the user already removed that session's row). A paused
 *  window stays quiet — its green row belongs to the click that ran it, not
 *  to a fresh screen open. */
function restoreVBookProgressFromAgentStatus(status: AgentStatusWire | null): void {
  if (!status) return;
  if (status.session_status === 'failed') {
    const restored = applyAgentStatus(createIdleVBookProgress(), status);
    if (isFailedVBookProgressDismissed(restored, dismissedVBookFailureSessionId.value)) return;
    vbookProgress.value = restored;
    setGenerationStatus('ERROR');
    return;
  }
  if (status.active === true) {
    vbookProgress.value = applyAgentStatus(createAnalyzingVBookProgress(), status);
    setGenerationStatus('RUNNING');
  }
}

/**
 * On entering the Generate screen — restore UI state if active generation work
 * survived a backend restart (checkAndRestoreGenerationState). Called once,
 * ~2.5s after the page mounts (mirrors GenerateFragment's delayed call).
 */
/** Track a hero-card series (a real image_reference command, not POST /generate):
 *  the nav icon pulses gold while it runs and turns green (or red) at the end,
 *  like an ordinary generation. The progress poll keeps working off the hero
 *  card; nothing here is started when the command id is absent. */
export function trackHeroSeries(commandId: string | null | undefined): void {
  const bId = bookId.value;
  if (!bId || !commandId) return;
  const token = ++heroSeriesWatch.token;
  const wasRunning = isRegenerating.value;
  setGenerationStatus('RUNNING');
  isRegenerating.value = true;
  if (generationTimer.startedAt <= 0) startTimer();
  if (!wasRunning) startProgressStream(bId);
  void (async () => {
    let misses = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, HERO_SERIES_POLL_MS));
      if (heroSeriesWatch.token !== token || generationStatus.value !== 'RUNNING') return;
      let agg: GenProgress;
      try {
        agg = await getJson<GenProgress>(`/book/${encodeURIComponent(bId)}/generate/progress`, { timeoutMs: POLL_REQUEST_TIMEOUT_MS });
      } catch { continue; }
      if (heroSeriesWatch.token !== token) return;
      const commands = agg.commands ?? [];
      const cmd = commands.find((c) => c.command_id === commandId);
      if (!cmd) {
        misses += 1;
        if (misses < 3) continue;
        settleHeroSeries(token, 'done', false);
        return;
      }
      if (cmd.status === 'active') { misses = 0; continue; }
      const othersActive = commands.some((c) => c.command_id !== commandId && c.status === 'active');
      settleHeroSeries(token, cmd.status, othersActive);
      return;
    }
  })();
}

function settleHeroSeries(token: number, status: string, othersActive: boolean): void {
  if (heroSeriesWatch.token !== token) return;
  heroSeriesWatch.token += 1;
  if (othersActive) return; // another generation keeps the pulse and its stream
  isRegenerating.value = false;
  stopProgressStream();
  stopTimer();
  setGenerationStatus(status === 'failed' || status === 'partial' ? 'ERROR' : 'SUCCESS');
}

const HERO_SERIES_POLL_MS = 1500;
const heroSeriesWatch = { token: 0 };

export async function checkAndRestoreGenerationState(): Promise<void> {
  const currentBookId = bookId.value;
  if (!currentBookId) return;
  if (isRegenerating.value) return;
  try {
    const [panel, counts, agentStatus] = await Promise.all([
      // no-store by default (api/client.ts isNoStorePath) — О1
      fetchGenProgressPanel(currentBookId, { timeoutMs: POLL_REQUEST_TIMEOUT_MS }),
      getJson<WorkerCounts>('/worker/counts', { timeoutMs: POLL_REQUEST_TIMEOUT_MS }),
      // The VBook window's source of truth after a reload is /agent-status,
      // not the aborted POST answer (a phone can drop the long POST).
      getJson<AgentStatusWire>(`/book/${encodeURIComponent(currentBookId)}/agent-status`, { timeoutMs: POLL_REQUEST_TIMEOUT_MS })
        .catch(() => null),
    ]);
    restoreVBookProgressFromAgentStatus(agentStatus);
    const hasActiveGpuTasks = panel.any_incomplete;
    const vbookRunning = agentStatus?.active === true;
    const hasActiveWorkers = hasActiveGpuTasks || (counts.active_vbook ?? 0) > 0 || vbookRunning;
    if (hasActiveWorkers) {
      console.log('checkAndRestoreGenerationState: active workers found — restoring generation state');
      isRegenerating.value = hasActiveGpuTasks;
      setGenerationStatus('RUNNING');
      if (generationTimer.startedAt <= 0) startTimer();
      startProgressStream(currentBookId);
      resetProgressState();
      phase.value = 'GENERATING';
    }
  } catch (e) {
    notePollFailure(e);
    console.warn('checkAndRestoreGenerationState failed:', (e as Error).message);
  }
}

// ═══════════════════════════════════════════════════════════════
//  FILE SLICE SEAMS (audit blocker B1 split — see the section above
//  "FILE SLICE SEAMS" near the top of this file for the contract).
//  importBookFromFile / openBookById / closeBook / createBlankBook /
//  restoreBookSession and the File screen bookkeeping signals
//  (importMessages/isExporting/exportProgress/navigationEvent) now live in
//  state/fileStore.ts. Shared state (bookId/buildId + phase + the persisted
//  session) stays HERE as the single source of truth; fileStore writes it
//  through the seams wired in app/fileAdapters.ts. `errorMessage` is
//  fileStore-owned (Step 20, audit §31) and no longer passes through here.
// ═══════════════════════════════════════════════════════════════
