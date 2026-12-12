import { describe, expect, it } from 'vitest';
import { SCENE_FIELD_KEYS, UNIT_FIELD_KEYS, buildScenePatch, seedField } from './sceneSave';

// The same cases as Android ui/SceneSaveTest.kt.
const SERVER: Record<string, string> = {
  chapter_title: 'Пролог',
  scene_title: 'Утро', type: 'narration', style: 'oil', participants: 'anna, yura', 'location.id': 'park',
  'env.time': 'day', 'env.lighting': '', 'env.weather': '', 'env.mood': '', 'env.atmosphere': '', 'env.country': '', 'env.epoch': '',
  voice: 'narrator', full_text: 'Правка руками',
  text: 'Текст', 'audio.speaker': '', 'audio.text': '', 'image.shot': 'wide', 'image.prompt': 'a park', 'image.negative': '', 'video.action': '',
};
/** The form after every tab was opened, with the given edits typed. */
function form(edits: Record<string, string> = {}) {
  const values: Record<string, string> = {};
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(SERVER)) seedField(values, base, k, v);
  return [{ ...values, ...edits }, base] as const;
}

describe('buildScenePatch', () => {
  it('D1: the Scene tab sends only its changed fields, never unit_id', () => {
    const [v, b] = form({ scene_title: 'Вечер', 'env.time': 'night', text: 'другое' });
    expect(buildScenePatch('scene', v, b, 'iu0000')).toEqual({ fields: { scene_title: 'Вечер', 'env.time': 'night' } });
  });
  it('D2: the Audio tab sends audio.* of the scene, never unit_id or the bare keys', () => {
    const [v, b] = form({ voice: 'anna', full_text: 'Новый', style: 'ink' });
    expect(buildScenePatch('audio', v, b, 'iu0000')).toEqual({ fields: { 'audio.voice': 'anna', 'audio.full_text': 'Новый' } });
  });
  it('D3: nothing changed → no request on any tab', () => {
    const [v, b] = form();
    for (const tab of ['chapter', 'scene', 'audio', 'unit'] as const) expect(buildScenePatch(tab, v, b, 'iu0000')).toBeNull();
  });
  it('D3: an image edit does not repeat text, so full_text is not rebuilt', () => {
    const [v, b] = form({ 'image.shot': 'close' });
    expect(buildScenePatch('unit', v, b, 'iu0000')).toEqual({ unit_id: 'iu0000', fields: { 'image.shot': 'close' } });
  });
  it('the Unit tab never carries scene keys', () => {
    const all = Object.fromEntries(Object.keys(SERVER).map((k) => [k, 'x']));
    const [v, b] = form(all);
    expect(Object.keys(buildScenePatch('unit', v, b, 'iu0000')!.fields)).toEqual([...UNIT_FIELD_KEYS]);
    expect(Object.keys(buildScenePatch('scene', v, b, 'iu0000')!.fields)).toEqual([...SCENE_FIELD_KEYS]);
  });
  it('a cleared field is sent as an empty string', () => {
    const [v, b] = form({ 'image.prompt': '' });
    expect(buildScenePatch('unit', v, b, 'iu0000')!.fields).toEqual({ 'image.prompt': '' });
  });
  it('the Chapter tab sends the title only; a blank title is not sent', () => {
    expect(buildScenePatch('chapter', ...form({ chapter_title: ' Глава 1 ', style: 'ink' }), 'iu0000')).toEqual({ fields: {}, title: 'Глава 1' });
    expect(buildScenePatch('chapter', ...form({ chapter_title: '  ' }))).toBeNull();
  });
  it('unit fields without a unit id are refused, not written into the scene', () => {
    expect(() => buildScenePatch('unit', ...form({ text: 'x' }), null)).toThrow();
  });
});

describe('seedField', () => {
  it('an untouched field follows a newer server value and is not sent', () => {
    const [v, b] = form();
    expect(seedField(v, b, 'full_text', 'С сервера')).toBe('С сервера');
    expect(buildScenePatch('audio', v, b)).toBeNull();
  });
  it('a typed value survives a reload and is still sent', () => {
    const [v, b] = form({ text: 'набрано' });
    expect(seedField(v, b, 'text', 'С сервера')).toBe('набрано');
    expect(buildScenePatch('unit', v, b, 'iu0000')!.fields).toEqual({ text: 'набрано' });
  });
});
