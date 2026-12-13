// The one draft of the editor (EDITOR_LAYOUT_V2.md §6): what the person typed
// and has not saved yet, for the whole open book.
//
//   key = target + field;  entry = typed value + the server value it started from
//
//  - typed back to the server value → the entry leaves the draft;
//  - an untouched field is not here at all and follows the server;
//  - the server value under an entry changed (`server` is set) → a conflict the
//    person resolves; the typed text is never overwritten silently (§6.3).
//
// It lives outside the screens: units, places, the hero card, other routes and a
// shell change (desktop ↔ mobile) do not touch it. Kept in localStorage by
// book_id (решение П4); when the storage fails it works from memory.
import { computed, signal } from '@preact/signals';
import type { BookData } from '../../api/models';
import { bookRev, revTarget, serverFields } from './draftFields';

export interface DraftEntry {
  value: string;
  base: string;
  /** Another value appeared on the server after `base` was read. */
  server?: string;
}
export type DraftEntries = Readonly<Record<string, Readonly<Record<string, DraftEntry>>>>;

/** Book whose draft is loaded; '' — no book. */
export const draftBookId = signal('');
export const draftEntries = signal<DraftEntries>({});
/** The canonical book the draft was last compared with. */
export const draftBook = signal<BookData | null>(null);
/** Targets refused with 409 rev_conflict and not resolved yet. */
export const revConflicts = signal<ReadonlySet<string>>(new Set());
/** Number of changed fields — «Не сохранено: N». */
export const draftCount = computed(() =>
  Object.values(draftEntries.value).reduce((n, fields) => n + Object.keys(fields).length, 0));
/** Frame-prompt limit of GET /config (undefined — not known, the server decides). */
export const promptLimit = signal<number | undefined>(undefined);

// Saved values the book on screen does not show yet: between a PATCH and the
// re-read (or after a failed re-read) the field must not jump back.
let overlay: Record<string, Record<string, string>> = {};
// Values of the request being sent. A field typed back to its old value
// meanwhile is still a change: the server is about to hold the sent one.
let inflight: { key: string; sent: Record<string, string> } | null = null;
let stale = false;
// `rev` the server named last, by revTarget: the answers of a save come before
// the re-read, and the next request of the same scene must already carry it.
let revs: Record<string, number> = {};

const isSending = (key: string, field: string): boolean => inflight?.key === key && field in inflight.sent;

// ── localStorage ─────────────────────────────────────────────────────────

const STORE_PREFIX = 'animastor_editor_draft:';

function readStored(bookId: string): DraftEntries {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + bookId);
    const parsed = raw ? JSON.parse(raw) as { v?: number; entries?: unknown } : null;
    if (parsed?.v !== 1 || !parsed.entries || typeof parsed.entries !== 'object') return {};
    const out: Record<string, Record<string, DraftEntry>> = {};
    for (const [key, fields] of Object.entries(parsed.entries as Record<string, Record<string, DraftEntry> | null>)) {
      const good = Object.entries(fields ?? {}).filter(([, e]) => typeof e?.value === 'string' && typeof e.base === 'string');
      if (good.length) out[key] = Object.fromEntries(good.map(([f, e]) => [f, { value: e.value, base: e.base }]));
    }
    return out;
  } catch { return {}; }
}

function writeStored(bookId: string, entries: DraftEntries): void {
  if (!bookId) return;
  const key = STORE_PREFIX + bookId;
  try {
    if (Object.keys(entries).length) localStorage.setItem(key, JSON.stringify({ v: 1, entries }));
    else localStorage.removeItem(key);
  } catch {
    // Full or forbidden: an old copy must not come back instead of this draft.
    try { localStorage.removeItem(key); } catch { /* memory only */ }
  }
}

/** Forget the stored draft of a book (it was deleted). */
export function forgetStoredDraft(bookId: string): void {
  if (bookId === draftBookId.value) clearDraft();
  else writeStored(bookId, {});
}

// ── Changes ──────────────────────────────────────────────────────────────

function withField(entries: DraftEntries, key: string, field: string, entry: DraftEntry | null): DraftEntries {
  const fields = { ...entries[key] };
  if (entry) fields[field] = entry;
  else delete fields[field];
  const next = { ...entries };
  if (Object.keys(fields).length) next[key] = fields;
  else delete next[key];
  return next;
}

function commit(next: DraftEntries): void {
  draftEntries.value = next;
  writeStored(draftBookId.value, next);
  // A conflict of a target without edits is nobody's question any more.
  const left = [...revConflicts.value].filter((key) => next[key]);
  if (left.length !== revConflicts.value.size) revConflicts.value = new Set(left);
}

/** Load the draft of a book (the same book — no-op). */
export function activateDraft(bookId: string): void {
  if (bookId === draftBookId.value) return;
  overlay = {};
  revs = {};
  stale = false;
  draftBookId.value = bookId;
  draftBook.value = null;
  revConflicts.value = new Set();
  draftEntries.value = bookId ? readStored(bookId) : {};
}

/** «Не сохранять»: drop every edit of the open book. */
export function clearDraft(): void {
  commit({});
}

export function entryOf(key: string, field: string): DraftEntry | null {
  return draftEntries.value[key]?.[field] ?? null;
}

/** What a field shows: the typed text, else the saved one, else the server's. */
export function fieldValue(key: string, field: string, server: string): string {
  return entryOf(key, field)?.value ?? overlay[key]?.[field] ?? server;
}

/** Every field of a target as the form shows it. */
export function formOf(key: string, server: Record<string, string>): Record<string, string> {
  const out = { ...server, ...overlay[key] };
  for (const [field, e] of Object.entries(draftEntries.value[key] ?? {})) out[field] = e.value;
  return out;
}

export function setField(key: string, field: string, value: string, server: string): void {
  const was = entryOf(key, field);
  const base = was?.base ?? overlay[key]?.[field] ?? server;
  const back = was?.server === undefined ? value === base : value === was.server;
  commit(withField(draftEntries.value, key, field, back && !isSending(key, field) ? null : { ...was, value, base }));
}

/** Drop the edits of deleted targets. */
export function dropTargets(match: (key: string) => boolean): void {
  commit(Object.fromEntries(Object.entries(draftEntries.value).filter(([key]) => !match(key))));
}

export function countTargets(match: (key: string) => boolean): number {
  return Object.entries(draftEntries.value).reduce((n, [key, fields]) => n + (match(key) ? Object.keys(fields).length : 0), 0);
}

// ── Server copy ──────────────────────────────────────────────────────────

/** The book may have changed since `draftBook` was read: re-read before sending. */
export function markBookStale(): void { stale = true; }
export function needsBook(): boolean { return stale || draftBook.value === null; }

/**
 * A fresh GET /book: typed text stays, an entry equal to the server leaves,
 * an entry whose start value changed becomes a conflict. `own` — fields this
 * client has just saved: the server may have normalised them, that is not a
 * conflict. Entries of a vanished target stay until the person removes them.
 */
export function reconcileDraft(fresh: BookData, own: ReadonlySet<string> = new Set()): void {
  overlay = {};
  stale = false;
  draftBook.value = fresh;
  let next = draftEntries.value;
  for (const [key, fields] of Object.entries(next)) {
    const server = serverFields(fresh, key);
    if (!server) continue;
    for (const [field, e] of Object.entries(fields)) {
      if (isSending(key, field)) continue; // commitSend / failSend settles it
      const now = server[field] ?? '';
      if (now === e.value) next = withField(next, key, field, null);
      else if (now === e.base || own.has(`${key}|${field}`)) next = withField(next, key, field, { value: e.value, base: now });
      else next = withField(next, key, field, { value: e.value, base: e.base, server: now });
    }
  }
  if (next !== draftEntries.value) commit(next);
}

/** True when the target of an edit does not exist on the server any more. */
export function isGone(key: string): boolean {
  const book = draftBook.value;
  return book !== null && serverFields(book, key) === null;
}

export function hasConflict(key: string, field: string): boolean {
  return entryOf(key, field)?.server !== undefined;
}

function dropRevConflict(key: string): void {
  if (revConflicts.value.has(key)) revConflicts.value = new Set([...revConflicts.value].filter((k) => k !== key));
}
/**
 * The answer about the last conflicting field answers the refusal of its target
 * too: the other fields stand on the values the server still holds.
 */
function settleRev(key: string, next: DraftEntries): void {
  if (!Object.values(next[key] ?? {}).some((e) => e.server !== undefined)) dropRevConflict(key);
}

/** «Взять с сервера» — one field, or every field of the target. */
export function takeServer(key: string, field?: string): void {
  if (field !== undefined) {
    const next = withField(draftEntries.value, key, field, null);
    settleRev(key, next);
    commit(next);
  } else dropTargets((k) => k === key);
}

/** «Оставить моё»: the typed text now stands on the fresh server value. */
export function keepMine(key: string, field?: string): void {
  let next = draftEntries.value;
  for (const [f, e] of Object.entries(next[key] ?? {})) {
    if ((field === undefined || f === field) && e.server !== undefined) next = withField(next, key, f, { value: e.value, base: e.server });
  }
  if (field === undefined) dropRevConflict(key);
  else settleRev(key, next);
  commit(next);
}

export function markRevConflict(key: string): void {
  revConflicts.value = new Set([...revConflicts.value, key]);
}

/**
 * `if_rev` of a request (§6.3): the rev the edits of the target stand on — that
 * of the book they were compared with, or a newer one from an answer. Nothing
 * for other targets and for a backend without `rev`.
 */
export function ifRev(key: string): { if_rev?: number } {
  const revKey = revTarget(key);
  const read = revKey && draftBook.value ? bookRev(draftBook.value, revKey) : undefined;
  return read === undefined ? {} : { if_rev: Math.max(read, revs[revKey!] ?? 0) };
}

/** The rev in an answer, of a success or of a refusal. */
export function learnRev(bookId: string, key: string, rev: unknown): void {
  const revKey = revTarget(key);
  if (revKey && typeof rev === 'number' && bookId === draftBookId.value) revs = { ...revs, [revKey]: rev };
}

// ── Saving (draftSave.ts) ────────────────────────────────────────────────

export function beginSend(key: string, sent: Record<string, string>): void {
  inflight = { key, sent };
}

/** The request failed: the edits stay, a field typed back meanwhile leaves. */
export function failSend(key: string): void {
  inflight = null;
  let next = draftEntries.value;
  for (const [f, e] of Object.entries(next[key] ?? {})) {
    if (e.value === e.base && e.server === undefined) next = withField(next, key, f, null);
  }
  if (next !== draftEntries.value) commit(next);
}

/** The server holds `sent` now; what was typed during the request stays. */
export function commitSend(bookId: string, key: string, sent: Record<string, string>): void {
  inflight = null;
  const open = bookId === draftBookId.value;
  let next = open ? draftEntries.value : readStored(bookId);
  for (const [field, value] of Object.entries(sent)) {
    const e = next[key]?.[field];
    if (e) next = withField(next, key, field, e.value === value ? null : { value: e.value, base: value });
  }
  if (!open) { writeStored(bookId, next); return; }
  overlay = { ...overlay, [key]: { ...overlay[key], ...sent } };
  commit(next);
}
