// @vitest-environment happy-dom
// IMAGE_REFERENCES.md §5: «Готовим референсы» on the images row and the refusals of an
// images command. The shared fixture — Android ImageProfileTest uses the same file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/preact';
import { WorkerRow } from '../../pages/GeneratePage';
import { bookId, fetchGenProgressPanel, genProgress } from '../../state/generateStore';
import type { TaskRow } from '../../state/generateStore';
import { apiError, imageProfileFixture as fx } from '../heroes/outfitFixtures';
import { imageRefsPreparingNames, imageRefsTextLine, imageRefSkippedCount } from './generateApi';
import type { GenCommand } from './generateApi';
import { startRefusalText } from './startRefusal';

const cmd = (extra: Partial<GenCommand>): GenCommand => ({
  command_id: 'c1', kind: 'generate', status: 'active', mode: 'missing', scope: { level: 'book' }, layers: ['image', 'video'],
  totals: {} as GenCommand['totals'], by_layer: {}, scenes: [], ...extra,
});
const row = (type: string): TaskRow => ({
  taskId: 'c1', type, label: type, scope: 'whole_book', chapterId: null, sceneId: null, sceneLabel: null, chapterLabel: null, endSceneLabel: null, endChapterLabel: null,
  ready: 0, total: 5, percent: 0, done: false, countText: null, indeterminate: false, cancelled: false, state: 'active', blockedType: null,
  errorClass: null, errorCode: null, errorMessage: null, failedScene: null, retrying: false, retryNo: null, retryMax: null, retryAt: null, elapsedSeconds: 0, frozen: false,
} as unknown as TaskRow);
const show = (type: string) => render(<WorkerRow row={row(type)} onStop={() => {}} sceneCaption={() => null} />).container.textContent!;

beforeEach(() => { document.documentElement.setAttribute('lang', 'ru'); });
afterEach(() => { cleanup(); genProgress.value = null; });

describe('image references in the progress', () => {
  it('names each hero once; none → null', () => {
    expect(imageRefsPreparingNames(cmd({ image_refs_preparing: fx.progress.image_refs_preparing }))).toBe(fx.progress.names);
    expect(imageRefsPreparingNames(cmd({}))).toBeNull();
    expect(imageRefsPreparingNames(null)).toBeNull();
  });
  it('counts the skipped scenes once', () => {
    expect(imageRefSkippedCount(cmd({ skipped: fx.progress.skipped }))).toBe(fx.progress.skipped_count);
    expect(imageRefSkippedCount(cmd({}))).toBe(0);
  });
  it('heroes drawn from the text: each reason in ru and en', () => {
    const id = { image_refs_text: fx.progress.image_refs_text };
    expect(imageRefsTextLine(cmd(id))).toBe(fx.progress.image_refs_text_ru);
    document.documentElement.setAttribute('lang', 'en');
    expect(imageRefsTextLine(cmd(id))).toBe(fx.progress.image_refs_text_en);
    document.documentElement.setAttribute('lang', 'ru');
    expect(imageRefsTextLine(cmd({}))).toBeNull();
    expect(imageRefsTextLine(null)).toBeNull();
  });
  it('the images row shows «По тексту: Светлана — одежда не описана», the video row does not', () => {
    genProgress.value = { book_id: 'b1', active: true, totals: {} as GenCommand['totals'], commands: [cmd({ image_refs_text: fx.progress.image_refs_text })] };
    expect(show('image')).toContain(fx.progress.image_refs_text_ru);
    expect(show('image')).toContain('Светлана — одежда не описана');
    cleanup();
    expect(show('video')).not.toContain('По тексту');
  });
  it('the images row says «Готовим референсы: …», the video row of the same command does not', () => {
    genProgress.value = { book_id: 'b1', active: true, totals: {} as GenCommand['totals'], commands: [cmd({ image_refs_preparing: fx.progress.image_refs_preparing, skipped: fx.progress.skipped })] };
    expect(show('image')).toContain('Готовим референсы: Юра, anna');
    expect(show('image')).toContain('Пропущено сцен: 4 — нет референса героя');
    cleanup();
    expect(show('video')).not.toContain('референс');
    cleanup();
    document.documentElement.setAttribute('lang', 'en');
    expect(show('image')).toContain('Preparing references: Юра, anna');
  });
});

describe('refusals of an images command', () => {
  for (const lang of ['ru', 'en'] as const) {
    it(`409 in words (${lang})`, () => {
      document.documentElement.setAttribute('lang', lang);
      for (const e of fx.errors.filter((x) => x.about === 'generate')) expect(startRefusalText(apiError(e), ['image'])).toBe(e[lang]);
      expect(startRefusalText(new Error('net'), ['image'])).toBeNull();
    });
  }
});

describe('after a page reload', () => {
  // The stream is not reopened for a running command: the poll must bring the note too.
  it('the progress poll alone fills the note; an answer for another book is ignored', async () => {
    const agg = { book_id: 'b1', active: true, totals: {}, commands: [cmd({ image_refs_preparing: fx.progress.image_refs_preparing })] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(agg), { status: 200, headers: { 'content-type': 'application/json' } })));
    try {
      bookId.value = 'b2';
      await fetchGenProgressPanel('b1');
      expect(genProgress.value).toBeNull();
      bookId.value = 'b1';
      await fetchGenProgressPanel('b1');
      expect(show('image')).toContain('Готовим референсы: Юра, anna');
    } finally { vi.unstubAllGlobals(); bookId.value = ''; }
  });
});
