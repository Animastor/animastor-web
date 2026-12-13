// @vitest-environment happy-dom
// The editor draft (EDITOR_LAYOUT_V2.md §6): what is sent, in which order, what
// stays after a failure, what comes back after a reload, conflicts, leaving.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

const h = vi.hoisted(() => ({
  calls: [] as Array<[string, unknown]>,
  patch: null as null | ((p: string, b: unknown) => unknown),
  book: null as unknown,
  get: null as null | (() => unknown),
}));

vi.mock('../../state/generateStore', async () => {
  const { signal } = await import('@preact/signals');
  return { bookId: signal('b1') };
});
vi.mock('../../api/client', async (orig) => ({
  ...(await orig<typeof import('../../api/client')>()),
  getJson: vi.fn(async (p: string) => { h.calls.push(['GET', p]); return h.get ? h.get() : structuredClone(h.book); }),
  patchJson: vi.fn(async (p: string, b: unknown) => { h.calls.push([p, b]); return h.patch ? h.patch(p, b) : {}; }),
}));

import { ApiError } from '../../api/client';
import type { BookData } from '../../api/models';
import { bookId } from '../../state/generateStore';
import { narrator, yura } from '../heroes/heroFixtures';
import { ConflictNote, FieldConflict, LeaveBookDialog } from './DraftControls';
import { saveDraft, saveReport } from './draftSave';
import {
  activateDraft, clearDraft, draftBookId, draftCount, draftEntries, entryOf, fieldValue, markBookStale, promptLimit, reconcileDraft, revConflicts, setField,
} from './draftStore';
import { wireEditorDraft } from './draftWiring';
import { confirmLeaveBook } from './leaveBook';
import { tapeBook } from './tapeFixture';

const SCENE = 'scene:ch-0/sc-1', UNIT = 'unit:ch-0/sc-1/iu0000', URL = '/book/b1/scene/ch-0/sc-1';
const scene = (b: BookData) => b.chapters!.find((c) => c.chapter_id === 'ch-0')!.scenes![0];
const book = () => h.book as BookData;
const sent = () => h.calls.filter(([p]) => p !== 'GET');
const refuse = (status: number, error: string) => new ApiError(error, status, error, { error, message: error });

beforeEach(() => {
  localStorage.clear();
  h.calls = []; h.patch = null; h.get = null;
  document.documentElement.setAttribute('lang', 'ru');
  const b = tapeBook();
  scene(b).audio = { voice: 'narrator', full_text: 'старый' } as never;
  b.locations = { park: { name: 'Парк', description: 'Аллеи' }, cafe: { name: 'Кафе' } };
  b.heroes = [structuredClone(yura), structuredClone(narrator)];
  h.book = b;
  promptLimit.value = undefined;
  activateDraft(''); activateDraft('b1'); clearDraft();
  saveReport.value = null;
  reconcileDraft(structuredClone(b));
});
afterEach(cleanup);

describe('request bodies', () => {
  it('one request per target, changed fields only, in the order of §6.2, then one GET', async () => {
    setField('hero:yura', 'clothes', 'grey coat', yura.passport!.clothes as string);
    setField('location:park', 'description', '', 'Аллеи');
    setField('page:pg-pro', 'noAudio', '1', '');
    setField(SCENE, 'audio.full_text', 'новый', 'старый');
    setField(SCENE, 'env.time', 'night', '');
    setField(UNIT, 'text', 'Другой', 'text 0');
    setField('chapter:ch-0', 'title', 'Начало', '');
    setField('book', 'author', '', 'Иван Петров');
    const r = await saveDraft();
    expect(h.calls).toEqual([
      ['/book/b1/metadata', { author: null }],
      [URL, { fields: {}, title: 'Начало' }],
      [URL, { unit_id: 'iu0000', fields: { text: 'Другой' } }],
      [URL, { fields: { 'audio.full_text': 'новый', 'env.time': 'night' } }],
      ['/book/b1/pages/pg-pro', { fields: { audio: null } }],
      ['/book/b1/locations/park', { fields: { description: '' } }],
      ['/book/b1/heroes/yura', { fields: { 'passport.clothes': 'grey coat' }, if_rev: yura.rev }],
      ['GET', '/book/b1'],
    ]);
    expect([r.saved, r.total, draftCount.value]).toEqual([7, 7, 0]);
  });

  it('nothing changed, or typed back to the start → no requests', async () => {
    setField(UNIT, 'text', 'Другой', 'text 0');
    setField(UNIT, 'text', 'text 0', 'text 0');
    expect(draftEntries.value).toEqual({});
    await saveDraft();
    expect(h.calls).toEqual([]);
  });

  it('a bad field is held back and the rest goes; the fields of a hero card go together', async () => {
    promptLimit.value = 5;
    setField(UNIT, 'text', 'Другой', 'text 0');
    setField(UNIT, 'video.action', '123456', '');
    setField('page:pg-cover', 'hold', '601', '');
    setField('chapter:ch-0', 'title', ' ', '');
    setField('hero:yura', 'videoTokens', 'a, b, c, d, e', '');
    setField('hero:yura', 'name', 'Георгий', 'Юра');
    const r = await saveDraft();
    expect(r.issues.map((i) => `${i.key}|${i.field}`)).toEqual([
      'chapter:ch-0|title', `${UNIT}|video.action`, 'page:pg-cover|hold', 'hero:yura|videoTokens']);
    expect(sent()).toEqual([[URL, { unit_id: 'iu0000', fields: { text: 'Другой' } }]]);
    expect(Object.entries(draftEntries.value).flatMap(([k, f]) => Object.keys(f).map((x) => `${k}|${x}`)).sort()).toEqual([
      'chapter:ch-0|title', 'hero:yura|name', 'hero:yura|videoTokens', 'page:pg-cover|hold', `${UNIT}|video.action`]);
  });

  it('the stale scenes of a hero and of a page are reported', async () => {
    h.patch = (p) => (p.includes('/heroes/') ? { dirty_scenes: [{ chapter_id: 'a', scene_id: 'b', dirty_layers: ['image'] }] } : { dirty_scenes: 2 });
    setField('hero:yura', 'clothes', 'grey coat', '');
    setField('page:pg-pro', 'text', 'X', 'Титул: Пролог');
    const r = await saveDraft();
    expect(r.notices[0]).toContain('Устарело элементов: 2');
    expect(r.notices[1]).toContain('Изменение затронуло сцен: 1 (image)');
  });
});

describe('failures', () => {
  const edit = () => {
    setField('book', 'title', 'Новая', 'Повесть');
    setField(UNIT, 'text', 'Другой', 'text 0');
    setField('location:park', 'name', 'Сад', 'Парк');
  };

  it('a refused target keeps its edits, the others are saved; the next Save sends only the rest', async () => {
    edit();
    h.patch = (p) => { if (p === URL) throw refuse(500, 'boom'); book().book!.title = 'Новая'; book().locations!.park.name = 'Сад'; return {}; };
    const r = await saveDraft();
    expect([r.saved, r.total, r.network]).toEqual([2, 3, false]);
    expect(r.failures).toEqual([{ key: UNIT, message: 'boom' }]);
    expect(draftEntries.value).toEqual({ [UNIT]: { text: { value: 'Другой', base: 'text 0' } } });
    h.calls = []; h.patch = null;
    await saveDraft();
    expect(sent()).toEqual([[URL, { unit_id: 'iu0000', fields: { text: 'Другой' } }]]);
  });

  it('a network failure stops the rest; the next Save re-reads the book and does not repeat what was applied', async () => {
    edit();
    h.patch = (p) => { if (p === URL) { scene(book()).units![0].text = 'Другой'; throw new TypeError('Failed to fetch'); } book().book!.title = 'Новая'; return {}; };
    const r = await saveDraft();
    expect([r.saved, r.total, r.network]).toEqual([1, 3, true]);
    expect(sent()).toHaveLength(2);
    expect(Object.keys(draftEntries.value)).toEqual([UNIT, 'location:park']);
    h.calls = []; h.patch = null;
    await saveDraft();
    expect(h.calls).toEqual([['GET', '/book/b1'], ['/book/b1/locations/park', { fields: { name: 'Сад' } }], ['GET', '/book/b1']]);
  });

  it('a failed re-read is not a failed Save: the saved text stays on screen', async () => {
    setField(UNIT, 'text', 'Другой', 'text 0');
    h.get = () => { throw new TypeError('offline'); };
    const r = await saveDraft();
    expect([r.saved, r.network, draftCount.value]).toEqual([1, false, 0]);
    expect(fieldValue(UNIT, 'text', 'text 0')).toBe('Другой');
  });
});

describe('typing while the request runs', () => {
  it('what is typed during the request stays unsaved, on top of the sent value', async () => {
    setField(UNIT, 'text', 'раз', 'text 0');
    h.patch = () => { setField(UNIT, 'text', 'раз два', 'text 0'); setField(UNIT, 'audio.text', 'ещё', ''); scene(book()).units![0].text = 'раз'; return {}; };
    await saveDraft();
    expect(draftEntries.value).toEqual({ [UNIT]: { text: { value: 'раз два', base: 'раз' }, 'audio.text': { value: 'ещё', base: '' } } });
  });

  it('typed back to the old value during the request is a change again', async () => {
    setField(UNIT, 'text', 'раз', 'text 0');
    h.patch = () => { setField(UNIT, 'text', 'text 0', 'text 0'); scene(book()).units![0].text = 'раз'; return {}; };
    await saveDraft();
    expect(draftEntries.value).toEqual({ [UNIT]: { text: { value: 'text 0', base: 'раз' } } });
    // …and when the request failed, there is nothing to save
    activateDraft(''); activateDraft('b1'); clearDraft();
    reconcileDraft(structuredClone(book()));
    setField(UNIT, 'text', 'три', 'раз');
    h.patch = () => { setField(UNIT, 'text', 'раз', 'раз'); throw refuse(500, 'x'); };
    await saveDraft();
    expect(draftCount.value).toBe(0);
  });

  it('a value the server normalised is not a conflict', async () => {
    setField('hero:yura', 'clothes', 'coat ', yura.passport!.clothes as string);
    h.patch = () => { setField('hero:yura', 'clothes', 'coat  x', ''); (book().heroes![0] as typeof yura).passport!.clothes = 'coat'; return {}; };
    await saveDraft();
    expect(entryOf('hero:yura', 'clothes')).toEqual({ value: 'coat  x', base: 'coat' });
  });
});

describe('localStorage', () => {
  const reload = () => { activateDraft(''); activateDraft('b1'); };

  it('the draft comes back by book_id and is compared with the server', () => {
    setField(UNIT, 'text', 'моё', 'text 0');
    setField('location:park', 'name', 'Сад', 'Парк');
    setField('book', 'title', 'Новая', 'Повесть');
    activateDraft('b2');
    expect(draftCount.value).toBe(0);
    reload();
    expect(draftCount.value).toBe(3);
    const fresh = structuredClone(book());
    fresh.locations!.park.name = 'Лес';   // changed elsewhere
    fresh.book!.title = 'Новая';          // the same edit is already there
    reconcileDraft(fresh);
    expect(draftEntries.value).toEqual({
      [UNIT]: { text: { value: 'моё', base: 'text 0' } },
      'location:park': { name: { value: 'Сад', base: 'Парк', server: 'Лес' } },
    });
  });

  it('a saved or discarded draft is gone after a reload', async () => {
    setField(UNIT, 'text', 'моё', 'text 0');
    await saveDraft();
    reload();
    expect(draftCount.value).toBe(0);
  });

  it('broken or forbidden storage → works from memory', () => {
    localStorage.setItem('animastor_editor_draft:b1', '{broken');
    reload();
    expect(draftCount.value).toBe(0);
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    setField(UNIT, 'text', 'моё', 'text 0');
    expect(fieldValue(UNIT, 'text', 'text 0')).toBe('моё');
    set.mockRestore();
  });
});

describe('conflicts', () => {
  it('a field changed on both sides is not sent until the choice, the others are; «Оставить моё» sends mine', async () => {
    setField(UNIT, 'text', 'моё', 'text 0');
    setField(UNIT, 'audio.text', 'ещё', '');
    scene(book()).units![0].text = 'чужое';
    reconcileDraft(structuredClone(book()));
    render(<ConflictNote target={UNIT} field="text" />);
    expect(screen.getByRole('alert').textContent).toContain('чужое');
    expect((await saveDraft()).issues).toHaveLength(1);
    expect(sent()).toEqual([[URL, { unit_id: 'iu0000', fields: { 'audio.text': 'ещё' } }]]);
    h.calls = [];
    h.patch = () => { scene(book()).units![0].text = 'моё'; return {}; };
    await act(async () => { fireEvent.click(screen.getByText('Оставить моё')); await new Promise((r) => setTimeout(r, 10)); });
    expect(sent()).toEqual([[URL, { unit_id: 'iu0000', fields: { text: 'моё' } }]]);
  });

  it('«Взять с сервера» drops the edit', async () => {
    setField(UNIT, 'text', 'моё', 'text 0');
    scene(book()).units![0].text = 'чужое';
    reconcileDraft(structuredClone(book()));
    render(<ConflictNote target={UNIT} field="text" />);
    await act(async () => { fireEvent.click(screen.getByText('Взять с сервера')); });
    expect(draftCount.value).toBe(0);
  });

  const heroChangedElsewhere = async () => {
    setField('hero:yura', 'name', 'Юрий Петрович', 'Юра');
    setField(UNIT, 'text', 'моё', 'text 0');
    h.patch = (p) => {
      if (!p.includes('/heroes/')) { scene(book()).units![0].text = 'моё'; return {}; }
      Object.assign(book().heroes![0], { rev: 'r-new', role: 'другая роль' });
      throw refuse(409, 'rev_conflict');
    };
    const r = await saveDraft();
    expect([r.saved, r.total]).toEqual([1, 2]);
    expect(r.failures[0].message).toContain('Героя изменили в другом месте');
    expect([...revConflicts.value]).toEqual(['hero:yura']);
    expect(entryOf('hero:yura', 'name')?.value).toBe('Юрий Петрович');
    h.calls = []; h.patch = null;
    render(<ConflictNote target="hero:yura" />);
  };

  it('hero 409 rev_conflict: the edits stay; «Оставить моё» repeats with the fresh rev', async () => {
    await heroChangedElsewhere();
    expect((await saveDraft()).issues[0].key).toBe('hero:yura'); // not silently repeated
    expect(h.calls).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByText('Оставить моё')); await new Promise((r) => setTimeout(r, 10)); });
    expect(sent()).toEqual([['/book/b1/heroes/yura', { fields: { name: 'Юрий Петрович' }, if_rev: 'r-new' }]]);
    expect(draftCount.value).toBe(0);
  });

  it('hero 409 rev_conflict: «Взять с сервера» drops the edits of the hero', async () => {
    await heroChangedElsewhere();
    await act(async () => { fireEvent.click(screen.getByText('Взять с сервера')); });
    expect([draftCount.value, revConflicts.value.size, h.calls.length]).toEqual([0, 0, 0]);
  });

  it('an element deleted elsewhere: its edits are not lost silently and not sent', async () => {
    setField('location:park', 'name', 'Сад', 'Парк');
    delete book().locations!.park;
    reconcileDraft(structuredClone(book()));
    const r = await saveDraft();
    expect(r.issues[0].message).toContain('больше нет в книге');
    expect([h.calls.length, draftCount.value]).toEqual([0, 1]);
  });

  it('a book changed while nobody watched is re-read before sending', async () => {
    setField(UNIT, 'text', 'моё', 'text 0');
    scene(book()).units![0].text = 'чужое';
    markBookStale();
    expect((await saveDraft()).issues).toHaveLength(1);
    expect(sent()).toEqual([]);
  });
});

// A backend with `rev`: counts writes, refuses a stale if_rev as editor 0.13.0 does.
describe('rev of a scene, a page and a location', () => {
  const PAGE = 'page:pg-pro', PARK = 'location:park';
  type Revved = { rev?: number };
  const holder = (url: string): Revved | null => (url === URL ? scene(book()) : url.includes('/pages/') ? book().chapters!.flatMap((c) => c.title_page ?? []).find((x) => url.endsWith(x.page_id))!
    : url.includes('/locations/') ? book().locations!.park : null) as Revved | null;
  const withRevs = () => {
    scene(book()).rev = 4; holder('/pages/pg-pro')!.rev = 2; book().locations!.park.rev = 0;
    reconcileDraft(structuredClone(book()));
    h.patch = (url, b) => {
      const at = holder(url);
      const body = b as { if_rev?: number; title?: string; unit_id?: string; fields: Record<string, string> };
      if (!at || body.title !== undefined) return {};
      if (body.if_rev !== undefined && body.if_rev !== at.rev) throw new ApiError('x', 409, 'rev_conflict', { error: 'rev_conflict', code: 'rev_conflict', rev: at.rev, current: {} });
      if (body.unit_id) scene(book()).units![0].text = body.fields.text;
      else if (url.includes('/locations/')) Object.assign(at, body.fields);
      return { saved: true, rev: (at.rev = at.rev! + 1) };
    };
  };
  const ifRevs = () => sent().map(([p, b]) => [p, (b as { if_rev?: number }).if_rev]);
  const click = (text: string) => act(async () => { fireEvent.click(screen.getByText(text)); await new Promise((r) => setTimeout(r, 10)); });

  it('every guarded target sends its rev; the second request of a scene — the rev of the first answer', async () => {
    withRevs();
    setField('book', 'author', 'X', 'Иван Петров');
    setField('chapter:ch-0', 'title', 'Начало', '');
    setField(UNIT, 'text', 'Другой', 'text 0');
    setField(SCENE, 'env.time', 'night', '');
    setField(PAGE, 'noAudio', '1', '');
    setField(PARK, 'name', 'Сад', 'Парк');
    const r = await saveDraft();
    expect([r.saved, r.total]).toEqual([6, 6]);
    expect(ifRevs()).toEqual([
      ['/book/b1/metadata', undefined], [URL, undefined], [URL, 4], [URL, 5], ['/book/b1/pages/pg-pro', 2], ['/book/b1/locations/park', 0]]);
    expect(sent()[2][1]).toEqual({ unit_id: 'iu0000', fields: { text: 'Другой' }, if_rev: 4 });
  });

  it('the next save starts from the rev of the answer, even when the re-read failed or came late', async () => {
    withRevs();
    const old = structuredClone(book());
    setField(UNIT, 'text', 'раз', 'text 0');
    await saveDraft();
    reconcileDraft(old); // a GET started before the save
    setField(UNIT, 'text', 'два', 'раз');
    h.calls = [];
    await saveDraft();
    expect(ifRevs()).toEqual([[URL, 5]]);
  });

  it('a backend without rev: no if_rev, with or without rev in the answer', async () => {
    setField(UNIT, 'text', 'раз', 'text 0');
    setField(PAGE, 'noAudio', '1', '');
    setField(PARK, 'name', 'Сад', 'Парк');
    await saveDraft();
    for (const [, b] of sent()) expect(b).not.toHaveProperty('if_rev');
    expect(sent()).toHaveLength(3);
  });

  // [target, field, typed, server value, the text of the refusal, the request of «Оставить моё»]
  const CASES: Array<[string, string, string, string, string, unknown]> = [
    [UNIT, 'text', 'моё', 'text 0', 'Сцену изменили в другом месте.', [URL, { unit_id: 'iu0000', fields: { text: 'моё' }, if_rev: 9 }]],
    [SCENE, 'env.time', 'night', '', 'Сцену изменили в другом месте.', [URL, { fields: { 'env.time': 'night' }, if_rev: 9 }]],
    [PAGE, 'noAudio', '1', '', 'Страницу изменили в другом месте.', ['/book/b1/pages/pg-pro', { fields: { audio: null }, if_rev: 9 }]],
    [PARK, 'name', 'Сад', 'Парк', 'Локацию изменили в другом месте.', ['/book/b1/locations/park', { fields: { name: 'Сад' }, if_rev: 9 }]],
  ];
  for (const [target, field, value, server, text, repeat] of CASES) {
    it(`409 at ${target}: the edit waits; «Оставить моё» repeats with the fresh rev`, async () => {
      withRevs();
      setField(target, field, value, server);
      const at = holder((repeat as [string])[0])!;
      at.rev = 9; // another field of the same element was saved elsewhere
      const r = await saveDraft();
      expect(r.failures).toEqual([{ key: target, message: text }]);
      expect([[...revConflicts.value], entryOf(target, field)?.value]).toEqual([[target], value]);
      h.calls = [];
      expect((await saveDraft()).issues).toEqual([{ key: target, field, message: text, whole: true }]);
      expect(h.calls).toEqual([]);
      render(<FieldConflict target={target} field={field} />);
      expect(screen.getByRole('alert').textContent).toContain(text);
      await click('Оставить моё');
      expect(sent()).toEqual([repeat]);
      expect([draftCount.value, revConflicts.value.size]).toEqual([0, 0]);
    });
  }

  it('409, «Взять с сервера» drops the edits of the element', async () => {
    withRevs();
    setField(SCENE, 'env.time', 'night', '');
    scene(book()).rev = 9;
    await saveDraft();
    h.calls = [];
    render(<FieldConflict target={SCENE} field="env.time" />);
    await click('Взять с сервера');
    expect([draftCount.value, revConflicts.value.size, h.calls.length]).toEqual([0, 0, 0]);
  });

  it('409 and the same field changed: one question — at the field; its answer releases the rest', async () => {
    withRevs();
    setField(PARK, 'description', 'Мои аллеи', 'Аллеи');
    setField(PARK, 'name', 'Сад', 'Парк');
    Object.assign(book().locations!.park, { rev: 9, name: 'Лес' });
    await saveDraft();
    render(<><FieldConflict target={PARK} field="description" /><FieldConflict target={PARK} field="name" /></>);
    expect(screen.getAllByRole('alert').map((x) => x.textContent)).toEqual([expect.stringContaining('Лес')]);
    h.calls = [];
    await click('Оставить моё');
    expect(sent()).toEqual([['/book/b1/locations/park', { fields: { description: 'Мои аллеи', name: 'Сад' }, if_rev: 9 }]]);
    expect(draftCount.value).toBe(0);
  });

  it('changed elsewhere and already re-read, my fields untouched there → saved without a question', async () => {
    withRevs();
    setField(PARK, 'name', 'Сад', 'Парк');
    Object.assign(book().locations!.park, { rev: 7, description: 'Другое' });
    markBookStale();
    expect((await saveDraft()).saved).toBe(1);
    expect(ifRevs()).toEqual([['/book/b1/locations/park', 7]]);
  });
});

describe('leaving the book', () => {
  it('nothing unsaved → no question', async () => {
    expect(await confirmLeaveBook()).toBe(true);
  });

  const ask = async (button: string) => {
    setField(UNIT, 'text', 'моё', 'text 0');
    render(<LeaveBookDialog />);
    let answer: boolean | undefined;
    await act(async () => { void confirmLeaveBook().then((ok) => { answer = ok; }); });
    await act(async () => { fireEvent.click(screen.getByText(button)); await new Promise((r) => setTimeout(r, 10)); });
    return () => answer;
  };
  it('«Отмена» stays, «Не сохранять» drops, «Сохранить» saves first', async () => {
    expect((await ask('Отмена'))()).toBe(false);
    expect(draftCount.value).toBe(1);
    cleanup();
    expect((await ask('Не сохранять'))()).toBe(true);
    expect([draftCount.value, sent().length]).toEqual([0, 0]);
    cleanup();
    expect((await ask('Сохранить'))()).toBe(true);
    expect([draftCount.value, sent().length]).toEqual([0, 1]);
  });
  it('a failed «Сохранить» keeps the question with the reason', async () => {
    h.patch = () => { throw refuse(500, 'boom'); };
    const answer = await ask('Сохранить');
    expect(answer()).toBeUndefined();
    expect(document.querySelector('.modal')!.textContent).toContain('boom');
    fireEvent.click(screen.getByText('Отмена'));
  });

  it('the draft follows the open book; beforeunload warns only with unsaved edits', () => {
    const stop = wireEditorDraft();
    const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(leave()).toBe(false);
    setField(UNIT, 'text', 'моё', 'text 0');
    expect(leave()).toBe(true);
    bookId.value = 'b2';
    expect([draftBookId.value, draftCount.value, leave()]).toEqual(['b2', 0, false]);
    bookId.value = 'b1';
    expect([draftCount.value, leave()]).toEqual([1, true]);
    stop();
  });
});
