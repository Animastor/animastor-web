// «The book was changed elsewhere» (EDITOR_LAYOUT_V2.md §6.3): the editor follows
// GET /book/:id/events while it is open. Contract — EDITOR_ENTITY_CRUD.md
// «События книги».
//
//  - an event of another client → `onForeign`; an event with our own X-Client-Id
//    only moves the version forward;
//  - the stream broke → again after a pause; `ready` brings the version, so what
//    was missed meanwhile is noticed;
//  - the stream cannot be opened twice in a row → GET /version every 30 s, and the
//    stream is tried again before each of these;
//  - the server has neither (an older backend), or the book is not ours → silence.
import { CLIENT_ID, POLL_REQUEST_TIMEOUT_MS, getJson, sse } from '../../api/client';

export const RECONNECT_MS = 3_000;
export const POLL_MS = 30_000;
/** A stream without a `ready` by then is held back by something on the way. */
export const READY_TIMEOUT_MS = 10_000;
/** The server sends a heartbeat every 25 s. */
export const SILENCE_MS = 60_000;
/** A burst of edits is one re-read. */
export const SETTLE_MS = 300;

interface BookEvent {
  type?: string;
  version?: number;
  client_id?: string;
}

/** Nothing to wait for: not signed in, not our book, or no such route. */
const isFinal = (e: unknown): boolean => [401, 403, 404].includes((e as { status?: number } | null)?.status ?? 0);

/** Follow one book; returns the stop. */
export function followBook(bookId: string, onForeign: () => void): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const root = `/book/${encodeURIComponent(bookId)}`;
  /** The version everything up to which is on screen or on its way there. */
  let known: number | null = null;
  let settle: ReturnType<typeof setTimeout> | undefined;

  const changed = (): void => {
    clearTimeout(settle);
    settle = setTimeout(onForeign, SETTLE_MS);
  };
  let failures = 0;
  /**
   * The server named its version. The first one belongs to the book the editor has
   * just read — unless it took a second attempt to learn it.
   */
  const compare = (version: unknown): void => {
    if (typeof version !== 'number') return;
    if (known === null ? failures > 0 : version !== known) changed();
    known = version;
  };

  const pause = (ms: number) => new Promise<void>((resolve) => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

  /** Until the stream ends. 'open' — it worked; 'failed' — it never did. */
  async function stream(): Promise<'open' | 'failed'> {
    const attempt = new AbortController();
    const abort = () => attempt.abort();
    signal.addEventListener('abort', abort);
    let ready = false;
    let watchdog = setTimeout(abort, READY_TIMEOUT_MS);
    const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(abort, SILENCE_MS); };
    try {
      for await (const frame of sse(`${root}/events`, attempt.signal, true)) {
        if (signal.aborted) break;
        if (ready) alive();
        if (!frame.data) continue; // a heartbeat
        let event: BookEvent;
        try { event = JSON.parse(frame.data) as BookEvent; } catch { continue; }
        if (event.type === 'ready') {
          ready = true;
          alive();
          compare(event.version);
        } else if (event.type === 'book_changed') {
          if (typeof event.version === 'number') known = Math.max(known ?? 0, event.version);
          if (event.client_id !== CLIENT_ID) changed();
        }
      }
    } catch { /* a refusal or a broken connection: the caller decides */ } finally {
      clearTimeout(watchdog);
      signal.removeEventListener('abort', abort);
      attempt.abort(); // an answer that is no longer read must not stay open
    }
    return ready ? 'open' : 'failed';
  }

  /** False — the server will not answer this client about this book. */
  async function poll(): Promise<boolean> {
    try {
      compare((await getJson<{ version?: number }>(`${root}/version`, { signal, timeoutMs: POLL_REQUEST_TIMEOUT_MS, quiet: true })).version);
    } catch (e) { return !isFinal(e); }
    return true;
  }

  void (async () => {
    while (!signal.aborted) {
      failures = await stream() === 'open' ? 0 : failures + 1;
      if (signal.aborted) return;
      if (failures >= 2 && !(await poll())) return;
      await pause(failures >= 2 ? POLL_MS : RECONNECT_MS);
    }
  })();

  return () => { clearTimeout(settle); stop.abort(); };
}
