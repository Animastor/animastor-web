// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { assetsSummary } from './assetsSummary';
const setLanguage = (l: 'ru' | 'en') => document.documentElement.setAttribute('lang', l);

describe('assetsSummary (GET /assets-state, VBook 5)', () => {
  it('scenes and pages apart, placeholders separately; only server numbers', () => {
    setLanguage('ru');
    expect(assetsSummary({
      total: 22, audio_ready: 7, audio_placeholder: 1,
      scenes: { total: 12, audio_ready: 5, image_ready: 3, video_ready: 0 },
      pages: { total: 10, audio_total: 4, audio_ready: 2, image_ready: 6 },
    })).toBe('Сцены 12: озвучено 5, картинки 3 · Страницы 10: озвучено 2 из 4, картинки 6 · заглушки: 1');
  });
  it('nothing to say → null; a book without pages has no pages part', () => {
    expect(assetsSummary(null)).toBeNull();
    expect(assetsSummary({ has_assets: false })).toBeNull();
    setLanguage('en');
    expect(assetsSummary({ scenes: { total: 2, audio_ready: 0, image_ready: 0, video_ready: 0 }, pages: { total: 0, audio_total: 0, audio_ready: 0, image_ready: 0 } }))
      .toBe('Scenes 2: voiced 0, pictures 0');
    setLanguage('ru');
  });
});
