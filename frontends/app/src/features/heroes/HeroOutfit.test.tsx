// @vitest-environment happy-dom
// «Одежда» — the look reference A (HERO_CARD.md §6): what the block sends and when.
// The answers are imageProfile.fixture.json, the same file as in Android HeroOutfitTest.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

vi.mock('./heroApi', async (orig) => {
  const real = await orig<typeof import('./heroApi')>();
  return {
    ...real,
    listVoiceCandidates: vi.fn(async () => ({ candidates: [] })),
    voiceAffected: vi.fn(async () => ({ count: 0, scenes: [], layers: ['audio'] })),
    listImageCandidates: vi.fn(),
    getLookImageRefs: vi.fn(),
    imageRefsAffected: vi.fn(),
    createImageCandidates: vi.fn(async () => ({})),
    deleteImageCandidate: vi.fn(async () => ({})),
    pinImageReference: vi.fn(async () => ({})),
    clearImageReference: vi.fn(async () => ({})),
    resetImageReference: vi.fn(async () => ({ saved: true })),
    generateAffectedImages: vi.fn(async () => ({ command_id: 'c1' })),
  };
});

import { ApiError } from '../../api/client';
import * as api from './heroApi';
import { HeroesPanel } from './HeroesPanel';
import { chapters, globals, yuraWithPortraits } from './heroFixtures';
import { apiError, imageProfileFixture as fx, lookRefs } from './outfitFixtures';
import type { LookImageRefs } from './heroModel';

const mock = <K extends keyof typeof api>(name: K) => api[name] as unknown as ReturnType<typeof vi.fn>;
const WRITES = ['createImageCandidates', 'deleteImageCandidate', 'pinImageReference', 'clearImageReference', 'resetImageReference', 'generateAffectedImages'] as const;
const nothingSent = () => WRITES.forEach((w) => expect(mock(w), w).not.toHaveBeenCalled());
const button = (c: Element, text: string): HTMLButtonElement | undefined =>
  [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
const byId = (c: Element, id: string) => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  vi.clearAllMocks();
  mock('listImageCandidates').mockImplementation(async () => lookRefs().portrait);
  mock('imageRefsAffected').mockImplementation(async () => ({ ...fx.profile_affected.none }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Opens the card of Юра on the look «coat». */
async function open(refs: LookImageRefs | Error, expectBlock = true) {
  mock('getLookImageRefs').mockImplementation(async () => { if (refs instanceof Error) throw refs; return refs; });
  const view = render(<HeroesPanel openId="yura" onOpen={() => {}} onClose={() => {}} bookId="b1" heroes={[yuraWithPortraits]} globals={globals}
    issues={[]} chapters={chapters} onNavigate={() => {}} onChanged={async () => {}} />);
  const c = view.container;
  fireEvent.click(await waitFor(() => c.querySelector<HTMLElement>('.hero-look-portrait[data-look="coat"]')!));
  await waitFor(() => expect(mock('getLookImageRefs')).toHaveBeenCalledWith('b1', 'yura', 'coat'));
  const block = () => c.querySelector<HTMLElement>('[data-testid="outfit-block"][data-look="coat"]')!;
  if (expectBlock) await waitFor(() => expect(block()).not.toBeNull());
  return { ...view, block };
}

describe('outfit block: picture and candidates', () => {
  it('opening only reads: two candidates with verdicts in words, next to the portrait', async () => {
    const { block, container } = await open(lookRefs());
    expect(block().querySelectorAll('.hero-outfit__option')).toHaveLength(2);
    expect(block().textContent).toContain('проверка пройдена · сходство с портретом 62 %');
    expect(block().textContent).toContain('не прошёл: ступни не вошли в кадр');
    expect(block().textContent).toContain('По описанию: long dark grey wool coat');
    expect(byId(block(), 'outfit-state')!.textContent).toBe('нет картинки');
    expect(block().parentElement).toBe(byId(container, 'image-candidates')!.parentElement);
    nothingSent();
  });

  it('a click starts ONE series of kind full_body with the action id of this click', async () => {
    const { block } = await open(lookRefs());
    fireEvent.click(button(block(), 'Создать два варианта')!);
    await waitFor(() => expect(mock('createImageCandidates')).toHaveBeenCalledTimes(1));
    const [book, hero, look, action, kind] = mock('createImageCandidates').mock.calls[0];
    expect([book, hero, look, kind]).toEqual(['b1', 'yura', 'coat', 'full_body']);
    expect(action).toMatchObject({ kind: 'user_click', source: 'hero_card.outfit_design' });
    expect(action.action_id).toMatch(/.{8,}/);
  });

  it('pin; a rejected candidate is pinned only after the confirmation, with override', async () => {
    const { block } = await open(lookRefs());
    fireEvent.click(button(block(), 'Закрепить')!);
    await waitFor(() => expect(mock('pinImageReference')).toHaveBeenLastCalledWith('b1', 'yura', 'coat', 'm-a1-1'));
    await waitFor(() => expect(button(block(), 'Использовать всё равно')!.disabled).toBe(false));
    fireEvent.click(button(block(), 'Использовать всё равно')!);
    expect(mock('pinImageReference')).toHaveBeenCalledTimes(1);
    fireEvent.click(byId(document.body, 'outfit-override-confirm')!);
    await waitFor(() => expect(mock('pinImageReference')).toHaveBeenLastCalledWith('b1', 'yura', 'coat', 'm-a1-2', true));
    expect(mock('generateAffectedImages')).not.toHaveBeenCalled();
  });

  it('a candidate without the waist crop is never offered for pinning', async () => {
    const { block } = await open(lookRefs('without_waist'));
    expect(button(block(), 'Закрепить')).toBeUndefined();
    expect(button(block(), 'Использовать всё равно')).toBeUndefined();
    expect(block().textContent).toContain('Закрепить нельзя: на картинке не нашли лицо.');
  });

  it('pinned by a person: only «Снять» (kind full_body)', async () => {
    const { block } = await open(lookRefs('pinned_person'));
    expect(block().querySelector('img.hero-outfit__pinned')?.getAttribute('src')).toContain('/looks/coat/outfit?variant=full&v=111111111111');
    expect(byId(block(), 'outfit-create')).toBeNull();
    expect(button(block(), 'Закрепить')).toBeUndefined();
    expect(block().textContent).toContain('сначала снимите её');
    fireEvent.click(button(block(), 'Снять')!);
    await waitFor(() => expect(mock('clearImageReference')).toHaveBeenCalledWith('b1', 'yura', 'coat', 'full_body'));
  });

  it('pinned by code: «Перегенерировать» at once, without «Снять»', async () => {
    const { block } = await open(lookRefs('pinned_auto'));
    expect(block().textContent).toContain('создан автоматически');
    expect(block().textContent).toContain('закреплён лучший вариант');
    fireEvent.click(button(block(), 'Перегенерировать')!);
    await waitFor(() => expect(mock('createImageCandidates')).toHaveBeenCalledTimes(1));
    expect(mock('clearImageReference')).not.toHaveBeenCalled();
  });

  it('outdated: muted, the reason in words, «Перегенерировать» without «Снять»', async () => {
    const first = await open(lookRefs('stale_outfit'));
    expect(first.block().querySelector('img.hero-outfit__pinned.hero-ref-stale')).not.toBeNull();
    expect(byId(first.block(), 'outfit-stale')!.textContent).toContain('Внешность или одежда облика изменились');
    expect(button(first.block(), 'Перегенерировать')!.disabled).toBe(false);
    cleanup();
    const second = await open(lookRefs('stale_portrait'));
    expect(byId(second.block(), 'outfit-stale')!.textContent).toContain('Портрет изменился');
  });

  it('broken or the day limit spent: «Создать заново» resets kind full_body and starts nothing', async () => {
    const first = await open(lookRefs('broken'));
    expect(first.block().textContent).toContain('Файл картинки не найден');
    fireEvent.click(button(first.block(), 'Создать заново')!);
    await waitFor(() => expect(mock('resetImageReference')).toHaveBeenCalledWith('b1', 'yura', 'coat', 'full_body'));
    await waitFor(() => expect(first.block().textContent).toContain('Счёт попыток сброшен'));
    cleanup();
    const second = await open(lookRefs('exhausted'));
    expect(button(second.block(), 'Создать заново')).toBeDefined();
    cleanup();
    const third = await open(lookRefs());
    expect(button(third.block(), 'Создать заново')).toBeUndefined();
    expect(mock('createImageCandidates')).not.toHaveBeenCalled();
  });

  it('no usable portrait: the reason instead of a 409', async () => {
    const { block } = await open(lookRefs('no_portrait'));
    expect(byId(block(), 'outfit-no-portrait')!.textContent).toContain('Сначала создайте и закрепите портрет');
    expect((byId(block(), 'outfit-create') as HTMLButtonElement).disabled).toBe(true);
  });

  it('unsaved clothes of the look: create waits for the save', async () => {
    const { block, container } = await open(lookRefs());
    fireEvent.input(container.querySelector('.hero-look-stat[data-field="clothes"] textarea')!, { target: { value: 'red dress' } });
    await waitFor(() => expect((byId(block(), 'outfit-create') as HTMLButtonElement).disabled).toBe(true));
    expect(block().textContent).toContain('Сначала сохраните облик.');
  });

  it('while a series runs the block re-reads every 3 s and stops at the end', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mock('getLookImageRefs').mockImplementation(async () => lookRefs('pending'));
    const view = render(<HeroesPanel openId="yura" onOpen={() => {}} onClose={() => {}} bookId="b1" heroes={[yuraWithPortraits]} globals={globals}
      issues={[]} chapters={chapters} onNavigate={() => {}} onChanged={async () => {}} />);
    await vi.advanceTimersByTimeAsync(10);
    expect(byId(view.container, 'outfit-pending')!.textContent).toBe('Создаются варианты…');
    const reads = mock('getLookImageRefs').mock.calls.length;
    await vi.advanceTimersByTimeAsync(3000);
    expect(mock('getLookImageRefs')).toHaveBeenCalledTimes(reads + 1);
    mock('getLookImageRefs').mockImplementation(async () => lookRefs());
    await vi.advanceTimersByTimeAsync(3000);
    const end = mock('getLookImageRefs').mock.calls.length;
    await vi.advanceTimersByTimeAsync(9000);
    expect(mock('getLookImageRefs')).toHaveBeenCalledTimes(end);
    nothingSent();
  });
});

describe('«Проверьте приметы»', () => {
  it('a clear side: the note without the hint; no marks — no note', async () => {
    const { container } = await open(lookRefs(undefined, 'clear'));
    await waitFor(() => expect(byId(container, 'hero-marks')!.textContent).toContain('a thin scar on his right temple'));
    expect(byId(container, 'hero-marks')!.textContent).toContain('Проверьте приметы');
    expect(byId(container, 'hero-marks-unclear')).toBeNull();
    cleanup();
    const plain = await open(lookRefs());
    expect(byId(plain.container, 'hero-marks')).toBeNull();
  });
  it('side_clear: false suggests her left / his left', async () => {
    const { container } = await open(lookRefs(undefined, 'unclear'));
    await waitFor(() => expect(byId(container, 'hero-marks-unclear')).not.toBeNull());
    const text = byId(container, 'hero-marks-unclear')!.textContent!;
    expect(text).toContain('small dark mole on the left cheek');
    expect(text).toContain('her left');
    expect(text).toContain('his left');
  });
});

describe('«Проверьте ступни» (check_feet)', () => {
  it('a candidate with check_feet shows the yellow feet note instead of the reject line', async () => {
    const { block } = await open(lookRefs('feet_near_edge'));
    const option = block().querySelector<HTMLElement>('[data-candidate="coat.m-a1-2.png"]')!;
    const state = option.querySelector<HTMLElement>('.hero-ref__state')!;
    expect(state.textContent).toContain(fx.feet_note.ru);
    expect(state.textContent).not.toContain('не прошёл');
    expect(state.classList.contains('hero-ref__state--review')).toBe(true);
  });
  it('a pinned outfit with check_feet shows the same note and the hint; no field — nothing', async () => {
    const { block } = await open(lookRefs('feet_near_edge'));
    const note = byId(block(), 'outfit-feet')!;
    expect(note.textContent).toContain(fx.feet_note.ru);
    expect(note.textContent).toContain(fx.feet_hint.ru);
    expect(note.classList.contains('hero-sheet__warn')).toBe(true);
    cleanup();
    const plain = await open(lookRefs());
    expect(byId(plain.block(), 'outfit-feet')).toBeNull();
  });
  it('ru and en texts match the shared fixture', async () => {
    for (const lang of ['ru', 'en'] as const) {
      document.documentElement.setAttribute('lang', lang);
      const { block } = await open(lookRefs('feet_near_edge'));
      const note = byId(block(), 'outfit-feet')!;
      expect(note.textContent).toContain(fx.feet_note[lang]);
      expect(note.textContent).toContain(fx.feet_hint[lang]);
      const option = block().querySelector<HTMLElement>('[data-candidate="coat.m-a1-2.png"]')!;
      expect(option.querySelector('.hero-ref__state')!.textContent).toContain(fx.feet_note[lang]);
      cleanup();
    }
  });
});

describe('clothes_empty', () => {
  it('warns before creation; the series starts only from the confirmation', async () => {
    const { block } = await open(lookRefs('clothes_empty'));
    expect(byId(block(), 'outfit-clothes-empty')!.textContent).toContain('она будет случайной');
    fireEvent.click(byId(block(), 'outfit-create')!);
    expect(mock('createImageCandidates')).not.toHaveBeenCalled();
    fireEvent.click(byId(document.body, 'outfit-clothes-go')!);
    await waitFor(() => expect(mock('createImageCandidates')).toHaveBeenCalledTimes(1));
    expect(mock('createImageCandidates').mock.calls[0][4]).toBe('full_body');
  });
});

describe('out-of-date images after a replacement', () => {
  it('shows the number of IMAGES (videos apart); only the button sends the images command', async () => {
    mock('imageRefsAffected').mockImplementation(async () => structuredClone(fx.hero_affected));
    const { block } = await open(lookRefs('pinned_person'));
    await waitFor(() => expect(byId(block(), 'outfit-affected')).not.toBeNull());
    expect(byId(block(), 'outfit-affected')!.textContent).toContain('Устарело картинок: 3');
    expect(byId(block(), 'outfit-affected')!.textContent).toContain('Видео сцен тоже устарело: 1');
    nothingSent();
    fireEvent.click(byId(block(), 'outfit-affected-go')!);
    await waitFor(() => expect(mock('generateAffectedImages')).toHaveBeenCalledTimes(1));
    expect(mock('generateAffectedImages').mock.calls[0][1]).toEqual(fx.hero_affected);
    await waitFor(() => expect(byId(block(), 'outfit-affected-started')).not.toBeNull());
    expect(byId(block(), 'outfit-affected')).toBeNull();
  });
  it('nothing is out of date, no reference, or the count failed → no line', async () => {
    const first = await open(lookRefs('pinned_person'));
    await waitFor(() => expect(mock('imageRefsAffected')).toHaveBeenCalled());
    expect(byId(first.block(), 'outfit-affected')).toBeNull();
    cleanup(); mock('imageRefsAffected').mockClear();
    await open(lookRefs());
    expect(mock('imageRefsAffected')).not.toHaveBeenCalled();
    cleanup();
    mock('imageRefsAffected').mockImplementation(async () => { throw new ApiError('x', 500); });
    const third = await open(lookRefs('pinned_person'));
    expect(byId(third.block(), 'outfit-affected')).toBeNull();
    expect(third.container.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('hero card images: zoom and the creating placeholder (items 6–7)', () => {
  const readyPortraitCand = {
    name: 'base.m-1-1.png', candidate_id: 'm-1-1', look: 'base', kind: 'portrait', status: 'ready', source: 'generated',
    sha256: '3'.repeat(64), verdict: 'approved', problems: [], warnings: [], pinned: false,
  };
  const pendingPortraitCand = {
    name: 'base.m-1-2.png', candidate_id: 'm-1-2', look: 'base', kind: 'portrait', status: 'pending', source: 'generated',
    problems: [], warnings: [], pinned: false,
  };
  const portraitList = (candidates: unknown[], pending = false) => ({
    ...lookRefs().portrait, candidates, pending,
  });

  it('a click on the hero portrait opens the full-size zoom; X, backdrop and Escape close it', async () => {
    const { container } = await open(lookRefs());
    const img = container.querySelector<HTMLImageElement>('.hero-portrait--card .hero-portrait__img')!;
    expect(img).not.toBeNull();
    fireEvent.click(img);
    expect(document.querySelector('.zoom-backdrop')).not.toBeNull();
    expect(document.querySelector('.zoom__img')?.getAttribute('src')).toContain('/heroes/yura/image-refs/0/file');
    fireEvent.click(document.querySelector('.zoom__close')!);
    expect(document.querySelector('.zoom-backdrop')).toBeNull();
    fireEvent.click(img);
    fireEvent.click(document.querySelector('.zoom-backdrop')!);
    expect(document.querySelector('.zoom-backdrop')).toBeNull();
    fireEvent.click(img);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('.zoom-backdrop')).toBeNull();
  });

  it('the pinned portrait, its candidate, the pinned outfit and its candidates all open the zoom', async () => {
    mock('listImageCandidates').mockImplementation(async () => portraitList([readyPortraitCand]));
    const { container, block } = await open(lookRefs('pinned_person'));
    const portraitBlock = () => container.querySelector<HTMLElement>('[data-testid="image-candidates"]')!;
    await waitFor(() => expect(portraitBlock().querySelector('img.hero-img-cand__img')).not.toBeNull());
    await waitFor(() => expect(block().querySelector('img.hero-outfit__pinned')).not.toBeNull());

    fireEvent.click(portraitBlock().querySelector('img.hero-img-cands__pinned')!);
    expect(document.querySelector('.zoom-backdrop')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.click(portraitBlock().querySelector('img.hero-img-cand__img')!);
    expect(document.querySelector('.zoom-backdrop')).not.toBeNull();
    fireEvent.click(document.querySelector('.zoom__close')!);
    expect(document.querySelector('.zoom-backdrop')).toBeNull();

    fireEvent.click(block().querySelector('img.hero-outfit__pinned')!);
    expect(document.querySelector('.zoom-backdrop')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.click(block().querySelector('img.hero-outfit__img')!);
    expect(document.querySelector('.zoom-backdrop')).not.toBeNull();
    fireEvent.click(document.querySelector('.zoom-backdrop')!);
    expect(document.querySelector('.zoom-backdrop')).toBeNull();
  });

  it('a pending portrait and outfit candidate show «Создаётся» and three dots', async () => {
    mock('listImageCandidates').mockImplementation(async () => portraitList([pendingPortraitCand], true));
    const { container, block } = await open(lookRefs('pending'));
    await waitFor(() => expect(container.querySelector('[data-testid="image-candidates"] [data-testid="hero-creating"]')).not.toBeNull());
    const portrait = container.querySelector('[data-testid="image-candidates"] [data-testid="hero-creating"]')!;
    expect(portrait.textContent).toContain('Создаётся');
    expect(portrait.querySelectorAll('.hero-creating__dot')).toHaveLength(3);
    const outfit = block().querySelector('[data-testid="hero-creating"]')!;
    expect(outfit.textContent).toContain('Создаётся');
    expect(outfit.querySelectorAll('.hero-creating__dot')).toHaveLength(3);
  });
});

describe('refusals and an old server', () => {
  for (const lang of ['ru', 'en'] as const) {
    it(`every 409 of §6 has its text (${lang})`, () => {
      document.documentElement.setAttribute('lang', lang);
      for (const e of fx.errors.filter((x) => x.about !== 'profile')) {
        const about = e.about === 'generate' ? 'outfit' : e.about as api.RefAbout;
        expect(api.errorText(apiError(e), about), `${e.about} ${e.body.code}`).toBe(e[lang]);
      }
    });
  }
  it('the card shows the text of the outfit, not of the portrait', async () => {
    const locked = fx.errors.find((e) => e.about === 'outfit' && e.body.code === 'reference_locked')!;
    mock('createImageCandidates').mockImplementationOnce(async () => { throw apiError(locked); });
    const { block, container } = await open(lookRefs());
    fireEvent.click(byId(block(), 'outfit-create')!);
    await waitFor(() => expect(container.querySelector('.hero-sheet__error')?.textContent).toBe(locked.ru));
  });
  it('a server without the route: no block, no marks, no error; the portrait works', async () => {
    const { container } = await open(new ApiError('Cannot GET', 404), false);
    await waitFor(() => expect(byId(container, 'image-candidates')).not.toBeNull());
    expect(byId(container, 'outfit-block')).toBeNull();
    expect(byId(container, 'hero-marks')).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(mock('imageRefsAffected')).not.toHaveBeenCalled();
  });
});
