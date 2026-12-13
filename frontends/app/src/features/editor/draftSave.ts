// Saving the editor draft (EDITOR_LAYOUT_V2.md §6.2): check the fields, then one
// request per target with the changed fields only, in a fixed order, then ONE
// re-read of the book. A field with a conflict or a mistake is held back, the
// rest goes. The result stays in `saveReport` for the screen.
//
// Who calls it: `autosave` — the triggers of §6.5 (hooks/useAutosave.ts,
// draftWiring.ts); `saveDraft` — Ctrl/Cmd+S, «Повторить», the question before
// another book. Never two at once: a call during a save waits for its end, and
// any number of such calls is ONE more save.
import { signal } from '@preact/signals';
import { getJson, patchJson } from '../../api/client';
import type { BookData, BookPage } from '../../api/models';
import { findPage } from '../../api/models';
import { patchPage } from '../../api/vbookApi';
import { t, tf } from '../../app/i18n';
import { bookResource, emitLocal } from '../../state/resourceInvalidations';
import { pageErrorText, pageFieldsDiff } from '../pages/pageFields';
import { dirtyNotice, errorText as heroErrorText, patchHero } from '../heroes/heroApi';
import { diffDraft, findHero, validateDraft as heroProblems } from '../heroes/heroModel';
import type { Hero, HeroDraftError } from '../heroes/heroModel';
import { NO_HERO_PREFIX } from '../heroes/sceneLooks';
import { TARGET_ORDER, fieldsToHero, fieldsToPage, findChapter, parseLookPatchKey, parseTarget, serverFields } from './draftFields';
import type { TargetKind } from './draftFields';
import {
  beginSend, commitSend, draftBook, draftBookId, draftEntries, failSend, hasConflict, ifRev, isGone, learnRev, markBookStale, markRevConflict,
  needsBook, promptLimit, reconcileDraft, revConflicts,
} from './draftStore';
import { isEditable } from './hooks/useKeyboard';
import { buildScenePatch } from './sceneSave';

export interface DraftIssue {
  key: string;
  field: string;
  message: string;
  /** The whole target is held back, not only this field. */
  whole?: boolean;
}
export interface SaveFailure { key: string; message: string }
export interface SaveReport {
  /** Targets saved / targets with something to send. */
  saved: number;
  total: number;
  /** Found before sending: these were held back. */
  issues: DraftIssue[];
  failures: SaveFailure[];
  /** The network failed: the rest was not sent. */
  network: boolean;
  /** What became stale («Изменение затронуло сцен: N»). */
  notices: string[];
}

export const saving = signal(false);
/** Resolves when no save is running. */
export const saveIdle = (): Promise<void> => new Promise((resolve) => {
  const stop = saving.subscribe((busy) => { if (!busy) { resolve(); queueMicrotask(() => stop()); } });
});
/** The last result worth showing; null — nothing to say. */
export const saveReport = signal<SaveReport | null>(null);
/** PATCHes applied so far: a GET /book started before one of them is old. */
let writes = 0;
export function bookWrites(): number { return writes; }

const emptyReport = (): SaveReport => ({ saved: 0, total: 0, issues: [], failures: [], network: false, notices: [] });
export const isClean = (r: SaveReport): boolean => !r.network && r.issues.length === 0 && r.failures.length === 0;

/** No answer at all (or a timeout) — as opposed to a refusal of the server. */
function isNetworkError(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return !status || status === 408;
}

function isRevConflict(e: unknown): boolean {
  const err = e as { status?: number; code?: string; body?: { error?: string; code?: string } } | null;
  return err?.status === 409 && (err.body?.error ?? err.body?.code ?? err.code) === 'rev_conflict';
}

const REV_CONFLICT_TEXT: Partial<Record<TargetKind, Parameters<typeof t>[0]>> = {
  unit: 'draft_rev_scene', scene: 'draft_rev_scene', page: 'draft_rev_page', location: 'draft_rev_location', hero: 'hero_rev_conflict',
};
/** «Сцену изменили в другом месте» — what a refused target says. */
export function revConflictText(key: string): string {
  return t(REV_CONFLICT_TEXT[parseTarget(key).kind] ?? 'draft_conflict_choose');
}

const HERO_PROBLEM_FIELD: Record<HeroDraftError, string> = {
  hero_err_name_required: 'name',
  hero_err_tokens_max: 'videoTokens',
  hero_err_aliases_max: 'aliases',
  hero_err_alias_is_name: 'aliases',
  hero_err_passport_has_looks: 'hasPassport',
};

type Changes = Record<string, string>;

/** §6.2 п.3 order; inside one kind — as the edits were made. */
function orderedKeys(only?: string): string[] {
  return Object.keys(draftEntries.value)
    .filter((key) => only === undefined || key === only)
    .map((key, i) => ({ key, i, rank: TARGET_ORDER.indexOf(parseTarget(key).kind) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.key);
}

const placeOf = (key: string, field: string): string => `${key}|${field}`;

/** `skip` — the place (`target|field`) that is being typed into. */
function changesOf(key: string, skip: string | null = null): Changes {
  return Object.fromEntries(Object.entries(draftEntries.value[key] ?? {})
    .filter(([f]) => placeOf(key, f) !== skip).map(([f, e]) => [f, e.value]));
}

/** Everything that must be settled before it is sent (§6.2 п.1, §6.3). */
export function findIssues(book: BookData, keys: readonly string[] = orderedKeys(), skip: string | null = null): DraftIssue[] {
  const out: DraftIssue[] = [];
  const limit = promptLimit.value;
  for (const key of keys) {
    const changes = changesOf(key, skip);
    const fields = Object.keys(changes);
    if (fields.length === 0) continue;
    const add = (field: string, message: string, whole = false) => out.push(whole ? { key, field, message, whole } : { key, field, message });
    if (isGone(key)) { add(fields[0], t('draft_gone'), true); continue; }
    if (revConflicts.value.has(key)) { add(fields[0], revConflictText(key), true); continue; }
    for (const f of fields) if (hasConflict(key, f)) add(f, t('draft_conflict_choose'));

    const p = parseTarget(key);
    if (p.kind === 'chapter' && changes.title !== undefined && changes.title.trim() === '') add('title', t('draft_chapter_title_required'));
    if (p.kind === 'unit' && limit !== undefined) {
      for (const f of ['image.prompt', 'video.action']) if ((changes[f]?.length ?? 0) > limit) add(f, tf('draft_prompt_too_long', changes[f].length, limit));
    }
    if (p.kind === 'scene') {
      for (const f of fields) {
        if (parseLookPatchKey(f)?.heroId.startsWith(NO_HERO_PREFIX) && changes[f].trim() !== '') add(f, t('draft_look_patch_no_hero'));
      }
    }
    if (p.kind === 'page') {
      const page = findPage(book, p.id)!;
      if ('error' in pageDiff(page, key, book, changes)) add('hold', t('page_hold_invalid'), changes.hold === undefined);
      if (limit !== undefined && (changes.prompt?.length ?? 0) > limit) add('prompt', tf('draft_prompt_too_long', changes.prompt.length, limit));
    }
    if (p.kind === 'hero') {
      const hero = findHero((book.heroes ?? []) as Hero[], p.id)!;
      for (const code of heroProblems(hero, fieldsToHero({ ...serverFields(book, key)!, ...changes }))) add(HERO_PROBLEM_FIELD[code], tf(code, 4, 64), true); // the rules tie the fields of a card together
    }
  }
  return out;
}

function pageDiff(page: BookPage, key: string, book: BookData, changes: Changes) {
  return pageFieldsDiff(page, fieldsToPage({ ...serverFields(book, key)!, ...changes }));
}

interface Saved { rev?: number }

/** The one request of a target; null — the edits mean the same to the server. */
function requestOf(bookId: string, book: BookData, key: string, changes: Changes): (() => Promise<string | null>) | null {
  const p = parseTarget(key);
  const root = `/book/${encodeURIComponent(bookId)}`;
  switch (p.kind) {
    case 'book': {
      const body = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.trim() === '' ? null : v]));
      return async () => { await patchJson(`${root}/metadata`, body); return null; };
    }
    case 'chapter':
    case 'scene':
    case 'unit': {
      const body = buildScenePatch(p.kind, changes, p.unitId || null);
      if (!body) return null;
      // The route of a chapter name goes through any of its scenes.
      const sceneId = p.kind === 'chapter' ? findChapter(book, p.chapterId)?.scenes?.find((s) => s.scene_id)?.scene_id : p.sceneId;
      return async () => {
        if (!sceneId) throw Object.assign(new Error(t('draft_chapter_no_scene')), { status: 400 });
        const res = await patchJson<Saved>(`${root}/scene/${encodeURIComponent(p.chapterId)}/${encodeURIComponent(sceneId)}`, { ...body, ...ifRev(key) });
        learnRev(bookId, key, res?.rev);
        return null;
      };
    }
    case 'location':
      return async () => {
        const res = await patchJson<Saved>(`${root}/locations/${encodeURIComponent(p.id)}`, { fields: changes, ...ifRev(key) });
        learnRev(bookId, key, res?.rev);
        return null;
      };
    case 'page': {
      const diff = pageDiff(findPage(book, p.id)!, key, book, changes);
      if ('error' in diff || Object.keys(diff).length === 0) return null;
      return async () => {
        const guard = ifRev(key);
        const res = await (guard.if_rev === undefined ? patchPage(bookId, p.id, diff) : patchPage(bookId, p.id, diff, guard));
        learnRev(bookId, key, res?.rev);
        return res?.dirty_scenes > 0 ? tf('page_saved_dirty', res.dirty_scenes) : null;
      };
    }
    case 'hero': {
      const hero = findHero((book.heroes ?? []) as Hero[], p.id)!;
      const fields = diffDraft(hero, fieldsToHero({ ...serverFields(book, key)!, ...changes }));
      if (Object.keys(fields).length === 0) return null;
      return async () => dirtyNotice(await patchHero(bookId, p.id, fields, hero.rev));
    }
    default: return null;
  }
}

function messageOf(key: string, e: unknown): string {
  const { kind } = parseTarget(key);
  if (isRevConflict(e)) return revConflictText(key);
  if (kind === 'hero') return heroErrorText(e);
  if (kind === 'page') return pageErrorText(e);
  return (e as Error)?.message || String(e);
}

const readBook = (bookId: string) => getJson<BookData>(`/book/${encodeURIComponent(bookId)}`);

async function run({ only, skip = null }: SaveOptions): Promise<SaveReport> {
  const report = emptyReport();
  const bookId = draftBookId.value;
  const waiting = () => orderedKeys(only).filter((key) => Object.keys(changesOf(key, skip)).length > 0);
  if (!bookId || waiting().length === 0) return report;

  if (needsBook()) {
    try {
      reconcileDraft(await readBook(bookId));
    } catch (e) {
      if (isNetworkError(e)) { report.network = true; report.total = waiting().length; }
      else report.failures.push({ key: 'book', message: (e as Error).message });
      return report;
    }
  }
  const book = draftBook.value!;
  const keys = waiting();
  report.issues = findIssues(book, keys, skip);
  const heldTargets = new Set(report.issues.filter((i) => i.whole).map((i) => i.key));
  const heldFields = new Set(report.issues.map((i) => placeOf(i.key, i.field)));

  // The snapshot of this save: what is typed from here on waits for the next one.
  const plan = keys.filter((key) => !heldTargets.has(key)).flatMap((key) => {
    const sent = Object.fromEntries(Object.entries(changesOf(key, skip)).filter(([f]) => !heldFields.has(placeOf(key, f))));
    return Object.keys(sent).length ? [{ key, sent, send: requestOf(bookId, book, key, sent) }] : [];
  });
  report.total = plan.filter((x) => x.send).length;
  const own = new Set<string>();
  let reread = false;
  for (const { key, sent, send } of plan) {
    if (!send) { commitSend(bookId, key, sent); continue; }
    beginSend(key, sent);
    try {
      const notice = await send();
      writes += 1;
      commitSend(bookId, key, sent);
      Object.keys(sent).forEach((f) => own.add(placeOf(key, f)));
      report.saved += 1;
      reread = true;
      if (notice) report.notices.push(notice);
    } catch (e) {
      failSend(key);
      if (isNetworkError(e)) { report.network = true; break; }
      if (isRevConflict(e)) {
        learnRev(bookId, key, (e as { body?: Saved }).body?.rev);
        markRevConflict(key);
        reread = true;
      }
      report.failures.push({ key, message: messageOf(key, e) });
    }
  }

  if (report.network) {
    // The server may have applied the request that got no answer: the next save
    // starts with a re-read, and what is there already leaves the draft.
    markBookStale();
    if (report.saved > 0) emitLocal(bookResource(bookId));
  } else if (reread) {
    // The edits are saved whatever this read answers.
    markBookStale();
    const fresh = await readBook(bookId).catch(() => null);
    if (fresh && draftBookId.value === bookId) reconcileDraft(fresh, own);
    if (report.saved > 0) emitLocal(bookResource(bookId));
  }
  return report;
}

interface SaveOptions {
  /** One target. */
  only?: string;
  /** A place left for later: it is being typed into. */
  skip?: string | null;
}

let running: Promise<SaveReport> | null = null;
/** The one save waiting for the end of the running one; `all` — with the field being typed. */
let queued: { all: boolean; promise: Promise<SaveReport> } | null = null;

function start(options: SaveOptions): Promise<SaveReport> {
  saving.value = true;
  running = run(options).then((r) => {
    saveReport.value = isClean(r) && r.notices.length === 0 ? null : r;
    return r;
  }).finally(() => { saving.value = false; running = null; });
  return running;
}

function request(all: boolean, only?: string): Promise<SaveReport> {
  if (!running) return start({ only, skip: all ? null : typingPlace() });
  if (queued) { queued.all ||= all; return queued.promise; }
  const bookId = draftBookId.value;
  const promise = running.then((last): SaveReport | Promise<SaveReport> => {
    const skip = queued?.all ? null : typingPlace();
    queued = null;
    // Saved by the running one, or another book was opened meanwhile.
    if (draftBookId.value !== bookId || !hasUnsaved(skip)) return last;
    return start({ skip });
  });
  queued = { all, promise };
  return promise;
}

/** Save the draft; `only` — one target («Оставить моё» after a refusal). */
export function saveDraft(only?: string): Promise<SaveReport> {
  return request(true, only);
}

/** The text field with the focus (§6.5: it is not sent while it is typed into). */
function typingPlace(): string | null {
  const el = document.activeElement;
  if (!document.hasFocus() || !isEditable(el)) return null;
  return (el as HTMLElement).dataset.draftKey ?? null;
}

function hasUnsaved(skip: string | null): boolean {
  return orderedKeys().some((key) => Object.keys(changesOf(key, skip)).length > 0);
}

let triggered = false;

/**
 * A trigger of §6.5: everything but the field that still has the focus. Not at
 * once: a field can lose the focus, and the editor can go away, in the middle of
 * a render, where the signals of a save must not change.
 */
export function autosave(): void {
  if (triggered) return;
  triggered = true;
  queueMicrotask(() => {
    triggered = false;
    if (running || hasUnsaved(typingPlace())) void request(false);
  });
}
