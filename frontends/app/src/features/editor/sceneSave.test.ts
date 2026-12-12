import { describe, expect, it } from 'vitest';
import { buildScenePatch } from './sceneSave';

describe('buildScenePatch', () => {
  it('scene: scene fields, audio.* and look_patch.* together, never unit_id or unit fields', () => {
    expect(buildScenePatch('scene', {
      scene_title: 'Вечер', 'env.time': 'night', 'audio.full_text': 'Новый', 'look_patch.anna.clothes': ' coat ', text: 'чужое', voice: 'чужое',
    }, 'iu0000')).toEqual({ fields: { scene_title: 'Вечер', 'env.time': 'night', 'audio.full_text': 'Новый', 'look_patch.anna.clothes': 'coat' } });
  });
  it('unit: unit_id and its own changes only — text is not repeated, so full_text is not rebuilt', () => {
    expect(buildScenePatch('unit', { 'image.shot': 'close', style: 'ink' }, 'iu0000')).toEqual({ unit_id: 'iu0000', fields: { 'image.shot': 'close' } });
  });
  it('nothing changed → no body', () => {
    for (const kind of ['chapter', 'scene', 'unit'] as const) expect(buildScenePatch(kind, {}, 'iu0000')).toBeNull();
  });
  it('a cleared field is sent as an empty string', () => {
    expect(buildScenePatch('unit', { 'image.prompt': '' }, 'iu0000')!.fields).toEqual({ 'image.prompt': '' });
  });
  it('chapter: the trimmed title with empty fields; a blank title has no body', () => {
    expect(buildScenePatch('chapter', { title: ' Глава 1 ' })).toEqual({ fields: {}, title: 'Глава 1' });
    expect(buildScenePatch('chapter', { title: '  ' })).toBeNull();
  });
  it('unit fields without a unit id are refused, not written into the scene', () => {
    expect(() => buildScenePatch('unit', { text: 'x' }, null)).toThrow();
  });
});
