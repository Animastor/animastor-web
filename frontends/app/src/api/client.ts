// API client — 1:1 with BackendApi.kt endpoints under /api/v1. Provides:
//  - fetch wrapper with base path, JSON/Blob, timeout,
//  - retryWithBackoff (3 attempts, 1s→2s, cap 5s) like PlaybackViewModel.retryWithBackoff,
//  - SSE client for generation progress (ProgressStream.kt equivalent),
//  - streaming Blob download for audio/video/image.
import { tf } from '../app/i18n';

export const API_BASE = '/api/v1';
const REQUEST_TIMEOUT_MS = 30_000; // OkHttp default read timeout
// Long-running endpoints (POST /bootstrap, /bootstrap-next-window) block for the
// WHOLE AI pipeline window (minutes). Mirrors the Android OkHttp config
// (readTimeout = 15 MINUTES) — the 30s default would abort these mid-window and
// freeze the client-side progress/timer while the backend keeps generating.
const LONG_REQUEST_TIMEOUT_MS = 15 * 60_000;
const BLOB_TIMEOUT_MS = 120_000;   // large media downloads

/**
 * This tab, for the server: every write carries it in X-Client-Id, the event
 * «the book was changed» brings it back and the tab knows its own edits
 * (features/editor/bookEvents.ts). New on every page load, stored nowhere.
 */
export const CLIENT_ID = `web-${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')}`;

// Sign-in required: the server answers 401 on book data, import and export
// for callers that are not signed in. One app-wide hook (set by authStore)
// turns that into a login prompt instead of a bare error.
let loginRequiredHandler: ((path: string) => void) | null = null;
export function setLoginRequiredHandler(fn: ((path: string) => void) | null): void {
  loginRequiredHandler = fn;
}
/** Pure — exported for tests. */
export function isLoginRequired(path: string, status: number, method = 'GET'): boolean {
  return status === 401 && !path.startsWith('/auth/') && !isBackgroundRequest(method, path);
}

// Reads the app makes by itself (AUTH_IMPLEMENTATION.md §4 «Приглашение ко входу»;
// Android LoginRequiredInterceptor.BACKGROUND_GET, 0.8.12): the editor following
// the book and the Generator polls. Their 401 never opens the sign-in window —
// the Generator pauses its poll instead (state/pollLoginPause.ts). `:id` may be
// empty; the query string is ignored. A write to the same path still prompts.
const BACKGROUND_GET: readonly RegExp[] = [
  /^\/book\/[^/]*\/(?:events|version|image-states)$/,
  /^\/book\/[^/]*\/generate\/(?:progress|stream)$/,
  /^\/book\/[^/]*\/(?:progress-stream|agent-status|status|assets-state|layer-config)$/,
];

/** Pure: a GET nobody asked for — its 401 must not open the sign-in window. */
export function isBackgroundRequest(method: string, path: string): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  const p = path.split('?')[0];
  return BACKGROUND_GET.some((re) => re.test(p));
}

function notifyLoginRequired(path: string, status: number, method = 'GET'): void {
  if (isLoginRequired(path, status, method) && loginRequiredHandler) {
    try { loginRequiredHandler(path); } catch { /* UI hook must never break a request */ }
  }
}

/**
 * The human text of an error body. VBook 4 routes answer `{error: <code>,
 * message: <text>}` (VBOOK_FORMAT_V4.md §12е, HERO_CARD.md §10 п.5) — the
 * message is shown, the code is for branching. Older routes put the text in
 * `error` alone. Pure — exported for tests.
 */
export function errorBodyMessage(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const b = body as { error?: unknown; message?: unknown };
  if (typeof b.message === 'string' && b.message.trim() !== '') return b.message;
  return typeof b.error === 'string' ? b.error : '';
}

/** The machine code of an error body: `code`, else `error` when a `message` carries the text. */
export function errorBodyCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as { code?: unknown; error?: unknown; message?: unknown };
  if (typeof b.code === 'string') return b.code;
  if (typeof b.error === 'string' && typeof b.message === 'string' && /^[a-z0-9_]+$/.test(b.error)) return b.error;
  return undefined;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  /** Parsed JSON error body, when the server sent one (e.g. the Stage 155
   *  /generate 409 `{ code: 'layer_disabled', disabled_layers }`). */
  body?: unknown;
  constructor(message: string, status: number, code?: string, body?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
    this.name = 'ApiError';
  }
}

// Combines an external AbortSignal (caller) with an internal timeout signal.
// `timedOut()` distinguishes the timeout abort from a caller abort.
function withTimeout(signal: AbortSignal | null | undefined, timeoutMs: number): { signal: AbortSignal; timedOut: () => boolean; clear: () => void } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    clear: () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  };
}

// ── Request observers (book-structure-refresh, 2026-12-02) ──
// One app-wide tap on the JSON request pipeline so a shared cache (the book
// structure store, state/bookStructure.ts) learns about writes and status
// answers WITHOUT every call site having to remember it. Observers are told
// after the response (or failure) and can never break the request.
export interface RequestObservation {
  method: string;
  /** Endpoint-relative path (without API_BASE), query included. */
  path: string;
  /** HTTP status; 0 when the request failed before a response arrived. */
  status: number;
  ok: boolean;
  /** Parsed JSON body of a successful response (undefined otherwise). */
  body?: unknown;
}
const requestObservers = new Set<(o: RequestObservation) => void>();
/** Subscribe to finished JSON requests; returns the unsubscribe function. */
export function observeRequests(fn: (o: RequestObservation) => void): () => void {
  requestObservers.add(fn);
  return () => { requestObservers.delete(fn); };
}
function notifyObservers(o: RequestObservation): void {
  requestObservers.forEach((fn) => {
    try { fn(o); } catch (e) { console.error('[api/client] request observer failed', e); }
  });
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs: number = REQUEST_TIMEOUT_MS, quiet = false): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  let observed = false;
  const observe = (status: number, ok: boolean, body?: unknown) => {
    if (observed) return;
    observed = true;
    if (requestObservers.size) notifyObservers({ method, path, status, ok, body });
  };
  try {
    const value = await requestInner<T>(path, init, timeoutMs, observe, quiet);
    observe(200, true, value);
    return value;
  } catch (e) {
    observe((e as { status?: number } | null)?.status ?? 0, false);
    throw e;
  }
}

async function requestInner<T>(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  observe: (status: number, ok: boolean, body?: unknown) => void,
  quiet = false,
): Promise<T> {
  const { signal, timedOut, clear } = withTimeout(init.signal, timeoutMs);
  try {
    const res = await fetch(API_BASE + path, {
      ...init,
      signal,
      headers: {
        'Accept': 'application/json',
        ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(init.method && init.method !== 'GET' ? { 'X-Client-Id': CLIENT_ID } : {}),
        ...(init.headers || {})
      }
    });
    if (!res.ok) {
      let msg = res.statusText;
      let body: unknown;
      try { body = await res.json(); msg = errorBodyMessage(body) || msg; } catch { /* ignore */ }
      // VBook 3.1 book (open or import): every screen that prints e.message
      // shows the same clear text instead of the machine code.
      if ((body as any)?.error === 'unsupported_vbook_version') {
        msg = tf('vbook_unsupported_body', String((body as any)?.vbook_version ?? '?'), Number((body as any)?.supported ?? 4));
      }
      if (!quiet) notifyLoginRequired(path, res.status, init.method ?? 'GET');
      throw new ApiError(msg, res.status, errorBodyCode(body), body);
    }
    if (res.status === 204) { observe(204, true, undefined); return undefined as T; }
    const json = (await res.json()) as T;
    observe(res.status, true, json);
    return json;
  } catch (e) {
    if (timedOut()) throw new ApiError('Request timeout', 408);
    throw e;
  } finally {
    clear();
  }
}

// ── О1 (reports/2026-11-07/orch-v2-image-scene-run.md): live state is never
// answered from the browser HTTP cache. A mobile browser served a 3-minute-old
// progress poll (status active, 0/1) after the command had finished; with
// `?x=1` / incognito the server answered `tasks: []`. Every GET of a polling or
// restore endpoint therefore defaults to `cache: 'no-store'` HERE, in one
// place, instead of at each call site (the backend also sends
// `Cache-Control: no-store` on the same paths). Paths are endpoint-relative
// (without API_BASE), the query string is ignored.
const NO_STORE_GET_PATHS: readonly RegExp[] = [
  // GET /book/:id — the book structure (manifest + chapters + scene_list). Same
  // URL, content changes under the client (bootstrap / next window / AI patch):
  // a cached pre-bootstrap copy (0 chapters) left the Navigator empty after
  // bootstrap (reports/2026-12-02/book-structure-refresh.md). Anchored — the
  // media / download routes under /book/:id/<sub> keep the browser default.
  /^\/book\/[^/?]+\/?(?:\?|$)/,
  // /book/:id/{progress-stream,assets-state,status,agent-status,layer-config,events,version,image-states}
  // (progress-panel and generation-state were removed 2026-11-28, ORCHESTRATION_V2 §11.3)
  /^\/book\/[^/?]+\/(?:progress-stream|assets-state|status|agent-status|layer-config|events|version|image-states)(?:[/?]|$)/,
  // /scene/:book/:chapter/:scene/status
  /^\/scene\/[^/?]+\/[^/?]+\/[^/?]+\/status(?:[/?]|$)/,
  /^\/worker\/counts(?:[/?]|$)/,
  // v2 generation API (/generate/*), present and future
  /^\/generate(?:[/?]|$)/,
  // book-scoped generate API v2 (ADR ORCHESTRATION_V2 §11.1): /book/:id/generate,
  // /generate/progress, /generate/stream
  /^\/book\/[^/?]+\/generate(?:[/?]|$)/,
  // voice reference candidates of a hero (HERO_CARD.md §6) — polled every 3 s
  // while a design / upload command runs
  /^\/book\/[^/?]+\/heroes\/[^/?]+\/voice\/candidates(?:[/?]|$)/,
  // AI assistant history (reports/2026-12-12/assistant-chat-history-fix.md):
  // a cached empty session list made the page open an empty chat and
  // auto-create a session. The list and the messages must never be cached.
  /^\/ai\/sessions(?:[/?]|$)/,
];

/** `true` when a GET of `path` must bypass the browser HTTP cache (polls,
 *  restore-after-reopen, live counters). Pure — exported for tests. */
export function isNoStorePath(path: string): boolean {
  return NO_STORE_GET_PATHS.some((re) => re.test(path));
}

/** Default `cache` mode for a GET of `path`: 'no-store' for polling/restore
 *  paths, otherwise the browser default (undefined). */
export function defaultGetCache(path: string): RequestCache | undefined {
  return isNoStorePath(path) ? 'no-store' : undefined;
}

/** Per-request timeout for one iteration of a polling loop: a single hung
 *  request must not stop the loop (О1 — the Generator panel froze on 0/1). */
export const POLL_REQUEST_TIMEOUT_MS = 10_000;

export interface GetJsonInit {
  /** Explicit fetch cache mode; defaults to defaultGetCache(path). */
  cache?: RequestCache;
  /** Caller abort signal. */
  signal?: AbortSignal;
  /** Request timeout (default 30 s; polls pass POLL_REQUEST_TIMEOUT_MS). */
  timeoutMs?: number;
  /** A background request: a 401 does not open the sign-in window. */
  quiet?: boolean;
}

// `init.cache` — explicit override; otherwise polling/restore paths get
// 'no-store' automatically (isNoStorePath).
export async function getJson<T>(path: string, init?: GetJsonInit): Promise<T> {
  const cache = init?.cache ?? defaultGetCache(path);
  return request<T>(
    path,
    { ...(cache ? { cache } : {}), ...(init?.signal ? { signal: init.signal } : {}) },
    init?.timeoutMs ?? REQUEST_TIMEOUT_MS,
    init?.quiet,
  );
}
export async function postJson<T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> {
  return request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }, timeoutMs);
}
// Long-running POST (blocking bootstrap/bootstrap-next-window).
export async function postJsonLong<T>(path: string, body?: unknown): Promise<T> {
  return postJson<T>(path, body, LONG_REQUEST_TIMEOUT_MS);
}
export async function putJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
}
export async function patchJson<T>(path: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  // An edit sent while the page is hidden or closes must still arrive. The
  // browser refuses `keepalive` bodies over 64 KB: those go as usual.
  const keepalive = new TextEncoder().encode(text).length <= 60_000;
  return request<T>(path, { method: 'PATCH', body: text, ...(keepalive ? { keepalive } : {}) });
}
export async function deleteJson<T>(path: string): Promise<T> { return request<T>(path, { method: 'DELETE' }); }
// DELETE with a JSON body (SH-2: DELETE /workers/:id/share/users { username }).
export async function deleteJsonBody<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'DELETE', body: JSON.stringify(body) });
}

// Streaming Blob download: reads the body in chunks and assembles a Blob,
// so large audio/video can be written into mediaCache progressively.
// onProgress (0..1) is derived from Content-Length when the server sends it
// (mirrors Repository.streamToFile progress callbacks for exports).
export async function getBlob(path: string, signal?: AbortSignal, onProgress?: (progress: number) => void): Promise<Blob> {
  const { signal: s, timedOut, clear } = withTimeout(signal, BLOB_TIMEOUT_MS);
  try {
    const res = await fetch(API_BASE + path, { headers: { 'Accept': 'application/octet-stream' }, signal: s });
    if (!res.ok) {
      notifyLoginRequired(path, res.status, 'GET');
      throw new ApiError(res.statusText, res.status);
    }
    if (!res.body) return res.blob();
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    const total = Number(res.headers.get('Content-Length')) || 0;
    let received = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value); // Uint8Array chunk (fetch body reader never yields strings)
        received += value.length;
        if (total > 0 && onProgress) onProgress(Math.min(1, received / total));
      }
    } finally {
      reader.releaseLock();
    }
    // Keep the response type when the server sends one. Callers that need a
    // specific MIME (exports/downloads) still set it themselves — an absent
    // Content-Type yields a type-less blob, which the browser saves as text.
    return new Blob(chunks, { type: res.headers.get('Content-Type') ?? '' });
  } catch (e) {
    if (timedOut()) throw new ApiError('Request timeout', 408);
    throw e;
  } finally {
    clear();
  }
}

/** Raw body upload (e.g. an audio sample) — the server reads the bytes as sent. */
export async function postRaw<T>(path: string, body: Blob, contentType: string, timeoutMs: number = 120_000): Promise<T> {
  return request<T>(path, { method: 'POST', body, headers: { 'Content-Type': contentType } }, timeoutMs);
}

export async function postMultipart<T>(path: string, file: File | Blob, fieldName: string = 'file', filename: string = 'upload.vbook'): Promise<T> {
  const fd = new FormData();
  fd.append(fieldName, file, filename);
  return request<T>(path, { method: 'POST', body: fd });
}

// Media URL for <img src>/<audio src>/<video src>/download links — the parts of
// the Player/Editor that embed server media directly in the DOM and cannot go
// through fetch(). Centralizes the /api/v1 base (same seam as request());
// path is the endpoint-relative path WITH query string (e.g. build_id).
export function mediaUrl(path: string): string {
  return API_BASE + path;
}

// Multipart POST with arbitrary form fields (hero reference uploads: the file
// plus ref_text / kind). Same error contract as request().
export async function postForm<T>(path: string, form: FormData): Promise<T> {
  return request<T>(path, { method: 'POST', body: form }, BLOB_TIMEOUT_MS);
}

// retryWithBackoff — numeric backoff 1s→2s→… capped at 5s, 3 attempts total
// (mirrors PlaybackViewModel.retryWithBackoff: attempts=3, initialDelay=1s, maxDelay=5s).
export async function retryWithBackoff<T>(fn: () => Promise<T>, attempts = 3, initialDelayMs = 1000, maxDelayMs = 5000): Promise<T> {
  let delay = initialDelayMs;
  for (let i = 1; i < attempts; i++) {
    try { return await fn(); }
    catch (e) { await new Promise((r) => setTimeout(r, delay)); delay = Math.min(delay * 2, maxDelayMs); }
  }
  return await fn();
}

// Streaming chat SSE (LLM Sharing Phase 3). POST + SSE: the response is a
// text/event-stream of {meta, delta, done, error} frames (the production
// backend contract — see docs/04-planning/llm-sharing-phase3-production-sse-ux.md).
// The caller's signal drives cancellation (AbortSignal → browser closes the
// connection → backend chat.cancel → slot release). No client timeout: the
// stream is bounded server-side; the user cancels explicitly.
export interface ChatStreamHandlers {
  onMeta?: (meta: { session_id: string; ai_source: string; model?: string }) => void;
  onDelta: (delta: string) => void;
  onDone: (data: Record<string, unknown>) => void;
  onError: (data: { error?: string; code?: string; partial?: string }) => void;
}

export async function postChatStream(path: string, body: unknown, handlers: ChatStreamHandlers, signal?: AbortSignal): Promise<void> {
  const res = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream', 'X-Client-Id': CLIENT_ID },
    body: JSON.stringify(body ?? {}),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = res.statusText;
    let code: string | undefined;
    try {
      const j = await res.json();
      msg = (j as any)?.error || (j as any)?.message || msg;
      code = (j as any)?.code;
    } catch { /* ignore */ }
    notifyLoginRequired(path, res.status, 'POST');
    throw new ApiError(msg, res.status, code);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleFrame = (frame: string) => {
    let eventName = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) return; // SSE comment / keep-alive
    let parsed: any = null;
    try { parsed = JSON.parse(data); } catch { return; }
    if (eventName === 'meta') handlers.onMeta?.(parsed);
    else if (eventName === 'delta') { if (typeof parsed?.delta === 'string') handlers.onDelta(parsed.delta); }
    else if (eventName === 'done') handlers.onDone(parsed ?? {});
    else if (eventName === 'error') handlers.onError(parsed ?? {});
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) handleFrame(frame);
    }
    if (buffer.trim()) handleFrame(buffer);
  } finally {
    reader.releaseLock();
  }
}

// SSE client for generation progress. Yields parsed event objects; reconnects with
// monotonic guard (PROGRESS_HANDOFF F1-F7) handled by the caller in stage 4.
export interface SseEvent {
  id?: string;
  event?: string;
  data: string;
}
/** `quiet` — a background stream: a 401 does not open the sign-in window. */
export async function* sse(path: string, signal?: AbortSignal, quiet = false): AsyncGenerator<SseEvent> {
  const res = await fetch(API_BASE + path, {
    headers: { 'Accept': 'text/event-stream' },
    cache: 'no-store',
    signal
  });
  if (!res.ok || !res.body) {
    if (!quiet) notifyLoginRequired(path, res.status, 'GET');
    throw new ApiError(res.statusText, res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let pending: SseEvent = { data: '' };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) {
        pending = { data: '' };
        for (const line of frame.split('\n')) {
          if (line.startsWith('id:')) pending.id = line.slice(3).trim();
          else if (line.startsWith('event:')) pending.event = line.slice(6).trim();
          else if (line.startsWith('data:')) pending.data = (pending.data ? pending.data + '\n' : '') + line.slice(5).trim();
        }
        yield pending;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
