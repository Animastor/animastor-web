// Targets and fields of the editor draft (EDITOR_LAYOUT_V2.md §6.1): how a
// target key is spelled and what the server currently holds for its fields.
// Pure: everything is read from GET /book. All values are form strings; a flag
// is '1' / ''.
import { findPage } from '../../api/models';
import type { BookChapter, BookData, BookLocation, BookScene, BookUnit } from '../../api/models';
import { pageDraftOf } from '../pages/pageFields';
import type { PageDraft } from '../pages/pageFields';
import { draftFromHero, findHero } from '../heroes/heroModel';
import type { Hero, HeroDraft } from '../heroes/heroModel';
import { LOOK_PATCH_FIELDS, lookPatchText } from '../heroes/sceneLooks';
import { LOOK_PATCH_PREFIX, SCENE_FIELD_KEYS, UNIT_FIELD_KEYS } from './sceneSave';

export type TargetKind = 'book' | 'chapter' | 'unit' | 'scene' | 'page' | 'location' | 'hero';
/** §6.2 п.3: units before the scene — a unit `text` rebuilds audio.full_text,
 *  so a manual full_text has to arrive after it. */
export const TARGET_ORDER: readonly TargetKind[] = ['book', 'chapter', 'unit', 'scene', 'page', 'location', 'hero'];

export const targets = {
  book: 'book',
  chapter: (ch: string) => `chapter:${ch}`,
  scene: (ch: string, sc: string) => `scene:${ch}/${sc}`,
  unit: (ch: string, sc: string, unit: string) => `unit:${ch}/${sc}/${unit}`,
  page: (id: string) => `page:${id}`,
  location: (id: string) => `location:${id}`,
  hero: (id: string) => `hero:${id}`,
} as const;

export interface ParsedTarget {
  kind: TargetKind;
  /** Page / location / hero id. */
  id: string;
  chapterId: string;
  sceneId: string;
  unitId: string;
}

export function parseTarget(key: string): ParsedTarget {
  const colon = key.indexOf(':');
  const kind = (colon < 0 ? key : key.slice(0, colon)) as TargetKind;
  const rest = colon < 0 ? '' : key.slice(colon + 1);
  const structural = kind === 'chapter' || kind === 'scene' || kind === 'unit';
  const [chapterId = '', sceneId = '', unitId = ''] = structural ? rest.split('/') : [];
  return { kind, id: structural ? '' : rest, chapterId, sceneId, unitId };
}

export const LOCATION_ENV_KEYS = ['time', 'season', 'lighting', 'weather', 'mood', 'atmosphere'] as const;

export function bookLocations(book: BookData | null | undefined): Record<string, BookLocation> {
  return (book?.locations ?? book?.bible?.locations ?? {}) as Record<string, BookLocation>;
}

export function findChapter(book: BookData | null | undefined, ch: string): BookChapter | null {
  return book?.chapters?.find((c) => c.chapter_id === ch) ?? null;
}
export function findScene(book: BookData | null | undefined, ch: string, sc: string): BookScene | null {
  return findChapter(book, ch)?.scenes?.find((s) => s.scene_id === sc) ?? null;
}

// ── readField / readUnitField ports (EditFragment) ──
export function readField(sc: BookScene, key: string): string {
  const env = sc.location?.environment;
  switch (key) {
    case 'scene_title': return sc.scene_title ?? '';
    case 'type': return sc.type ?? '';
    case 'style': return sc.style ?? '';
    case 'location.id': return sc.location?.id ?? '';
    case 'env.time': return env?.time ?? '';
    case 'env.lighting': return env?.lighting ?? '';
    case 'env.weather': return env?.weather ?? '';
    case 'env.mood': return env?.mood ?? '';
    case 'env.atmosphere': return env?.atmosphere ?? '';
    case 'env.country': return env?.country ?? '';
    case 'env.epoch': return env?.epoch ?? '';
    case 'participants': return sc.participants?.join(', ') ?? '';
    case 'audio.voice': return sc.audio?.voice ?? '';
    case 'audio.full_text': return sc.audio?.full_text ?? '';
    default: return '';
  }
}

export function readUnitField(u: BookUnit, key: string): string {
  switch (key) {
    case 'text': return u.text ?? '';
    case 'audio.speaker': return u.audio?.speaker ?? '';
    case 'audio.text': return u.audio?.text ?? '';
    case 'image.shot': return u.image?.shot ?? '';
    case 'image.prompt': return u.image?.prompt ?? '';
    case 'image.negative': return u.image?.negative ?? '';
    case 'video.action': return u.video?.action ?? '';
    default: return '';
  }
}

/** `look_patch.<hero>.<field>` → its parts; null — another key. */
export function parseLookPatchKey(key: string): { heroId: string; field: string } | null {
  if (!key.startsWith(LOOK_PATCH_PREFIX)) return null;
  const dot = key.lastIndexOf('.');
  return { heroId: key.slice(LOOK_PATCH_PREFIX.length, dot), field: key.slice(dot + 1) };
}

type Fields = Record<string, string>;
const flag = (v: boolean): string => (v ? '1' : '');

export function pageToFields(d: PageDraft): Fields {
  return { ...d, noAudio: flag(d.noAudio) };
}
export function fieldsToPage(f: Fields): PageDraft {
  return { ...(f as unknown as PageDraft), noAudio: f.noAudio === '1' };
}
export function heroToFields(h: Hero): Fields {
  const d = draftFromHero(h);
  return { ...d, hasPassport: flag(d.hasPassport), hasVoice: flag(d.hasVoice) };
}
export function fieldsToHero(f: Fields): HeroDraft {
  return { ...(f as unknown as HeroDraft), hasPassport: f.hasPassport === '1', hasVoice: f.hasVoice === '1' };
}
/** Fields edited with a switch, not typed. */
export const FLAG_FIELDS: ReadonlySet<string> = new Set(['noAudio', 'hasPassport', 'hasVoice']);

/** The target whose `rev` guards an edit: a unit is guarded by its scene; null — no rev of ours. */
export function revTarget(key: string): string | null {
  const p = parseTarget(key);
  if (p.kind === 'unit') return targets.scene(p.chapterId, p.sceneId);
  return p.kind === 'scene' || p.kind === 'page' || p.kind === 'location' ? key : null;
}

/** `rev` of a `revTarget` in GET /book; undefined — an older backend. */
export function bookRev(book: BookData, revKey: string): number | undefined {
  const p = parseTarget(revKey);
  if (p.kind === 'scene') return findScene(book, p.chapterId, p.sceneId)?.rev;
  return p.kind === 'page' ? findPage(book, p.id)?.rev : bookLocations(book)[p.id]?.rev;
}

/**
 * What the server holds for a target; null — there is no such target any more.
 * A field absent from the record is empty on the server.
 */
export function serverFields(book: BookData, key: string): Fields | null {
  const p = parseTarget(key);
  switch (p.kind) {
    case 'book': {
      const b = book.book;
      const w = book.bible;
      return {
        title: b?.title ?? '', author: b?.author ?? '', language: b?.language ?? '',
        country: w?.country ?? '', epoch: w?.epoch ?? '',
        render_style: w?.render_rules?.style ?? '', lighting_default: w?.render_rules?.lighting_default ?? '',
        narration_voice: b?.defaults?.narration_voice ?? '',
      };
    }
    case 'chapter': {
      const ch = findChapter(book, p.chapterId);
      return ch && { title: ch.title ?? '' };
    }
    case 'scene': {
      const sc = findScene(book, p.chapterId, p.sceneId);
      if (!sc) return null;
      const out: Fields = {};
      for (const k of [...SCENE_FIELD_KEYS, 'audio.voice', 'audio.full_text']) out[k] = readField(sc, k);
      for (const [heroId, patch] of Object.entries(sc.look_patch ?? {})) {
        for (const f of LOOK_PATCH_FIELDS) {
          out[`${LOOK_PATCH_PREFIX}${heroId}.${f}`] = lookPatchText((patch as Record<string, string | string[] | null> | null)?.[f]);
        }
      }
      return out;
    }
    case 'unit': {
      const u = findScene(book, p.chapterId, p.sceneId)?.units?.find((x) => x.id === p.unitId);
      return u ? Object.fromEntries(UNIT_FIELD_KEYS.map((k) => [k, readUnitField(u, k)])) : null;
    }
    case 'page': {
      const page = findPage(book, p.id);
      return page ? pageToFields(pageDraftOf(page)) : null;
    }
    case 'location': {
      const loc = bookLocations(book)[p.id];
      if (!loc) return null;
      const out: Fields = { name: loc.name ?? '', description: loc.description ?? '' };
      for (const k of LOCATION_ENV_KEYS) out[`environment.${k}`] = loc.environment?.[k] ?? '';
      return out;
    }
    case 'hero': {
      const hero = findHero((book.heroes ?? []) as Hero[], p.id);
      return hero && heroToFields(hero);
    }
    default: return null;
  }
}
