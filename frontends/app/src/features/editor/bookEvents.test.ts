// Following the changes of a book made elsewhere (EDITOR_LAYOUT_V2.md §6.3):
// the stream, its breaks, the polling fallback and an older backend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_ID } from '../../api/client';
import { POLL_MS, READY_TIMEOUT_MS, RECONNECT_MS, SETTLE_MS, SILENCE_MS, followBook } from './bookEvents';

/** One answer of GET /events, fed by the test. */
interface Stream { send: (event: unknown) => void; ping: () => void; close: () => void; cancelled: boolean }
let streams: Stream[];
let urls: string[];
/** What the server does with the next requests. */
let server: { events: number | 'silent'; version: number; versionStatus: number };

function openStream(signal: AbortSignal): Response {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const raw = (text: string) => controller.enqueue(new TextEncoder().encode(text));
  const s: Stream = {
    send: (event) => raw(`data: ${JSON.stringify(event)}\n\n`), ping: () => raw(': ping\n\n'),
    close: () => controller.close(), cancelled: false,
  };
  signal.addEventListener('abort', () => { s.cancelled = true; try { controller.error(new DOMException('aborted', 'AbortError')); } catch { /* closed */ } });
  streams.push(s);
  raw('retry: 3000\n\n');
  if (server.events !== 'silent') s.send({ type: 'ready', version: server.version });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const asked = (what: string) => urls.filter((u) => u.endsWith(what)).length;
const foreign = vi.fn();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  foreign.mockClear();
  streams = []; urls = [];
  server = { events: 200, version: 10, versionStatus: 200 };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    urls.push(url);
    if (url.endsWith('/version')) return new Response(JSON.stringify({ version: server.version }), { status: server.versionStatus });
    if (server.events !== 200 && server.events !== 'silent') return new Response('{}', { status: server.events });
    return openStream(init.signal!);
  }));
  stop = () => {};
});
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const start = async () => { stop = followBook('b1', foreign); await tick(); };

describe('followBook', () => {
  it('an edit of another client → one re-read, a burst of edits too', async () => {
    await start();
    expect(urls).toEqual(['/api/v1/book/b1/events']);
    for (const version of [11, 12, 13]) streams[0].send({ type: 'book_changed', version, client_id: 'web-other' });
    streams[0].send({ type: 'book_changed', version: 14 }); // an import, the generation: nobody's
    await tick(SETTLE_MS);
    expect(foreign).toHaveBeenCalledTimes(1);
  });

  it('our own edit → nothing, and its version is not a missed change after a reconnect', async () => {
    await start();
    streams[0].send({ type: 'book_changed', version: 11, client_id: CLIENT_ID });
    await tick(SETTLE_MS);
    server.version = 11;
    streams[0].close();
    await tick(RECONNECT_MS + SETTLE_MS);
    expect(streams).toHaveLength(2);
    expect(foreign).not.toHaveBeenCalled();
  });

  it('a broken stream → again after a pause; what changed meanwhile is noticed', async () => {
    await start();
    server.version = 12;
    streams[0].close();
    await tick(RECONNECT_MS - 1);
    expect(streams).toHaveLength(1);
    await tick(1 + SETTLE_MS);
    expect(streams).toHaveLength(2);
    expect(foreign).toHaveBeenCalledTimes(1);
    streams[1].send({ type: 'book_changed', version: 13, client_id: 'web-other' });
    await tick(SETTLE_MS);
    expect(foreign).toHaveBeenCalledTimes(2);
    expect(asked('/version')).toBe(0);
  });

  it('a stream silent for a minute is dropped; heartbeats keep it', async () => {
    await start();
    for (let i = 0; i < 4; i++) { await tick(25_000); streams[0].ping(); await tick(); }
    expect(streams[0].cancelled).toBe(false);
    await tick(SILENCE_MS + RECONNECT_MS);
    expect(streams[0].cancelled).toBe(true);
    expect(streams).toHaveLength(2);
  });

  it('no stream (an error of the server) → the version every 30 s; the stream is taken back when it works', async () => {
    server.events = 503;
    await start();
    expect(asked('/version')).toBe(0);
    await tick(RECONNECT_MS);
    expect([asked('/events'), asked('/version')]).toEqual([2, 1]);
    await tick(SETTLE_MS);
    expect(foreign).toHaveBeenCalledTimes(1); // learned late: the book may have changed since it was read
    await tick(POLL_MS);
    expect(asked('/version')).toBe(2);
    expect(foreign).toHaveBeenCalledTimes(1);
    server.version = 11;
    await tick(POLL_MS);
    expect(foreign).toHaveBeenCalledTimes(2);
    server.events = 200;
    await tick(POLL_MS);
    expect(streams).toHaveLength(1);
    const polls = asked('/version');
    await tick(25_000); streams[0].ping(); await tick(POLL_MS);
    expect(asked('/version')).toBe(polls);
  });

  it('a stream held back by a proxy (no `ready`) counts as no stream', async () => {
    server.events = 'silent';
    await start();
    await tick(READY_TIMEOUT_MS + RECONNECT_MS + READY_TIMEOUT_MS);
    expect(streams.map((s) => s.cancelled)).toEqual([true, true]);
    expect(asked('/version')).toBe(1);
  });

  it('a failed poll (the network, 503) does not end the polling', async () => {
    server.events = 503; server.versionStatus = 503;
    await start();
    await tick(RECONNECT_MS + POLL_MS);
    expect(asked('/version')).toBe(2);
  });

  it.each([404, 401, 403])('the server has neither (%i: an older backend, no right) → silence', async (status) => {
    server.events = status; server.versionStatus = status;
    await start();
    await tick(RECONNECT_MS);
    const before = urls.length;
    await tick(POLL_MS * 10);
    expect(asked('/version')).toBe(1);
    expect(urls).toHaveLength(before);
    expect(foreign).not.toHaveBeenCalled();
  });

  it('stop closes the stream, cancels a pending re-read and starts nothing', async () => {
    await start();
    streams[0].send({ type: 'book_changed', version: 11, client_id: 'web-other' });
    await tick();
    stop();
    await tick(POLL_MS * 2);
    expect(streams[0].cancelled).toBe(true);
    expect(urls).toHaveLength(1);
    expect(foreign).not.toHaveBeenCalled();
  });
});
