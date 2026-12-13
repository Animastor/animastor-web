// Human names of draft targets and fields («Не сохранено» list, save results).
import { findPage } from '../../api/models';
import type { BookData } from '../../api/models';
import { t } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import type { Hero } from '../heroes/heroModel';
import { findHero } from '../heroes/heroModel';
import { NO_HERO_PREFIX } from '../heroes/sceneLooks';
import { bookLocations, findChapter, findScene, parseLookPatchKey, parseTarget } from './draftFields';

const FIELD_KEYS: Readonly<Record<string, StrKey>> = {
  // scene and unit
  type: 'field_type', text: 'field_text', scene_title: 'field_scene_title', style: 'field_style', participants: 'field_participants',
  'audio.speaker': 'field_speaker', 'audio.text': 'field_audio_text',
  'image.shot': 'field_shot', 'image.prompt': 'field_prompt', 'image.negative': 'field_negative', 'video.action': 'field_action',
  'env.time': 'field_time', 'env.lighting': 'field_lighting', 'env.weather': 'field_weather', 'env.mood': 'field_mood',
  'env.atmosphere': 'field_atmosphere', 'env.country': 'field_country', 'env.epoch': 'field_epoch',
  'audio.voice': 'field_voice', 'audio.full_text': 'field_full_text',
  // look patch
  appearance: 'field_appearance', clothes: 'field_clothes', video_tokens: 'field_video_tokens',
  // book
  title: 'field_title', author: 'field_author', language: 'field_language', country: 'field_country', epoch: 'field_epoch',
  render_style: 'field_render_style', lighting_default: 'field_lighting_default', narration_voice: 'field_narrator_instruction',
  // location
  name: 'field_name', description: 'field_description',
  'environment.time': 'field_time', 'environment.season': 'field_season', 'environment.lighting': 'field_lighting',
  'environment.weather': 'field_weather', 'environment.mood': 'field_mood', 'environment.atmosphere': 'field_atmosphere',
};
const PAGE_FIELD_KEYS: Readonly<Record<string, StrKey>> = {
  text: 'page_field_text', audioText: 'page_field_audio_text', voice: 'page_field_voice', style: 'page_field_style',
  prompt: 'page_field_prompt', hold: 'page_field_hold', noAudio: 'page_no_audio',
};
const HERO_FIELD_KEYS: Readonly<Record<string, StrKey>> = {
  name: 'hero_field_name', role: 'hero_field_role', aliases: 'hero_field_aliases', notes: 'hero_field_notes',
  hasPassport: 'hero_section_passport', appearance: 'field_appearance', clothes: 'field_clothes', videoTokens: 'field_video_tokens',
  hasVoice: 'hero_section_voice', timbre: 'hero_field_timbre', manner: 'hero_field_manner',
  baseline: 'field_baseline', quirks: 'field_quirks', reactions: 'field_reactions',
};

export function fieldLabel(key: string, field: string): string {
  const { kind } = parseTarget(key);
  const look = parseLookPatchKey(field);
  if (look) {
    const name = FIELD_KEYS[look.field] ? t(FIELD_KEYS[look.field]) : look.field;
    return look.heroId.startsWith(NO_HERO_PREFIX) ? name : `${look.heroId}: ${name}`;
  }
  const str = kind === 'page' ? PAGE_FIELD_KEYS[field]
    : kind === 'hero' ? HERO_FIELD_KEYS[field]
    : kind === 'chapter' ? 'field_chapter_title'
    : FIELD_KEYS[field];
  return str ? t(str) : field;
}

export function targetLabel(book: BookData | null, key: string): string {
  const p = parseTarget(key);
  const chapter = () => {
    const ch = findChapter(book, p.chapterId);
    return ch?.display_label?.trim() || ch?.title?.trim() || p.chapterId;
  };
  const scene = () => {
    const sc = findScene(book, p.chapterId, p.sceneId);
    return sc?.scene_title?.trim() || sc?.display_label?.trim() || p.sceneId;
  };
  switch (p.kind) {
    case 'book': return t('edit_tabs_global_book');
    case 'chapter': return chapter();
    case 'scene': return `${chapter()} · ${scene()}`;
    case 'unit': {
      const i = findScene(book, p.chapterId, p.sceneId)?.units?.findIndex((u) => u.id === p.unitId) ?? -1;
      return `${chapter()} · ${scene()} · ${i >= 0 ? `${t('navigate_unit')} ${i + 1}` : p.unitId}`;
    }
    case 'page': return findPage(book, p.id)?.display_label || p.id;
    case 'location': return `${t('draft_target_location')} · ${bookLocations(book)[p.id]?.name?.trim() || p.id}`;
    case 'hero': return `${t('draft_target_hero')} · ${findHero((book?.heroes ?? []) as Hero[], p.id)?.name?.trim() || p.id}`;
    default: return key;
  }
}
