// @vitest-environment happy-dom
// Heroes tab — grid + hero sheet against the v4 hero API (HERO_CARD.md §9).
// The API layer is mocked: these tests fix WHAT the card sends and WHEN.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';

vi.mock('./heroApi', async (orig) => {
  const real = await orig<typeof import('./heroApi')>();
  return {
    ...real,
    createHero: vi.fn(async () => ({ hero_id: 'ivan' })),
    patchHero: vi.fn(async () => ({})),
    deleteHero: vi.fn(async () => ({})),
    deleteBrokenHeroFile: vi.fn(async () => ({ deleted: true })),
    deleteVoiceCandidate: vi.fn(async () => ({})),
    createRule: vi.fn(async () => ({})),
    patchRule: vi.fn(async () => ({})),
    deleteRule: vi.fn(async () => ({})),
    createLook: vi.fn(async () => ({ look_id: 'wounded' })),
    patchLook: vi.fn(async () => ({})),
    deleteLook: vi.fn(async () => ({})),
    assignLook: vi.fn(async () => ({})),
    listVoiceCandidates: vi.fn(async () => ({ candidates: [] })),
    listImageCandidates: vi.fn(async () => ({ candidates: [] })),
    createImageCandidates: vi.fn(async () => ({})),
    uploadImageCandidate: vi.fn(async () => ({})),
    deleteImageCandidate: vi.fn(async () => ({})),
    pinImageReference: vi.fn(async () => ({})),
    clearImageReference: vi.fn(async () => ({})),
    resetImageReference: vi.fn(async () => ({ saved: true })),
    designVoiceCandidates: vi.fn(async () => ({})),
    uploadVoiceCandidate: vi.fn(async () => ({})),
    pinVoiceReference: vi.fn(async () => ({})),
    clearVoiceReference: vi.fn(async () => ({})),
    uploadImageRef: vi.fn(async () => ({})),
    patchImageRef: vi.fn(async () => ({})),
    deleteImageRef: vi.fn(async () => ({})),
    resetAutoVoice: vi.fn(async () => ({ saved: true, unpinned: false })),
    voiceAffected: vi.fn(async () => ({ count: 0, scenes: [], layers: ['audio'] })),
    regenerateAffected: vi.fn(async () => ({ command_id: 'c1' })),
  };
});

import { ApiError } from '../../api/client';
import * as api from './heroApi';
import { HeroesPanel } from './HeroesPanel';
import { chapters, globals, imageCandidatesFixture, narrator, shopWomen, yura, yuraWithPortraits } from './heroFixtures';
import type { Hero } from './heroModel';

const mock = <K extends keyof typeof api>(name: K) => api[name] as unknown as ReturnType<typeof vi.fn>;

function mount(heroes: Hero[] = [yura, narrator, shopWomen], issues: unknown[] = []) {
  const onChanged = vi.fn(async () => {});
  const onNavigate = vi.fn();
  const view = render(<HeroesPanel bookId="b1" heroes={heroes} globals={globals} issues={issues} chapters={chapters} onNavigate={onNavigate} onChanged={onChanged} />);
  return { ...view, onChanged, onNavigate };
}

const tile = (c: Element, name: string): HTMLElement =>
  [...c.querySelectorAll<HTMLElement>('.hero-tile')].find((el) => el.textContent?.includes(name))!;
const fieldByLabel = (c: Element, label: string): HTMLInputElement | HTMLTextAreaElement =>
  [...c.querySelectorAll<HTMLElement>('.hero-field')].find((el) => el.querySelector('.edit-field__label')?.textContent === label)!
    .querySelector('input, textarea')!;
const button = (c: Element, text: string): HTMLButtonElement =>
  [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text))!;

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  vi.clearAllMocks();
  mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [] }));
  mock('listImageCandidates').mockImplementation(async () => ({ candidates: [] }));
  mock('voiceAffected').mockImplementation(async () => ({ count: 0, scenes: [], layers: ['audio'] }));
});
afterEach(cleanup);

describe('heroes grid', () => {
  it('shows one tile per hero, the narrator first, plus the add tile', () => {
    const { container } = mount();
    const names = [...container.querySelectorAll('.hero-tile__name')].map((n) => n.textContent);
    expect(names).toEqual(['Диктор', 'Юра', 'Женщина в будочке', 'Добавить героя']);
  });

  it('opening the grid calls no API at all', () => {
    mount();
    for (const fn of Object.values(api)) if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled();
  });

  it('a broken hero file is a tile with the reason and an explicit delete', async () => {
    const issue = { file: 'characters/berlioz.json', hero_id: 'berlioz', code: 'invalid_json', message: 'Unexpected token }', blocking: true };
    const { container, onChanged } = mount([narrator], [issue]);
    const broken = container.querySelector('.hero-tile--broken')!;
    expect(broken.textContent).toContain('berlioz');
    expect(broken.textContent).toContain('Unexpected token }');
    fireEvent.click(button(broken as HTMLElement, 'Удалить файл'));
    expect(mock('deleteHero')).not.toHaveBeenCalled(); // confirmation first
    fireEvent.click(button(document.querySelector('.modal') as HTMLElement, 'Удалить'));
    await waitFor(() => expect(mock('deleteHero')).toHaveBeenCalledWith('b1', 'berlioz', { broken: true }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it('a broken file whose name is not an id is deleted by its name (/hero-files?file=)', async () => {
    const issue = { file: 'characters/Юра.json', code: 'invalid_file_name', message: 'not a hero id', blocking: true };
    const { container, onChanged } = mount([narrator], [issue]);
    const broken = container.querySelector('.hero-tile--broken')!;
    expect(broken.textContent).toContain('characters/Юра.json');
    fireEvent.click(button(broken as HTMLElement, 'Удалить файл'));
    fireEvent.click(button(document.querySelector('.modal') as HTMLElement, 'Удалить'));
    await waitFor(() => expect(mock('deleteBrokenHeroFile')).toHaveBeenCalledWith('b1', 'Юра.json'));
    expect(mock('deleteHero')).not.toHaveBeenCalled();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it('add dialog: validates the id locally and creates a hero of the chosen kind', async () => {
    const { container, onChanged } = mount();
    fireEvent.click(tile(container, 'Добавить героя'));
    const modal = document.querySelector('.modal') as HTMLElement;
    const save = button(modal, 'Сохранить');
    expect(save.disabled).toBe(true); // no name yet
    fireEvent.input(fieldByLabel(modal, 'имя'), { target: { value: 'Иван' } });
    fireEvent.input(fieldByLabel(modal, 'id'), { target: { value: 'yura' } });
    expect(modal.textContent).toContain('Герой с таким id уже есть.');
    expect(save.disabled).toBe(true);
    fireEvent.input(fieldByLabel(modal, 'id'), { target: { value: 'ivan' } });
    fireEvent.click(button(modal, 'Только голос'));
    fireEvent.click(save);
    await waitFor(() => expect(mock('createHero')).toHaveBeenCalledWith('b1', { id: 'ivan', name: 'Иван', voice: {} }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe('hero sheet', () => {
  async function openYura() {
    const view = mount();
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(mock('listVoiceCandidates')).toHaveBeenCalledWith('b1', 'yura'));
    return view;
  }

  it('opening a card only READS candidates — no generation, no writes', async () => {
    await openYura();
    for (const [name, fn] of Object.entries(api)) {
      if (!vi.isMockFunction(fn) || name === 'listVoiceCandidates' || name === 'listImageCandidates' || name === 'voiceAffected') continue;   // all three are reads
      expect(fn, name).not.toHaveBeenCalled();
    }
  });

  it('an error shows the server message; rev_conflict gets the clear text', async () => {
    mock('patchHero').mockRejectedValueOnce(new ApiError('alias equals the name', 400, 'alias_equals_name', { error: 'alias_equals_name', message: 'alias equals the name' }));
    const { container } = await openYura();
    fireEvent.input(fieldByLabel(container, 'заметки'), { target: { value: 'x' } });
    fireEvent.click(button(container, 'Сохранить'));
    await waitFor(() => expect(container.querySelector('.hero-sheet__error')?.textContent).toBe('alias equals the name'));
    mock('patchHero').mockRejectedValueOnce(new ApiError('changed', 409, 'rev_conflict', { error: 'rev_conflict', message: 'changed', rev: 'r9' }));
    fireEvent.click(button(container, 'Сохранить'));
    await waitFor(() => expect(container.querySelector('.hero-sheet__error')?.textContent).toContain('Героя изменили в другом месте'));
  });

  it('dirty_scenes of the answer become one info line', async () => {
    mock('patchHero').mockResolvedValueOnce({ rev: 'r2', dirty_scenes: [
      { chapter_id: 'ch-000001', scene_id: 'sc-000011', reason: 'passport', dirty_layers: ['image', 'video'] },
      { chapter_id: 'ch-000002', scene_id: 'sc-000021', reason: 'passport', dirty_layers: ['image'] },
    ] });
    const { container } = await openYura();
    fireEvent.input(fieldByLabel(container, 'одежда'), { target: { value: 'a grey coat' } });
    fireEvent.click(button(container, 'Сохранить'));
    await waitFor(() => expect(container.querySelector('.hero-sheet__notice')?.textContent).toBe('Изменение затронуло сцен: 2 (image, video) — они будут пересозданы при следующей генерации.'));
  });

  it('removing the appearance of a hero with looks is blocked with a hint (backend: 400 invalid_character)', async () => {
    const { container } = await openYura();
    const passport = [...container.querySelectorAll('.hero-section')].find((sec) => sec.querySelector('.hero-section__title')?.textContent === 'Внешность')!;
    fireEvent.click(button(passport as HTMLElement, 'Убрать'));
    expect(container.textContent).toContain('У героя есть облики — сначала удалите их');
    expect(button(container, 'Сохранить').disabled).toBe(true);
    expect(mock('patchHero')).not.toHaveBeenCalled();
  });

  it('possible_duplicate is a yellow line on the card of hero_id with the other name and the evidence', async () => {
    const issues = [{ code: 'possible_duplicate', hero_id: 'shop_women', of: 'yura', evidence: ['в будочке', 'кассирша'], blocking: false, message: 'm' }];
    const { container } = mount([yura, narrator, shopWomen], issues);
    fireEvent.click(tile(container, 'Женщина в будочке'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-duplicate"]')).not.toBeNull());
    const line = container.querySelector('[data-testid="hero-duplicate"]')!;
    expect(line.className).toContain('hero-sheet__warn');
    expect(line.textContent).toContain('Возможно, это тот же герой, что «Юра».');
    expect(line.textContent).toContain('«в будочке» · «кассирша»');
    cleanup();
    const other = mount([yura, narrator, shopWomen], issues);
    fireEvent.click(tile(other.container, 'Юра'));
    await waitFor(() => expect(other.container.querySelector('.hero-sheet')).not.toBeNull());
    expect(other.container.querySelector('[data-testid="hero-duplicate"]')).toBeNull();
  });

  it('prompt_field_not_english is a yellow line on the card of its hero; the issue of the book (no hero_id) is not', async () => {
    const issues = [
      { code: 'prompt_field_not_english', hero_id: 'yura', fields: ['passport.appearance'], count: 1, blocking: false, message: '"yura": fields are not in English: passport.appearance' },
      { code: 'prompt_field_not_english', fields: ['location.description'], count: 1, blocking: false, message: 'the book: fields are not in English' },
    ];
    const { container } = mount([yura, narrator, shopWomen], issues);
    fireEvent.click(tile(container, 'Юра'));
    await waitFor(() => expect(container.querySelector('.hero-sheet__warn')).not.toBeNull());
    expect([...container.querySelectorAll('.hero-sheet__warn')].map((w) => w.textContent)).toEqual(['"yura": fields are not in English: passport.appearance']);
  });

  it('save sends one PATCH with only the changed fields and the rev', async () => {
    const { container, onChanged } = await openYura();
    const save = button(container, 'Сохранить');
    expect(save.disabled).toBe(true); // nothing changed
    fireEvent.input(fieldByLabel(container, 'одежда'), { target: { value: 'grey coat' } });
    fireEvent.input(fieldByLabel(container, 'алиасы'), { target: { value: 'Юрий\nЮрка\nЮрочка' } });
    expect(button(container, 'Сохранить').textContent).toContain('*');
    fireEvent.click(button(container, 'Сохранить'));
    await waitFor(() => expect(mock('patchHero')).toHaveBeenCalledTimes(1));
    expect(mock('patchHero')).toHaveBeenCalledWith('b1', 'yura',
      { 'passport.clothes': 'grey coat', aliases: ['Юрий', 'Юрка', 'Юрочка'] }, '0123456789abcdef');
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it('an invalid draft cannot be saved', async () => {
    const { container } = await openYura();
    fireEvent.input(fieldByLabel(container, 'видео-токены'), { target: { value: 'a, b, c, d, e' } });
    expect(container.textContent).toContain('Видео-токенов не больше 4.');
    expect(button(container, 'Сохранить').disabled).toBe(true);
  });

  it('rev conflict is explained, the draft stays', async () => {
    mock('patchHero').mockRejectedValueOnce(new ApiError('rev_conflict', 409, undefined, { error: 'rev_conflict' }));
    const { container } = await openYura();
    fireEvent.input(fieldByLabel(container, 'имя'), { target: { value: 'Юрий Петрович' } });
    fireEvent.click(button(container, 'Сохранить'));
    await waitFor(() => expect(container.querySelector('.hero-sheet__error')?.textContent).toContain('Героя изменили в другом месте'));
    expect(fieldByLabel(container, 'имя').value).toBe('Юрий Петрович');
  });

  it('leaving a dirty card asks first', async () => {
    const { container } = await openYura();
    fireEvent.input(fieldByLabel(container, 'имя'), { target: { value: 'Юрий Петрович' } });
    fireEvent.click(button(container, 'К героям'));
    expect(document.querySelector('.modal')?.textContent).toContain('Несохранённые изменения');
    expect(container.querySelector('.hero-sheet')).not.toBeNull();
    fireEvent.click(button(document.body, 'Не сохранять'));
    expect(container.querySelector('.hero-grid')).not.toBeNull();
  });

  it('a rule switch is an immediate PATCH of that rule', async () => {
    const { container, onChanged } = await openYura();
    const switches = container.querySelectorAll<HTMLButtonElement>('.hero-rule .switch');
    expect([...switches].map((s) => s.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    fireEvent.click(switches[1]);
    await waitFor(() => expect(mock('patchRule')).toHaveBeenCalledWith('b1', 'yura', 'yura.angry', { enabled: true }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mock('patchHero')).not.toHaveBeenCalled();
  });

  it('a new rule gets a book-unique id and needs an action and an emotion', async () => {
    const { container } = await openYura();
    fireEvent.click(button(container, 'Добавить правило'));
    const form = container.querySelector('.hero-rule-form') as HTMLElement;
    expect(button(form, 'Добавить правило').disabled).toBe(true);
    fireEvent.input(fieldByLabel(form, 'действие'), { target: { value: 'goes silent' } });
    fireEvent.click(button(form, 'angry'));
    fireEvent.click(button(form, 'Добавить правило'));
    await waitFor(() => expect(mock('createRule')).toHaveBeenCalledTimes(1));
    expect(mock('createRule').mock.calls[0]).toEqual(['b1', 'yura',
      { id: 'yura.goes_silent', when: { emotion: ['angry'] }, then: { action: 'goes silent' }, probability: 0.35, enabled: true }]);
  });

  async function openShopWomen() {
    const view = mount();
    fireEvent.click(tile(view.container, 'Женщина в будочке'));
    await waitFor(() => expect(mock('listVoiceCandidates')).toHaveBeenCalledWith('b1', 'shop_women'));
    return view;
  }
  const ready = (name: string, extra: Record<string, unknown> = {}) =>
    ({ name, candidate_id: name.replace('.wav', ''), status: 'ready', source: 'designed', verification: 'passed', verification_problems: [], pinned: false, ...extra });

  it('«Создать кандидатов» is the only generation command and carries the click', async () => {
    const { container } = await openShopWomen();
    fireEvent.click(button(container, 'Создать кандидатов'));
    await waitFor(() => expect(mock('designVoiceCandidates')).toHaveBeenCalledTimes(1));
    const [bookId, heroId, action] = mock('designVoiceCandidates').mock.calls[0];
    expect([bookId, heroId]).toEqual(['b1', 'shop_women']);
    expect(action).toMatchObject({ kind: 'user_click', source: 'hero_card.voice_design' });
    expect(typeof action.action_id).toBe('string');
  });

  it('candidates cannot be created from an unsaved or empty timbre', async () => {
    const { container } = await openShopWomen();
    fireEvent.input(fieldByLabel(container, 'тембр'), { target: { value: 'A girl.' } });
    expect(button(container, 'Создать кандидатов').disabled).toBe(true);
    expect(container.textContent).toContain('Сначала сохраните карточку.');
  });

  it('with a pinned reference no command is offered (backend: 409 reference_locked) — unpin first', async () => {
    const { container } = await openYura();
    const voice = container.querySelector('[data-testid="hero-voice-reference"]') as HTMLElement;
    expect(button(voice, 'Создать кандидатов')).toBeUndefined();
    expect(button(voice, 'Загрузить свой')).toBeUndefined();
    expect(voice.textContent).toContain('Чтобы создать или загрузить другой, сначала открепите его.');
  });

  it('pinning is explicit and only for ready + passed; the pinned one is not offered again', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [
      ready('c1.wav', { pinned: true }),
      ready('c2.wav'),
      ready('c3.wav', { verification: 'failed', verification_problems: ['asr_mismatch'] }),
      { name: 'c4.wav', status: 'pending', source: 'designed', pinned: false },
      { name: 'c5.wav', status: 'failed', source: 'designed', error: 'worker timeout', pinned: false },
    ] }));
    const { container } = await openShopWomen();
    await waitFor(() => expect(container.querySelectorAll('.hero-ref__candidate').length).toBe(4));
    const cand = (name: string) => container.querySelector(`[data-candidate="${name}"]`) as HTMLElement;
    expect(button(cand('c3.wav'), 'Сделать референсом')).toBeUndefined();
    expect(cand('c3.wav').textContent).toContain('проверка не пройдена: asr_mismatch');
    expect(button(cand('c4.wav'), 'Сделать референсом')).toBeUndefined();
    expect(cand('c4.wav').textContent).toContain('создаётся…');
    expect(button(cand('c4.wav'), 'Удалить')).toBeUndefined(); // a pending one is not deleted
    expect(cand('c5.wav').textContent).toContain('не удалось: worker timeout');
    fireEvent.click(button(cand('c2.wav'), 'Сделать референсом'));
    await waitFor(() => expect(mock('pinVoiceReference')).toHaveBeenCalledWith('b1', 'shop_women', 'c2.wav', undefined));
  });

  it('no reference yet: the hint says listen, then «Сделать референсом»', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [ready('c2.wav')] }));
    const { container } = await openShopWomen();
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-choose-hint"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="hero-ref-choose-hint"]')!.textContent)
      .toBe('Референса пока нет. Прослушайте кандидатов и нажмите «Сделать референсом» у подходящего.');
    expect(button(container.querySelector('[data-candidate="c2.wav"]') as HTMLElement, 'Сделать референсом')).toBeDefined();
  });

  it('a pinned reference: no choose hint', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [ready('c2.wav')] }));
    const { container } = await openYura();
    await waitFor(() => expect(container.querySelector('[data-candidate="c2.wav"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="hero-ref-choose-hint"]')).toBeNull();
  });

  it('a failed candidate shows what was heard with the differences, and «Использовать всё равно» pins it after a confirmation', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [
      ready('c3.wav', {
        verification: 'failed', verification_problems: ['transcript_mismatch'], overridable: true,
        asr_transcript: 'В вечер опускался … не громкая музыка.', transcript_cer: 0.0211, transcript_cer_max: 0.05,
        transcript_diff: [{ op: 'insert', text: 'В' }, { op: 'equal', text: 'вечер опускался' }, { op: 'insert', text: 'не громкая' }, { op: 'delete', text: 'негромкая' }, { op: 'equal', text: 'музыка.' }],
      }),
      ready('c4.wav', { verification: 'failed', verification_problems: ['too_short'], overridable: false, asr_transcript: 'Коротко.' }),
    ] }));
    const { container } = await openShopWomen();
    await waitFor(() => expect(container.querySelector('[data-candidate="c3.wav"]')).not.toBeNull());
    const c3 = container.querySelector('[data-candidate="c3.wav"]') as HTMLElement;
    const heard = c3.querySelector('[data-testid="hero-ref-heard"]') as HTMLElement;
    expect([...heard.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['В', 'не громкая']);
    expect([...heard.querySelectorAll('del')].map((m) => m.textContent)).toEqual(['негромкая']);
    expect(heard.textContent).toContain('расхождение 2.1 % при пороге 5.0 %');
    expect(button(c3, 'Сделать референсом')).toBeUndefined();
    // format / duration problems are never overridden; the heard text is still shown
    const c4 = container.querySelector('[data-candidate="c4.wav"]') as HTMLElement;
    expect(button(c4, 'Использовать всё равно')).toBeUndefined();
    expect(c4.textContent).toContain('Распознано: Коротко.');

    fireEvent.click(button(c3, 'Использовать всё равно'));
    expect(mock('pinVoiceReference')).not.toHaveBeenCalled();            // the click only opens the confirmation
    const dialog = container.querySelector('[data-testid="hero-ref-override-confirm"]') as HTMLButtonElement;
    expect(dialog).not.toBeNull();
    expect(container.textContent).toContain('Автоматическая проверка не пройдена');
    fireEvent.click(button(container.querySelector('.modal') as HTMLElement, 'Отмена'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-override-confirm"]')).toBeNull());
    expect(mock('pinVoiceReference')).not.toHaveBeenCalled();

    fireEvent.click(button(c3, 'Использовать всё равно'));
    fireEvent.click(container.querySelector('[data-testid="hero-ref-override-confirm"]') as HTMLButtonElement);
    await waitFor(() => expect(mock('pinVoiceReference')).toHaveBeenCalledWith('b1', 'shop_women', 'c3.wav', undefined, true));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-override-confirm"]')).toBeNull());
  });

  it('verdict review: «Сделать референсом» stays, with a yellow «Проверьте: <причина>»; retry_needed on the tail: no pin, no override, seconds shown', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [
      ready('c1.wav', { verdict: 'approved', verdict_warnings: [] }),
      ready('c2.wav', {
        verdict: 'review', verdict_warnings: ['transcript_review', 'tail_review'],
        asr_transcript: 'Вечер … звучала музыка.', transcript_cer: 0.0704, transcript_cer_max: 0.05,
        transcript_diff: [{ op: 'equal', text: 'Вечер' }, { op: 'delete', text: 'негромкая' }, { op: 'equal', text: 'музыка.' }],
        tail_check: { status: 'review', raw_sec: 1.04, excess_sec: 0.64, extra_words: [] },
      }),
      ready('c3.wav', {
        verification: 'failed', verdict: 'retry_needed', verification_problems: ['tail_excess'], overridable: false,
        tail_check: { status: 'retry_needed', raw_sec: 2, excess_sec: 1.6, extra_words: ['Угу.'] },
      }),
    ] }));
    const { container } = await openShopWomen();
    await waitFor(() => expect(container.querySelector('[data-candidate="c2.wav"]')).not.toBeNull());
    const cand = (name: string) => container.querySelector(`[data-candidate="${name}"]`) as HTMLElement;
    // approved — as passed, no yellow line
    expect(cand('c1.wav').textContent).toContain('проверка пройдена');
    expect(cand('c1.wav').querySelector('[data-testid="hero-ref-review"]')).toBeNull();
    // review — yellow reasons + the heard text, pinned without override
    const c2 = cand('c2.wav');
    expect(c2.textContent).toContain('проверьте');
    expect(c2.querySelector('.hero-ref__state--review')).not.toBeNull();
    expect(c2.querySelector('[data-testid="hero-ref-review"]')!.textContent)
      .toBe('Проверьте: текст расходится на 7.0 % (без пометки — до 5.0 %); после последнего слова 1.0 с тишины или шума');
    expect(c2.querySelector('[data-testid="hero-ref-heard"]')).not.toBeNull();
    expect(button(c2, 'Использовать всё равно')).toBeUndefined();
    // retry_needed on the tail — as failed, never overridden
    const c3 = cand('c3.wav');
    expect(c3.textContent).toContain('проверка не пройдена: tail_excess');
    expect(c3.querySelector('[data-testid="hero-ref-verdict-notes"]')!.textContent).toBe('после последнего слова лишнее «Угу.», 2.0 с');
    expect(button(c3, 'Сделать референсом')).toBeUndefined();
    expect(button(c3, 'Использовать всё равно')).toBeUndefined();
    fireEvent.click(button(c2, 'Сделать референсом'));
    await waitFor(() => expect(mock('pinVoiceReference')).toHaveBeenCalledWith('b1', 'shop_women', 'c2.wav', undefined));
  });

  it('a reference pinned past the check is marked «подтверждён вручную»', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [], reference_verification_override: true }));
    const { container } = await openYura();
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-override-badge"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="hero-ref-override-badge"]')!.textContent).toBe('подтверждён вручную');
  });

  it('a candidate is deleted by an explicit click', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [ready('c2.wav')] }));
    const { container } = await openShopWomen();
    await waitFor(() => expect(container.querySelector('[data-candidate="c2.wav"]')).not.toBeNull());
    fireEvent.click(button(container.querySelector('[data-candidate="c2.wav"]') as HTMLElement, 'Удалить'));
    await waitFor(() => expect(mock('deleteVoiceCandidate')).toHaveBeenCalledWith('b1', 'shop_women', 'c2.wav'));
  });

  it('upload is a command too: the form carries client_action from the user event', async () => {
    const { container } = await openShopWomen();
    fireEvent.input(container.querySelector('.hero-ref__upload-text input') as HTMLInputElement, { target: { value: 'Мы закрыты.' } });
    expect(container.querySelector('.hero-ref__upload-text')?.textContent).toContain('Текст в загружаемой записи');
    const input = container.querySelector('[data-testid="hero-ref-upload-input"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'me.wav', { type: 'audio/wav' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
    await waitFor(() => expect(mock('uploadVoiceCandidate')).toHaveBeenCalledTimes(1));
    const [bookId, heroId, sent, text, action] = mock('uploadVoiceCandidate').mock.calls[0];
    expect([bookId, heroId, sent, text]).toEqual(['b1', 'shop_women', file, 'Мы закрыты.']);
    expect(action).toMatchObject({ kind: 'user_click', source: 'hero_card.voice_upload' });
    expect(typeof action.action_id).toBe('string');
  });

  it('while a command runs the list is re-read every 3 s — the poll starts nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let calls = 0;
      mock('listVoiceCandidates').mockImplementation(async () => {
        calls += 1;
        return calls < 3 ? { candidates: [{ name: 'c4.wav', status: 'pending', pinned: false }], pending: true } : { candidates: [ready('c4.wav')], pending: false };
      });
      const { container } = await openShopWomen();
      await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-pending"]')).not.toBeNull());
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(2900);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(200);
      await waitFor(() => expect(calls).toBe(2));
      await vi.advanceTimersByTimeAsync(3100);
      await waitFor(() => expect(calls).toBe(3));
      await vi.advanceTimersByTimeAsync(10000);
      expect(calls).toBe(3); // no longer pending → no more polls
      expect(mock('designVoiceCandidates')).not.toHaveBeenCalled();
      expect(mock('uploadVoiceCandidate')).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reference_outdated is shown in the block header', async () => {
    const stale: Hero = { ...yura, voice: { ...yura.voice!, reference_outdated: true } };
    const { container } = mount([stale, narrator]);
    fireEvent.click(tile(container, 'Юра'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-outdated"]')?.textContent).toBe('Голос изменился — референс устарел'));
    expect(container.querySelector('.hero-ref__head [data-testid="hero-ref-outdated"]')).not.toBeNull();
  });

  it('a stale reference is muted and locks nothing: «Перегенерировать» sends the one design command of this click, the old file stays', async () => {
    const stale: Hero = { ...yura, voice: { ...yura.voice!, reference_outdated: true, reference_freshness: 'stale', reference_warning: 'reference_passport_changed' } };
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [ready('c2.wav')], reference_outdated: true }));
    const { container } = mount([stale, narrator]);
    fireEvent.click(tile(container, 'Юра'));
    const voice = () => container.querySelector('[data-testid="hero-voice-reference"]') as HTMLElement;
    await waitFor(() => expect(button(voice(), 'Перегенерировать')).toBeDefined());
    expect(voice().querySelector('.hero-ref__pinned--stale audio')).not.toBeNull();
    expect(voice().textContent).not.toContain('сначала открепите');
    await waitFor(() => expect(button(voice(), 'Сделать референсом')).toBeDefined());
    expect(mock('designVoiceCandidates')).not.toHaveBeenCalled();
    fireEvent.click(button(voice(), 'Перегенерировать'));
    await waitFor(() => expect(mock('designVoiceCandidates')).toHaveBeenCalledTimes(1));
    expect(mock('designVoiceCandidates').mock.calls[0][2]).toMatchObject({ kind: 'user_click', source: 'hero_card.voice_design' });
    expect(mock('clearVoiceReference')).not.toHaveBeenCalled();
    expect(mock('deleteVoiceCandidate')).not.toHaveBeenCalled();
  });

  it('an uploaded sample with a changed voice text: only the warning, it stays pinned', async () => {
    const own: Hero = { ...yura, voice: { ...yura.voice!, reference_freshness: 'user_uploaded', reference_warning: 'reference_passport_changed' } };
    const { container } = mount([own, narrator]);
    fireEvent.click(tile(container, 'Юра'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-passport-changed"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="hero-ref-outdated"]')).toBeNull();
    expect(container.querySelector('.hero-ref__pinned--stale')).toBeNull();
  });

  it('a server without reference endpoints degrades the block, not the card', async () => {
    mock('listVoiceCandidates').mockRejectedValue(new ApiError('Not Found', 404));
    const { container } = await openYura();
    await waitFor(() => expect(container.textContent).toContain('Референсы голоса на этом сервере пока недоступны.'));
    expect(container.querySelector('.hero-sheet__error')).toBeNull();
    expect(fieldByLabel(container, 'тембр').value).toContain('warm low baritone');
  });

  it('a book without references on this server (book_without_build / book_not_v2 / orch_v2_disabled) degrades the block too', async () => {
    for (const [status, code] of [[409, 'book_without_build'], [409, 'book_not_v2'], [503, 'orch_v2_disabled']] as const) {
      mock('listVoiceCandidates').mockRejectedValueOnce(new ApiError('m', status, code, { error: code, code, message: 'm' }));
      const { container } = await openYura();
      await waitFor(() => expect(container.textContent).toContain('Референсы голоса на этом сервере пока недоступны.'));
      expect(container.querySelector('.hero-sheet__error')).toBeNull();
      cleanup();
    }
  });

  it('with a pinned reference the manner hint says it no longer shapes the sound', async () => {
    const { container } = await openYura();
    expect(container.textContent).toContain('манера на звук не влияет');
    cleanup();
    const free = mount([shopWomen, narrator]);
    fireEvent.click(tile(free.container, 'Женщина в будочке'));
    await waitFor(() => expect(free.container.querySelector('.hero-sheet')).not.toBeNull());
    expect(free.container.textContent).not.toContain('манера на звук не влияет');
  });

  it('a missing reference file is shown instead of the player', async () => {
    const lost: Hero = { ...yura, voice: { ...yura.voice!, reference_state: 'missing' } };
    const { container } = mount([lost, narrator]);
    fireEvent.click(tile(container, 'Юра'));
    await waitFor(() => expect(container.querySelector('.hero-badge--missing')?.textContent).toBe('файл не найден'));
    expect(container.querySelector('.hero-ref__pinned audio')).toBeNull();
  });

  it('the narrator has a voice only: no passport, habits, references or delete', async () => {
    const { container } = mount();
    fireEvent.click(tile(container, 'Диктор'));
    await waitFor(() => expect(container.querySelector('.hero-sheet')).not.toBeNull());
    const titles = [...container.querySelectorAll('.hero-section__title')].map((n) => n.textContent);
    expect(titles).toEqual(['Голос']);
    expect(container.querySelector('.hero-looks')).toBeNull();
    expect(button(container, 'Удалить героя')).toBeUndefined();
    expect(button(container, 'Убрать')).toBeUndefined();
  });

  it('delete asks for confirmation and returns to the grid', async () => {
    const { container, onChanged } = await openYura();
    fireEvent.click(button(container, 'Удалить героя'));
    expect(mock('deleteHero')).not.toHaveBeenCalled();
    fireEvent.click(button(document.querySelector('.modal') as HTMLElement, 'Удалить'));
    await waitFor(() => expect(mock('deleteHero')).toHaveBeenCalledWith('b1', 'yura'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(container.querySelector('.hero-grid')).not.toBeNull();
  });
});

describe('hero looks', () => {
  async function openYura() {
    const view = mount();
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(view.container.querySelector('.hero-looks')).not.toBeNull());
    return view;
  }
  const slot = (c: Element, name: string): HTMLElement =>
    [...c.querySelectorAll<HTMLElement>('.hero-look-slot')].find((el) => el.textContent?.includes(name))!;
  const stat = (c: Element, field: string): HTMLElement => c.querySelector(`.hero-look-stat[data-field="${field}"]`)!;

  it('shows a portrait for the base and every look, with state and «как базовый»', async () => {
    const view = mount([yuraWithPortraits]);
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(view.container.querySelector('[data-testid="look-portraits"]')).not.toBeNull());
    const cards = [...view.container.querySelectorAll('.hero-look-portrait')];
    expect(cards.map((c) => c.getAttribute('data-look'))).toEqual(['base', 'coat', 'beard', 'scar']);
    expect(cards[1].textContent).toContain('как базовый');      // Р10: coat uses the base portrait
    expect(cards[2].textContent).toContain('готов');
    expect(cards[3].textContent).toContain('Внешность изменилась — референс устарел');
    expect(cards[3].querySelector('img')?.className).toContain('hero-ref-stale');
    expect(cards[2].querySelector('img')?.className).not.toContain('hero-ref-stale');
  });

  it('candidates: human verdicts, the uploaded badge and one explicit generation command', async () => {
    mock('listImageCandidates').mockImplementation(async () => ({ ...imageCandidatesFixture, reference: null, reference_state: null }));
    const view = mount([yuraWithPortraits]);
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(view.container.querySelector('[data-testid="look-portraits"]')).not.toBeNull());
    fireEvent.click(view.container.querySelector('.hero-look-portrait[data-look="beard"]') as HTMLElement);
    await waitFor(() => expect(view.container.querySelector('[data-testid="image-candidates"]')).not.toBeNull());
    await waitFor(() => expect(mock('listImageCandidates')).toHaveBeenCalledWith('b1', 'yura', 'beard'));
    const block = view.container.querySelector('[data-testid="image-candidates"]') as HTMLElement;
    expect(block.textContent).toContain('проверка пройдена');
    expect(block.textContent).toContain('лицо слишком мелкое');
    expect(block.textContent).toContain('загружено, без проверки');
    expect(block.textContent).toContain('Использовать всё равно');
    fireEvent.click(button(block, 'Создать портреты'));
    await waitFor(() => expect(mock('createImageCandidates')).toHaveBeenCalledTimes(1));
    const [bookId, heroId, look, action] = mock('createImageCandidates').mock.calls[0];
    expect([bookId, heroId, look]).toEqual(['b1', 'yura', 'beard']);
    expect(action).toMatchObject({ kind: 'user_click', source: 'hero_card.image_design' });
  });

  // ── portrait candidates: review of 12.12 against the routes of deploy-f91f64d ──
  const look = async (heroData: Hero, lookId: string) => {
    const view = mount([heroData]);
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(view.container.querySelector('[data-testid="look-portraits"]')).not.toBeNull());
    fireEvent.click(view.container.querySelector(`.hero-look-portrait[data-look="${lookId}"]`) as HTMLElement);
    const block = () => view.container.querySelector(`[data-testid="image-candidates"][data-look="${lookId}"]`) as HTMLElement;
    await waitFor(() => expect(block()).not.toBeNull());
    return { ...view, block };
  };
  const imageWrites = ['createImageCandidates', 'uploadImageCandidate', 'deleteImageCandidate', 'pinImageReference', 'clearImageReference', 'resetImageReference'] as const;

  it('the pinned portrait shows the verdict of its candidate; opening sends no command', async () => {
    mock('listImageCandidates').mockImplementation(async () => ({
      ...imageCandidatesFixture, candidates: [{ ...imageCandidatesFixture.candidates[0], pinned: true }],
    }));
    const { block } = await look(yuraWithPortraits, 'beard');
    await waitFor(() => expect(block().querySelector('[data-testid="hero-img-pinned-verdict"]')?.textContent).toBe('m-1-1 · проверка пройдена'));
    expect(block().textContent).not.toContain('Кандидатов нет');
    expect(button(block(), 'Создать портреты')).toBeUndefined(); // state ok → 409 reference_locked
    expect(button(block(), 'Снять')).toBeDefined();
    imageWrites.forEach((w) => expect(mock(w)).not.toHaveBeenCalled());
  });

  it('an outdated portrait does not lock the commands (the server locks only state ok)', async () => {
    mock('listImageCandidates').mockImplementation(async () => ({ ...imageCandidatesFixture, reference_state: 'outdated' }));
    const { block } = await look(yuraWithPortraits, 'scar');
    await waitFor(() => expect(button(block(), 'Перегенерировать')).toBeDefined());
    expect(block().textContent).toContain('Внешность изменилась — референс устарел');
    expect(block().querySelector('img.hero-img-cands__pinned.hero-ref-stale')).not.toBeNull();
    fireEvent.click(button(block(), 'Перегенерировать'));
    await waitFor(() => expect(mock('createImageCandidates')).toHaveBeenCalledTimes(1));
    expect(mock('clearImageReference')).not.toHaveBeenCalled();
    expect(mock('deleteImageCandidate')).not.toHaveBeenCalled();
  });

  it('an uploaded portrait with a changed appearance: only the warning', async () => {
    mock('listImageCandidates').mockImplementation(async () => ({ ...imageCandidatesFixture, reference_freshness: 'user_uploaded', reference_warning: 'reference_passport_changed' }));
    const { block } = await look(yuraWithPortraits, 'beard');
    await waitFor(() => expect(block().querySelector('[data-testid="hero-img-passport-changed"]')).not.toBeNull());
    expect(block().querySelector('.hero-ref-stale')).toBeNull();
    expect(button(block(), 'Снять')).toBeDefined();
  });

  it('Р10: a look on the base appearance offers no series and no unpin — with or without a base portrait', async () => {
    const base = yuraWithPortraits.image_refs![0];
    mock('listImageCandidates').mockImplementation(async () => ({ candidates: [], pending: false, ref_look: 'base', reference: base, reference_state: 'ok' }));
    const a = await look(yuraWithPortraits, 'coat');
    await waitFor(() => expect(a.block().querySelector('img')).not.toBeNull());
    expect(button(a.block(), 'Снять')).toBeUndefined();
    expect(button(a.block(), 'Создать портреты')).toBeUndefined();
    cleanup();
    mock('listImageCandidates').mockImplementation(async () => ({ candidates: [], pending: false, ref_look: 'base', reference: null, reference_state: null }));
    const b = await look({ ...yuraWithPortraits, image_refs: [] }, 'coat');
    await waitFor(() => expect(b.block().textContent).toContain('использует портрет базового'));
    expect(button(b.block(), 'Создать портреты')).toBeUndefined();
  });

  it('a review candidate says why (the reason is in warnings)', async () => {
    const c = { ...imageCandidatesFixture.candidates[0], verdict: 'review', warnings: ['face_share_review'] };
    mock('listImageCandidates').mockImplementation(async () => ({ ...imageCandidatesFixture, candidates: [c], reference: null, reference_state: null }));
    const { block } = await look(yuraWithPortraits, 'beard');
    await waitFor(() => expect(block().textContent).toContain('посмотрите: лицо мелковато'));
  });

  it('«Использовать всё равно» pins only after the confirmation, with override', async () => {
    mock('listImageCandidates').mockImplementation(async () => ({ ...imageCandidatesFixture, reference: null, reference_state: null }));
    const { block, container } = await look(yuraWithPortraits, 'beard');
    await waitFor(() => expect(button(block(), 'Использовать всё равно')).toBeDefined());
    fireEvent.click(button(block(), 'Использовать всё равно'));
    const confirm = await waitFor(() => {
      const el = (container.ownerDocument as Document).querySelector('[data-testid="hero-img-override-confirm"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(mock('pinImageReference')).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(mock('pinImageReference')).toHaveBeenCalledWith('b1', 'yura', 'beard', 'm-1-2', true));
  });

  it('polls every 3 s only while pending: survives a failed read, stops at the end and on close', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const list = mock('listImageCandidates');
      const idle = { ...imageCandidatesFixture, reference: null, reference_state: null };
      let answer: () => Promise<unknown> = async () => ({ ...idle, pending: true });
      list.mockImplementation(() => answer());
      const a = await look(yuraWithPortraits, 'beard');
      await waitFor(() => expect(a.block().querySelector('[data-testid="hero-img-pending"]')).not.toBeNull());
      const n = list.mock.calls.length;
      answer = async () => { throw new Error('network'); };
      await vi.advanceTimersByTimeAsync(3100);
      expect(list.mock.calls.length).toBe(n + 1);
      answer = async () => ({ ...idle, pending: false });
      await vi.advanceTimersByTimeAsync(3100);
      expect(list.mock.calls.length).toBe(n + 2); // the failed read did not stop it
      await vi.advanceTimersByTimeAsync(10000);
      expect(list.mock.calls.length).toBe(n + 2); // pending over → no more reads
      cleanup();

      answer = async () => ({ ...idle, pending: true });
      const b = await look(yuraWithPortraits, 'beard');
      await waitFor(() => expect(b.block().querySelector('[data-testid="hero-img-pending"]')).not.toBeNull());
      cleanup();
      const closed = list.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10000);
      expect(list.mock.calls.length).toBe(closed); // card closed → no more reads
    } finally { vi.useRealTimers(); }
  });

  it('a late answer of the previous look is not shown under the next one', async () => {
    let late: (v: unknown) => void = () => {};
    mock('listImageCandidates').mockImplementation((_b: string, _h: string, l: string) => (l === 'beard'
      ? new Promise((res) => { late = res; })
      : Promise.resolve({ candidates: [], pending: false, reference: null, reference_state: null })));
    const { container } = await look(yuraWithPortraits, 'beard');
    fireEvent.click(container.querySelector('.hero-look-portrait[data-look="base"]') as HTMLElement);
    await waitFor(() => expect(container.querySelector('[data-testid="image-candidates"]')?.getAttribute('data-look')).toBe('base'));
    late({ ...imageCandidatesFixture, reference: null, reference_state: null });
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('[data-candidate]')).toBeNull();
  });

  it('slots: the base first, then the looks with where they are used', async () => {
    const { container } = await openYura();
    const slots = [...container.querySelectorAll('.hero-look-slot')].map((s) => s.textContent);
    expect(slots).toEqual(['Базовыйглобальный паспорт', 'В пальтомест: 1', 'С бородоймест: 1', 'Новый облик']);
  });

  it('the base look is read-only and has nothing highlighted', async () => {
    const { container } = await openYura();
    expect(container.querySelectorAll('.hero-look-stat--changed').length).toBe(0);
    expect(stat(container, 'clothes').textContent).toContain('worn brown leather jacket');
    expect(container.querySelector('.hero-look textarea')).toBeNull();
    expect(container.querySelector('.hero-look__places')?.textContent).toContain('Дома'); // scene forced back to base
  });

  it('a look highlights the changed fields and keeps the base value visible', async () => {
    const { container } = await openYura();
    fireEvent.click(slot(container, 'В пальто'));
    expect([...container.querySelectorAll('.hero-look-stat--changed')].map((e) => e.getAttribute('data-field'))).toEqual(['clothes', 'video_tokens']);
    expect(stat(container, 'clothes').textContent).toContain('базовое: worn brown leather jacket');
    expect(stat(container, 'appearance').querySelector('textarea')!.getAttribute('placeholder')).toContain('short dark hair');
    // The selected look shows its pinned portrait (Р10: the base one for «В пальто»).
    expect(container.querySelector('.hero-look__image img')).toBeTruthy();
  });

  it('«where in effect» goes to the chapter or scene', async () => {
    const { container, onNavigate } = await openYura();
    fireEvent.click(slot(container, 'С бородой'));
    fireEvent.click(button(container.querySelector('.hero-look__places')!, 'Глава 3 — Зима · Сцена 1'));
    expect(onNavigate).toHaveBeenCalledWith('ch-000003', 'sc-000031');
    fireEvent.click(slot(container, 'В пальто'));
    fireEvent.click(button(container.querySelector('.hero-look__places')!, 'Глава 2'));
    expect(onNavigate).toHaveBeenCalledWith('ch-000002', null);
  });

  it('saving a look sends only its changes; rename is the same PATCH', async () => {
    const { container, onChanged } = await openYura();
    fireEvent.click(slot(container, 'В пальто'));
    expect(button(container, 'Сохранить облик').disabled).toBe(true);
    fireEvent.input(fieldByLabel(container.querySelector('.hero-look')!, 'название'), { target: { value: 'В сером пальто' } });
    fireEvent.input(stat(container, 'appearance').querySelector('textarea')!, { target: { value: 'grey temples' } });
    fireEvent.click(button(container, 'Сохранить облик'));
    await waitFor(() => expect(mock('patchLook')).toHaveBeenCalledWith('b1', 'yura', 'coat', { label: 'В сером пальто', 'fields.appearance': 'grey temples' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mock('patchHero')).not.toHaveBeenCalled();
  });

  it('a look cannot be saved empty', async () => {
    const { container } = await openYura();
    fireEvent.click(slot(container, 'С бородой'));
    fireEvent.input(stat(container, 'appearance').querySelector('textarea')!, { target: { value: '' } });
    expect(container.textContent).toContain('Облик должен менять хотя бы одно поле.');
    expect(button(container, 'Сохранить облик').disabled).toBe(true);
  });

  it('create: label + at least one field; the new look is selected', async () => {
    const { container } = await openYura();
    fireEvent.click(slot(container, 'Новый облик'));
    const modal = document.querySelector('.modal')!;
    expect(button(modal, 'Сохранить').disabled).toBe(true);
    fireEvent.input(fieldByLabel(modal, 'название'), { target: { value: 'Раненый' } });
    expect(button(modal, 'Сохранить').disabled).toBe(true);
    fireEvent.input(fieldByLabel(modal, 'внешность'), { target: { value: 'bandaged left arm' } });
    fireEvent.input(fieldByLabel(modal, 'id'), { target: { value: 'base' } });
    expect(modal.textContent).toContain('Id «base» занят базовым паспортом.');
    fireEvent.input(fieldByLabel(modal, 'id'), { target: { value: '' } });
    fireEvent.click(button(modal, 'Сохранить'));
    await waitFor(() => expect(mock('createLook')).toHaveBeenCalledWith('b1', 'yura', { label: 'Раненый', fields: { appearance: 'bandaged left arm' } }));
  });

  it('assign: scenes are offered only where the hero takes part; the diff is sent', async () => {
    const { container } = await openYura();
    fireEvent.click(slot(container, 'В пальто'));
    fireEvent.click(button(container, 'Назначить'));
    const modal = document.querySelector('.modal')!;
    const rows = [...modal.querySelectorAll<HTMLLabelElement>('.hero-assign__row')];
    expect(rows.map((r) => r.textContent)).toEqual(['Пролог', 'Сцена 1', 'Глава 2', 'Сцена 1', 'Дома', 'Глава 3 — Зима', 'Сцена 1']);
    const box = (i: number) => rows[i].querySelector('input') as HTMLInputElement;
    expect(rows.map((_, i) => box(i).checked)).toEqual([false, false, true, false, false, false, false]);
    fireEvent.click(box(2)); // release chapter 2
    fireEvent.click(box(5)); // assign chapter 3
    fireEvent.click(button(modal, 'Применить'));
    await waitFor(() => expect(mock('assignLook')).toHaveBeenCalledTimes(2));
    expect(mock('assignLook').mock.calls).toEqual([
      ['b1', 'yura', null, { chapters: ['ch-000002'], scenes: [] }],
      ['b1', 'yura', 'coat', { chapters: ['ch-000003'], scenes: [] }],
    ]);
  });

  it('delete asks first and says how many places lose the look', async () => {
    const { container } = await openYura();
    fireEvent.click(slot(container, 'В пальто'));
    fireEvent.click(button(container, 'Удалить облик'));
    const modal = document.querySelector('.modal')!;
    expect(modal.textContent).toContain('мест: 1');
    expect(mock('deleteLook')).not.toHaveBeenCalled();
    fireEvent.click(button(modal, 'Удалить'));
    await waitFor(() => expect(mock('deleteLook')).toHaveBeenCalledWith('b1', 'yura', 'coat'));
  });

  it('a hero without a passport has no looks section', async () => {
    const { container } = mount();
    fireEvent.click(tile(container, 'Женщина в будочке'));
    await waitFor(() => expect(container.querySelector('.hero-sheet')).not.toBeNull());
    expect(container.querySelector('.hero-looks')).toBeNull();
  });
});



describe('AUTO_VOICE_REFERENCE.md — automatic voice in the grid and the card', () => {
  const autoYura = (verdict: 'approved' | 'review'): Hero => ({
    ...yura, voice: { ...yura.voice, reference: { ...yura.voice!.reference!, origin: 'auto', verdict } },
  } as Hero);
  const open = async (h: Hero) => {
    const view = mount([h, narrator, shopWomen]);
    fireEvent.click(tile(view.container, 'Юра'));
    await waitFor(() => expect(mock('listVoiceCandidates')).toHaveBeenCalledWith('b1', 'yura'));
    return view;
  };

  it('grid: a dot on the tile — review is its own colour; a person\'s reference has none', () => {
    const { container } = mount([autoYura('review'), narrator, shopWomen]);
    const dot = tile(container, 'Юра').querySelector('[data-testid="hero-tile-auto"]')!;
    expect(dot.className).toContain('hero-tile__auto--review');
    cleanup();
    const plain = mount();
    expect(tile(plain.container, 'Юра').querySelector('[data-testid="hero-tile-auto"]')).toBeNull();
  });

  it('card: «создан автоматически», «прослушайте», «Заменить» unpins', async () => {
    const { container } = await open(autoYura('review'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-auto"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="hero-ref-auto"]')!.textContent).toBe('создан автоматически');
    expect(container.querySelector('[data-testid="hero-ref-listen"]')!.textContent).toBe('прослушайте');
    fireEvent.click(button(container, 'Заменить'));
    await waitFor(() => expect(mock('clearVoiceReference')).toHaveBeenCalledWith('b1', 'yura'));
  });

  it('card: a broken reference offers «Создать заново» → POST auto-reset', async () => {
    mock('listVoiceCandidates').mockImplementation(async () => ({ candidates: [], reference_broken: true }));
    const { container } = await open(yura);
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-recreate"]')).not.toBeNull());
    fireEvent.click(container.querySelector('[data-testid="hero-ref-recreate"]') as HTMLElement);
    await waitFor(() => expect(mock('resetAutoVoice')).toHaveBeenCalledWith('b1', 'yura'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-reset-done"]')).not.toBeNull());
  });

  it('card: «Перегенерировать N сцен» sends the affected scenes as a generation command', async () => {
    const affected = { count: 2, scenes: [{ chapter_id: 'ch1', scene_id: 's1', video_ready: true }, { chapter_id: 'ch1', scene_id: 's2', video_ready: false }], layers: ['audio', 'video'] };
    mock('voiceAffected').mockImplementation(async () => affected);
    const { container } = await open(autoYura('approved'));
    await waitFor(() => expect(container.querySelector('[data-testid="hero-ref-regenerate"]')).not.toBeNull());
    const btn = container.querySelector('[data-testid="hero-ref-regenerate"]') as HTMLElement;
    expect(btn.textContent).toBe('Перегенерировать 2 сцен');
    fireEvent.click(btn);
    await waitFor(() => expect(mock('regenerateAffected')).toHaveBeenCalledWith('b1', affected, expect.any(String)));
  });
});
