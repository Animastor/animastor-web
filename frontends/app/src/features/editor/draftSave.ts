// «Сохранить» of the editor (EDITOR_LAYOUT_V2.md §6.2): check everything, then
// one request per target with the changed fields only, in a fixed order, then
// ONE re-read of the book. The result stays in `saveReport` for the screen.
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
import {
  beginSend, commitSend, draftBook, draftBookId, draftEntries, failSend, hasConflict, isGone, markBookStale, markRevConflict,
  needsBook, promptLimit, reconcileDraft, revConflicts,
} from './draftStore';
import { buildScenePatch } from './sceneSave';

export interface DraftIssue { key: string; field: string; message: string }
export interface SaveFailure { key: string; message: string }
export interface SaveReport {
  /** Targets saved / targets with something to send. */
  saved: number;
  total: number;
  /** Found before sending: nothing was sent. */
  issues: DraftIssue[];
  failures: SaveFailure[];
  /** The network failed: the rest was not sent. */
  network: boolean;
  /** What became stale («Изменение затронуло сцен: N»). */
  notices: string[];
}

export const saving = signal(false);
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

function changesOf(key: string): Changes {
  return Object.fromEntries(Object.entries(draftEntries.value[key] ?? {}).map(([f, e]) => [f, e.value]));
}

/** Everything that must be fixed before anything is sent (§6.2 п.1, §6.3). */
export function findIssues(book: BookData, keys: readonly string[] = orderedKeys()): DraftIssue[] {
  const out: DraftIssue[] = [];
  const limit = promptLimit.value;
  for (const key of keys) {
    const changes = changesOf(key);
    const fields = Object.keys(changes);
    const add = (field: string, message: string) => out.push({ key, field, message });
    if (isGone(key)) { add(fields[0], t('draft_gone')); continue; }
    if (revConflicts.value.has(key)) { add(fields[0], t('hero_rev_conflict')); continue; }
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
      if ('error' in pageDiff(page, key, book, changes)) add('hold', t('page_hold_invalid'));
      if (limit !== undefined && (changes.prompt?.length ?? 0) > limit) add('prompt', tf('draft_prompt_too_long', changes.prompt.length, limit));
    }
    if (p.kind === 'hero') {
      const hero = findHero((book.heroes ?? []) as Hero[], p.id)!;
      for (const code of heroProblems(hero, fieldsToHero({ ...serverFields(book, key)!, ...changes }))) add(HERO_PROBLEM_FIELD[code], tf(code, 4, 64));
    }
  }
  return out;
}

function pageDiff(page: BookPage, key: string, book: BookData, changes: Changes) {
  return pageFieldsDiff(page, fieldsToPage({ ...serverFields(book, key)!, ...changes }));
}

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
        await patchJson(`${root}/scene/${encodeURIComponent(p.chapterId)}/${encodeURIComponent(sceneId)}`, body);
        return null;
      };
    }
    case 'location':
      return async () => { await patchJson(`${root}/locations/${encodeURIComponent(p.id)}`, { fields: changes }); return null; };
    case 'page': {
      const diff = pageDiff(findPage(book, p.id)!, key, book, changes);
      if ('error' in diff || Object.keys(diff).length === 0) return null;
      return async () => {
        const res = await patchPage(bookId, p.id, diff);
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
  if (kind === 'hero') return heroErrorText(e);
  if (kind === 'page') return pageErrorText(e);
  return (e as Error)?.message || String(e);
}

const readBook = (bookId: string) => getJson<BookData>(`/book/${encodeURIComponent(bookId)}`);

async function run(only: string | undefined): Promise<SaveReport> {
  const report = emptyReport();
  const bookId = draftBookId.value;
  if (!bookId || orderedKeys(only).length === 0) return report;

  if (needsBook()) {
    try {
      reconcileDraft(await readBook(bookId));
    } catch (e) {
      if (isNetworkError(e)) report.network = true;
      else report.failures.push({ key: 'book', message: (e as Error).message });
      return report;
    }
  }
  const book = draftBook.value!;
  const keys = orderedKeys(only);
  report.issues = findIssues(book, keys);
  if (report.issues.length) return report;

  // The snapshot of this save: what is typed from here on waits for the next one.
  const plan = keys.map((key) => {
    const sent = changesOf(key);
    return { key, sent, send: requestOf(bookId, book, key, sent) };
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
      Object.keys(sent).forEach((f) => own.add(`${key}|${f}`));
      report.saved += 1;
      reread = true;
      if (notice) report.notices.push(notice);
    } catch (e) {
      failSend(key);
      if (isNetworkError(e)) { report.network = true; break; }
      if (isRevConflict(e)) { markRevConflict(key); reread = true; }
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

let running: Promise<SaveReport> | null = null;

/** Save the draft; `only` — one target («Оставить моё» of a hero). */
export function saveDraft(only?: string): Promise<SaveReport> {
  if (running) return running;
  saving.value = true;
  saveReport.value = null;
  running = run(only).then((r) => {
    saveReport.value = isClean(r) && r.notices.length === 0 ? null : r;
    return r;
  }).finally(() => { saving.value = false; running = null; });
  return running;
}
