// @vitest-environment happy-dom
// Быстрый блок и чипы кадра (EDITOR_LAYOUT_V2.md §4): the rows, what «Модуль»
// does not repeat (П2), «Ещё» of a page, the unfolded form of the desktop.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';
import type { BookData, BookScene, BookPage } from '../../../api/models';
import { narrator, yura } from '../../heroes/heroFixtures';
import { UnitFields } from '../fields/UnitFields';
import type { FieldForm } from '../fields/InputCard';
import { activateDraft, clearDraft, entryOf, promptLimit, setField } from '../draftStore';
import { tapeBook } from '../tapeFixture';
import { FrameChips } from './FrameChips';
import { PageMore, QuickBlock } from './QuickBlock';
import { chipHeroIds, cutPreview, frameHeroIds, shotOptions } from './quickModel';
import { ShotPicker } from './ShotPicker';
import { resetEditorPlace } from '../editorPlace';

const TARGET = 'unit:ch-0/sc-1/iu0000';
const PAGE = 'page:pg-cover';

const book = (): BookData => {
  const b = tapeBook();
  b.heroes = [structuredClone(yura), structuredClone(narrator)];
  b.locations = { park: { name: 'Парк' }, cafe: { name: 'Кафе' } };
  return b;
};
const sceneOf = (b: BookData): BookScene => b.chapters!.find((c) => c.chapter_id === 'ch-0')!.scenes![0];
const coverOf = (b: BookData): BookPage => b.book!.cover!;
const form = (): FieldForm => ({ isDesktop: false, areaFields: new Map() });

const head = (container: Element, field: string): HTMLButtonElement =>
  container.querySelector(`.quick-field[data-field="${field}"] .quick-field__head`) as HTMLButtonElement;
const type = async (el: HTMLTextAreaElement | HTMLInputElement, value: string): Promise<void> => {
  await act(async () => { fireEvent.input(el, { target: { value } }); });
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.setAttribute('lang', 'ru');
  promptLimit.value = undefined;
  activateDraft('');
  activateDraft('b1');
  clearDraft();
  resetEditorPlace();
});
afterEach(cleanup);

const unitScreen = (b: BookData) => render(
  <>
    <QuickBlock form={form()} target={{ kind: 'unit', bookId: 'b1', chapterId: 'ch-0', scene: sceneOf(b), unit: sceneOf(b).units![0] }} />
    <UnitFields form={form()} chapterId="ch-0" scene={sceneOf(b)} unitIndex={0} timings={null} />
  </>,
);

describe('QuickBlock — модуль', () => {
  it('collapsed; a tap opens the editor, «Готово» closes it', async () => {
    const b = book();
    const view = unitScreen(b);
    expect(view.container.querySelectorAll('[data-draft-key$="|image.prompt"]')).toHaveLength(0);
    expect(head(view.container, 'image.prompt').getAttribute('aria-expanded')).toBe('false');
    expect(view.container.querySelector('.quick-field[data-field="image.prompt"] .quick-field__preview')!.textContent).toBe('Не задано');

    await act(async () => { fireEvent.click(head(view.container, 'image.prompt')); });
    expect(head(view.container, 'image.prompt').getAttribute('aria-expanded')).toBe('true');
    expect(view.container.querySelectorAll('[data-draft-key$="|image.prompt"]')).toHaveLength(1);

    await act(async () => { fireEvent.click(view.container.querySelector('.quick-field[data-field="image.prompt"] .quick-field__done')!); });
    expect(head(view.container, 'image.prompt').getAttribute('aria-expanded')).toBe('false');
    expect(view.container.querySelectorAll('[data-draft-key$="|image.prompt"]')).toHaveLength(0);
  });

  it('П2: «Модуль» does not repeat the fields of the quick block', () => {
    const view = unitScreen(book());
    expect([...view.container.querySelectorAll<HTMLElement>('[data-draft-key]')].map((e) => e.dataset.draftKey!.split('|')[1]))
      .toEqual(['audio.speaker', 'audio.text']);
    expect(view.container.querySelector('[data-draft-key$="|text"]')).toBeNull();
    expect(view.container.querySelector('[data-draft-key$="|image.negative"]')).toBeNull();
  });

  it('the text of the unit is the first row, above the prompt, with a notice under it', () => {
    const b = book();
    sceneOf(b).full_text_in_sync = false;
    const view = render(<QuickBlock form={form()} target={{ kind: 'unit', bookId: 'b1', chapterId: 'ch-0', scene: sceneOf(b), unit: sceneOf(b).units![0] }} />);
    const fields = [...view.container.querySelectorAll<HTMLElement>('.quick-field')].map((e) => e.dataset.field);
    expect(fields.slice(0, 2)).toEqual(['text', 'image.prompt']);
    expect(view.container.querySelector('.quick-field--text')).not.toBeNull();
    const notice = view.container.querySelector('.quick-block > .full-text-notice')!;
    expect(notice.previousElementSibling!.getAttribute('data-field')).toBe('text');
    // one line: a sign, a short text, a text button
    expect(notice.classList.contains('full-text-notice--compact')).toBe(true);
    expect([...notice.children].map((e) => [e.tagName.toLowerCase(), e.textContent])).toEqual([['svg', ''], ['span', 'Текст озвучки правился вручную'], ['button', 'Пересобрать']]);
  });

  it('the unit text keeps its draft key and is edited in the row', async () => {
    const view = unitScreen(book());
    await act(async () => { fireEvent.click(head(view.container, 'text')); });
    await type(view.container.querySelector<HTMLTextAreaElement>(`[data-draft-key="${TARGET}|text"]`)!, 'Новая\nстрока');
    expect(entryOf(TARGET, 'text')).toMatchObject({ value: 'Новая\nстрока' });
  });

  it('the negative is the second field inside the opened prompt; a note marks it when folded', async () => {
    const b = book();
    const view = unitScreen(b);
    const promptRow = view.container.querySelector('.quick-field[data-field="image.prompt"]')!;
    expect(promptRow.querySelector('[data-draft-key$="|image.negative"]')).toBeNull();
    expect(promptRow.querySelector('.quick-field__mark')).toBeNull();

    await act(async () => { fireEvent.click(head(view.container, 'image.prompt')); });
    const negative = view.container.querySelector<HTMLInputElement>(`[data-draft-key="${TARGET}|image.negative"]`)!;
    expect(negative).not.toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="image.prompt"] label')!.textContent).toBe('Негатив');
    await type(negative, 'people');
    expect(entryOf(TARGET, 'image.negative')).toMatchObject({ value: 'people' });
    expect(promptRow.querySelector('.quick-field__mark')).toBeNull(); // the field itself is in sight

    await act(async () => { fireEvent.click(view.container.querySelector('.quick-field[data-field="image.prompt"] .quick-field__done')!); });
    expect(promptRow.querySelector('.quick-field__mark')!.textContent).toBe('+ негатив');
  });

  it('expanded (desktop): every field is open at once, without buttons to fold it', async () => {
    const b = book();
    const view = render(<QuickBlock form={form()} expanded target={{ kind: 'unit', bookId: 'b1', chapterId: 'ch-0', scene: sceneOf(b), unit: sceneOf(b).units![0] }} />);
    expect([...view.container.querySelectorAll<HTMLElement>('[data-draft-key]')].map((e) => e.dataset.draftKey))
      .toEqual([`${TARGET}|text`, `${TARGET}|image.prompt`, `${TARGET}|image.negative`, `${TARGET}|video.action`, `${TARGET}|image.shot`]);
    expect(view.container.querySelector('button.quick-field__head, .quick-field__done')).toBeNull();
  });

  it.each(['text', 'image.prompt', 'video.action', 'image.shot'])('%s: opened — the preview and the counter are gone, closed — they are back', async (field) => {
    promptLimit.value = 1200;
    const b = book();
    Object.assign(sceneOf(b).units![0], { text: 'Текст', image: { prompt: 'Промпт', negative: 'blur', shot: 'wide' }, video: { action: 'Идёт' } });
    const view = unitScreen(b);
    const parts = () => head(view.container, field).querySelectorAll('.quick-field__preview, .quick-field__mark, .quick-field__counter').length;
    const closed = parts();
    expect(closed).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(head(view.container, field)); });
    expect(parts()).toBe(0);
    expect(head(view.container, field).querySelector('.quick-field__label')).not.toBeNull();
    await act(async () => { fireEvent.click(head(view.container, field)); });
    expect(parts()).toBe(closed);
  });

  it('a unit without an id: the prompt to read, nothing to type into', () => {
    const b = book();
    const unit = sceneOf(b).units![0];
    delete unit.id;
    unit.image = { prompt: 'Девушка у окна' };
    const show = () => render(<QuickBlock form={form()} target={{ kind: 'unit', bookId: 'b1', chapterId: 'ch-0', scene: sceneOf(b), unit }} />).container;
    const c = show();
    expect(c.querySelector('.quick-field__readonly')!.textContent).toBe('Девушка у окна');
    expect(c.querySelectorAll('.quick-field')).toHaveLength(1);
    expect(c.querySelector('input, textarea, button, [data-draft-key]')).toBeNull();
    cleanup();
    unit.image = {};
    expect(show().querySelector('.quick-field__readonly')!.textContent).toBe('Не задано');
  });

  it('a second tap on the row closes the editor too', async () => {
    const view = unitScreen(book());
    await act(async () => { fireEvent.click(head(view.container, 'video.action')); });
    expect(head(view.container, 'video.action').getAttribute('aria-expanded')).toBe('true');
    await act(async () => { fireEvent.click(head(view.container, 'video.action')); });
    expect(head(view.container, 'video.action').getAttribute('aria-expanded')).toBe('false');
  });

  it('an edit goes to the draft of the unit; the row shows it with a dot', async () => {
    const view = unitScreen(book());
    await act(async () => { fireEvent.click(head(view.container, 'image.prompt')); });
    await type(view.container.querySelector<HTMLTextAreaElement>(`[data-draft-key="${TARGET}|image.prompt"]`)!, 'Девушка у окна');
    expect(entryOf(TARGET, 'image.prompt')).toMatchObject({ value: 'Девушка у окна' });
    expect(head(view.container, 'image.prompt').querySelector('.quick-field__dot')).not.toBeNull();
    await act(async () => { fireEvent.click(head(view.container, 'image.prompt')); });
    expect(head(view.container, 'image.prompt').querySelector('.quick-field__preview')!.textContent).toBe('Девушка у окна');
  });

  it('the image.prompt counter uses the limit of the server', async () => {
    promptLimit.value = 5;
    const b = book();
    sceneOf(b).units![0].image = { prompt: 'abc' };
    const view = unitScreen(b);
    expect(view.container.querySelector('.quick-field[data-field="image.prompt"] .quick-field__counter')!.textContent).toBe('3/5');
  });

  it('the camera plan is a picker: a custom value stays until it is changed', async () => {
    const b = book();
    sceneOf(b).units![0].image = { shot: 'low_angle' };
    const view = unitScreen(b);
    await act(async () => { fireEvent.click(head(view.container, 'image.shot')); });
    const options = [...view.container.querySelectorAll('.quick-field[data-field="image.shot"] .shot-option')];
    expect(options).toHaveLength(8); // not set, six codes, the custom one
    const custom = view.container.querySelector('.shot-option[data-shot="low_angle"]')!;
    expect(custom.textContent).toBe('low_angle');
    expect(custom.getAttribute('aria-pressed')).toBe('true');

    await act(async () => { fireEvent.click(view.container.querySelector('.shot-option[data-shot="wide"]')!); });
    expect(entryOf(TARGET, 'image.shot')).toMatchObject({ value: 'wide' });
    expect(view.container.querySelector('.shot-option[data-shot="low_angle"]')).toBeNull();
    expect(view.container.querySelector('.shot-option[data-shot="wide"]')!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('QuickBlock — страница', () => {
  const pageScreen = (b: BookData) => render(
    <QuickBlock form={form()} target={{ kind: 'page', bookId: 'b1', page: coverOf(b) }} more={<button type="button" class="command">команда</button>} />,
  );

  it('text, narration text and style are here; voice, «без озвучки», prompt and hold under «Ещё»', async () => {
    const view = pageScreen(book());
    expect(view.container.querySelector('.quick-field[data-field="text"]')).not.toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="audioText"]')).not.toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="style"]')).not.toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="voice"]')).toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="hold"]')).toBeNull();
    await act(async () => { fireEvent.click(view.container.querySelector('.quick-block__more')!); });
    expect(view.container.querySelector('.quick-field[data-field="voice"]')).not.toBeNull();
    expect(view.container.querySelector('.quick-field[data-field="hold"]')).not.toBeNull();
    expect(view.container.querySelector('[data-draft-key="page:pg-cover|noAudio"]')).not.toBeNull();
  });

  it('«Ещё» also holds the commands of the page; on desktop it is a part of its own (the inspector)', async () => {
    const view = pageScreen(book());
    expect(view.container.querySelector('.command')).toBeNull();
    await act(async () => { fireEvent.click(view.container.querySelector('.quick-block__more')!); });
    expect(view.container.querySelector('.quick-block__extra .command')).not.toBeNull();
    cleanup();
    const b = book();
    const desktop = render(<>
      <QuickBlock form={form()} expanded target={{ kind: 'page', bookId: 'b1', page: coverOf(b) }} />
      <PageMore form={form()} expanded page={coverOf(b)} />
    </>);
    expect(desktop.container.querySelector('.quick-block__more')).toBeNull();
    expect([...desktop.container.querySelectorAll<HTMLElement>('[data-draft-key]')].map((e) => e.dataset.draftKey!.split('|')[1]))
      .toEqual(['text', 'audioText', 'style', 'voice', 'noAudio', 'prompt', 'hold']);
  });

  it('the text of a page is multiline however short it is', async () => {
    const view = pageScreen(book());
    await act(async () => { fireEvent.click(head(view.container, 'text')); });
    const el = view.container.querySelector<HTMLTextAreaElement>(`[data-draft-key="${PAGE}|text"]`)!;
    expect(el.tagName).toBe('TEXTAREA');
    await type(el, 'Новый\nтекст');
    expect(entryOf(PAGE, 'text')).toMatchObject({ value: 'Новый\nтекст' });
  });

  it('«без озвучки» disables the narration text and says where the switch is', async () => {
    const b = book();
    coverOf(b).audio = null;
    const view = pageScreen(b);
    const row = view.container.querySelector('.quick-field[data-field="audioText"]')!;
    expect(row.classList.contains('quick-field--off')).toBe(true);
    expect(row.textContent).toContain('Без озвучки: включите под «Ещё»');
  });
});

describe('ShotPicker and frame heroes', () => {
  it('shot options: «Не задан» first, then the six codes in the documented order', () => {
    expect(shotOptions('').map((o) => o.value)).toEqual(['', 'wide', 'medium', 'close', 'detail', 'environment', 'reaction']);
    expect(shotOptions('low_angle').at(-1)).toEqual({ value: 'low_angle', label: 'low_angle', custom: true });
  });

  it('ShotPicker shows a custom value as the selected item', async () => {
    const picked: string[] = [];
    const view = render(<ShotPicker value="top_down" onSelect={(v) => picked.push(v)} />);
    expect(view.container.querySelector('.shot-option--custom')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { fireEvent.click(view.container.querySelector('.shot-option[data-shot="close"]')!); });
    expect(picked).toEqual(['close']);
  });

  it('heroes of the frame: unit.state keys in scene order, else scene.participants', () => {
    const scene = { participants: ['yura', 'mira', 'narrator'] } as BookScene;
    expect(frameHeroIds({ state: { mira: 'calm' } }, scene)).toEqual(['mira']);
    expect(frameHeroIds({ state: { narrator: 'a', yura: 'b', extra: 'c' } }, scene)).toEqual(['yura', 'narrator', 'extra']);
    expect(frameHeroIds({ state: {} }, scene)).toEqual(['yura', 'mira', 'narrator']);
    expect(frameHeroIds({}, scene)).toEqual(['yura', 'mira', 'narrator']);
  });

  it('chips: the narrator is nobody in the picture — neither from unit.state nor from scene.participants', () => {
    const scene = { participants: ['narrator', 'yura', 'storyteller'] } as BookScene;
    const heroes = [narrator, yura, { ...narrator, id: 'storyteller' }];
    expect(chipHeroIds({}, scene, heroes)).toEqual(['yura']);
    expect(chipHeroIds({ state: { narrator: 'a', yura: 'b', storyteller: 'c' } }, scene, heroes)).toEqual(['yura']);
    expect(chipHeroIds({ state: { narrator: 'a' } }, scene, heroes)).toEqual([]); // the frame of the server, not the whole scene
    expect(chipHeroIds({}, scene, [])).toEqual(['yura', 'storyteller']); // no narrator.json: the id is enough
    const view = render(<FrameChips bookId="b1" book={{ heroes }} scene={{ ...scene, location: { id: 'park' } }} unit={null} onOpenHero={() => {}} onOpenLocation={() => {}} />);
    expect([...view.container.querySelectorAll<HTMLElement>('.frame-chip')].map((c) => c.dataset.hero ?? c.dataset.location)).toEqual(['yura', 'park']);
  });

  it('the preview is cut without double punctuation', () => {
    const upTo = (n: number) => (s: string) => [...s].length <= n;
    expect(cutPreview('Никого.', upTo(7))).toBe('Никого.');
    expect(cutPreview('Никого. Тихо.', upTo(8))).toBe('Никого…');
    expect(cutPreview('Никого.\nТихо.', upTo(8))).toBe('Никого…');
    for (const end of [',', '!', '?!', '…', ' —', ':', '...']) expect(cutPreview(`Фонарь${end} и снег идёт`, upTo(7 + end.length))).toBe('Фонарь…');
    expect(cutPreview('Фонарь', upTo(4))).toBe('Фон…');
    expect(cutPreview('Фонарь', () => false)).toBe('…');
  });

  it('FrameChips render heroes and the location; a click opens the card', async () => {
    const b = book();
    sceneOf(b).participants = ['yura', 'mira'];
    sceneOf(b).location = { id: 'park' };
    const onOpenHero = vi.fn();
    const onOpenLocation = vi.fn();
    const view = render(<FrameChips bookId="b1" book={b} scene={sceneOf(b)} unit={sceneOf(b).units![0]}
      onOpenHero={onOpenHero} onOpenLocation={onOpenLocation} />);
    const chips = [...view.container.querySelectorAll('.frame-chip .frame-chip__name')];
    expect(chips.map((c) => c.textContent)).toEqual(['Юра', 'mira', 'Парк']);
    expect(view.container.querySelector('.frame-chip[data-hero="mira"]')!.classList.contains('frame-chip--warn')).toBe(true);

    await act(async () => { fireEvent.click(view.container.querySelector('.frame-chip[data-hero="yura"]')!); });
    expect(onOpenHero).toHaveBeenCalledWith('yura');
    await act(async () => { fireEvent.click(view.container.querySelector('.frame-chip[data-location="park"]')!); });
    expect(onOpenLocation).toHaveBeenCalledWith('park');
  });

  it('FrameChips: unit.state decides the heroes of the frame', () => {
    const b = book();
    sceneOf(b).participants = ['yura', 'narion'];
    const unit = { ...sceneOf(b).units![0], state: { narion: 'calm' } };
    const view = render(<FrameChips bookId="b1" book={b} scene={sceneOf(b)} unit={unit}
      onOpenHero={() => {}} onOpenLocation={() => {}} />);
    expect([...view.container.querySelectorAll('.frame-chip')].map((c) => c.getAttribute('data-hero'))).toEqual(['narion']);
  });

  it('no location id → no location chip', () => {
    const b = book();
    const view = render(<FrameChips bookId="b1" book={b} scene={sceneOf(b)} unit={null}
      onOpenHero={() => {}} onOpenLocation={() => {}} />);
    expect(view.container.querySelector('.frame-chip--place')).toBeNull();
  });
});

describe('the chips stand in one line', () => {
  let style: HTMLStyleElement;
  beforeEach(() => { style = document.createElement('style'); style.textContent = readFileSync('src/styles/base.css', 'utf8'); document.head.append(style); });
  afterEach(() => style.remove());

  it('it scrolls and does not wrap; the location is the last', () => {
    const ids = ['anna', 'yura', 'mira', 'oleg', 'vera', 'ivan', 'olga', 'petr'];
    const { container } = render(<FrameChips bookId="b1" book={null} scene={{ scene_id: 'sc-1', participants: ids, location: { id: 'park' } }}
      onOpenHero={() => {}} onOpenLocation={() => {}} />);
    const line = container.querySelector('.frame-chips')!;
    expect([getComputedStyle(line).flexWrap || 'nowrap', getComputedStyle(line).overflowX]).toEqual(['nowrap', 'auto']);
    expect(getComputedStyle(container.querySelector('.frame-chips__group')!).flexWrap || 'nowrap').toBe('nowrap');
    const chips = [...container.querySelectorAll<HTMLElement>('.frame-chip')];
    expect(chips.map((c) => c.dataset.hero ?? c.dataset.location)).toEqual([...ids, 'park']);
  });
});

describe('the collapsed row', () => {
  it.each([360, 390, 820])('%ipx: the preview of the prompt and of the action keeps its lines, two at most', async (width) => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/base.css', 'utf8');
    document.head.append(style);
    (window as unknown as { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }).happyDOM.setViewport({ width, height: 900 });
    const view = unitScreen(book());
    await act(async () => { setField(TARGET, 'image.prompt', 'Девушка у окна\n\n  Утренний свет ', ''); });
    const preview = head(view.container, 'image.prompt').querySelector('.quick-field__preview')!;
    expect(preview.textContent).toBe('Девушка у окна\nУтренний свет');
    for (const f of ['image.prompt', 'video.action']) {
      expect(getComputedStyle(head(view.container, f).querySelector('.quick-field__preview')!).whiteSpace).toBe('pre-line');
    }
    // happy-dom drops the -webkit-box props from the rule: read the source rules.
    const clamps = [...style.textContent!.matchAll(/([^{}]*quick-field__preview[^{}]*)\{[^}]*-webkit-line-clamp:\s*(\d)/g)].map((m) => m[2]);
    expect(clamps).toEqual(['2', '3']);
    style.remove();
  });

  it.each([390, 820])('%ipx: the unit text preview is clamped to three lines', async (width) => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/base.css', 'utf8');
    document.head.append(style);
    (window as unknown as { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }).happyDOM.setViewport({ width, height: 900 });
    const view = unitScreen(book());
    await act(async () => { setField(TARGET, 'text', 'Первая\nВторая\nТретья\nЧетвёртая', ''); });
    const preview = head(view.container, 'text').querySelector('.quick-field__preview')!;
    expect(getComputedStyle(preview).whiteSpace).toBe('pre-line');
    // happy-dom drops the -webkit-box props from the rule: read the source rule itself.
    expect(style.textContent).toMatch(/\.quick-field--text[^{]*\{[^}]*-webkit-line-clamp:\s*3/);
    style.remove();
  });
});
