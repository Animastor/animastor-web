// @vitest-environment happy-dom
// VBook 5 page editor (VBOOK_V5_API.md §3): PATCH /pages/:pageId with only the
// changed fields; «без озвучки» → audio: null; hold_seconds validation; cover
// add / delete with a confirmation and the cleanup report; «Пересобрать титул».
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';

vi.mock('../../api/vbookApi', () => ({
  patchPage: vi.fn(async () => ({ saved: true, book_id: 'b1', page_id: 'pg-1', page: {}, dirty_scenes: 1 })),
  addCover: vi.fn(async () => ({ saved: true, book_id: 'b1', page: { page_id: 'pg-new', kind: 'cover' } })),
  deleteCover: vi.fn(async () => ({ saved: true, book_id: 'b1', page_id: 'pg-c', cleanup: { complete: false, failed_steps: ['media'] } })),
  rebuildTitlePage: vi.fn(async () => ({ saved: true, chapter_id: 'ch-1', created: false, page: {}, dirty_scenes: 0 })),
}));

import { addCover, deleteCover, patchPage, rebuildTitlePage } from '../../api/vbookApi';
import type { BookPage } from '../../api/models';
import { CoverControls, PageEditor, RebuildTitleButton, pageFieldsDiff } from './PageEditor';

// The cover page of VBOOK_V5_API.md §2
const COVER: BookPage = {
  page_id: 'pg-5db6f80d', kind: 'cover',
  text: 'Повесть о дальней дороге\n\nИван Петров',
  audio: { voice: 'narrator', text: 'Иван Петров. «Повесть о дальней дороге».' },
  style: 'soviet_book_page', image: { prompt: 'book cover typography' }, hold_seconds: null,
  display_label: 'Обложка',
};
const EPIGRAPH: BookPage = {
  page_id: 'pg-1de8f658', kind: 'epigraph', text: 'Эпиграф', audio: null, style: 'soviet_book_page',
  image: { prompt: 'p' }, hold_seconds: 8, display_label: 'Эпиграф: ЧАСТЬ ПЕРВАЯ',
};
const draft = (p: BookPage, patch: Record<string, unknown>) => ({
  text: p.text ?? '', audioText: p.audio?.text ?? '', voice: p.audio?.voice ?? '', style: p.style ?? '',
  prompt: p.image?.prompt ?? '', hold: p.hold_seconds == null ? '' : String(p.hold_seconds), noAudio: p.audio == null, ...patch,
});

beforeEach(() => { vi.clearAllMocks(); document.documentElement.setAttribute('lang', 'ru'); });
afterEach(() => cleanup());

describe('pageFieldsDiff', () => {
  it('only the changed fields; «без озвучки» → audio: null', () => {
    expect(pageFieldsDiff(COVER, draft(COVER, {}))).toEqual({});
    expect(pageFieldsDiff(COVER, draft(COVER, { text: 'X', prompt: 'Y' }))).toEqual({ text: 'X', 'image.prompt': 'Y' });
    expect(pageFieldsDiff(COVER, draft(COVER, { noAudio: true }))).toEqual({ audio: null });
    expect(pageFieldsDiff(COVER, draft(COVER, { voice: 'ivan' }))).toEqual({ 'audio.voice': 'ivan' });
  });
  it('a page without narration gets it back by its text', () => {
    expect(pageFieldsDiff(EPIGRAPH, draft(EPIGRAPH, { noAudio: false, audioText: 'Эпиграф.' }))).toEqual({ 'audio.text': 'Эпиграф.' });
  });
  it('hold_seconds: empty → null, a number in (0, 600], otherwise an error', () => {
    expect(pageFieldsDiff(EPIGRAPH, draft(EPIGRAPH, { hold: '' }))).toEqual({ hold_seconds: null });
    expect(pageFieldsDiff(EPIGRAPH, draft(EPIGRAPH, { hold: '2,5' }))).toEqual({ hold_seconds: 2.5 });
    expect(pageFieldsDiff(EPIGRAPH, draft(EPIGRAPH, { hold: '0' }))).toEqual({ error: 'hold' });
    expect(pageFieldsDiff(EPIGRAPH, draft(EPIGRAPH, { hold: '601' }))).toEqual({ error: 'hold' });
  });
});

describe('PageEditor', () => {
  it('saves through PATCH /pages/:pageId and reports what became stale', async () => {
    const onChanged = vi.fn();
    const { container } = render(<PageEditor bookId="b1" page={COVER} onChanged={onChanged} />);
    expect(screen.getByText('Обложка')).toBeTruthy();
    fireEvent.click(container.querySelector('input[type=checkbox]')!);
    fireEvent.click(screen.getByText('Сохранить'));
    await vi.waitFor(() => expect(patchPage).toHaveBeenCalledWith('b1', 'pg-5db6f80d', { audio: null }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.getByText(/Устарело элементов: 1/)).toBeTruthy();
  });

  it('a re-read of the same page keeps the typed text; a changed server copy wins', () => {
    const ui = (page: BookPage) => <PageEditor bookId="b1" page={page} onChanged={() => {}} />;
    const { container, rerender } = render(ui(COVER));
    const area = () => container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.input(area(), { target: { value: 'Черновик' } });
    rerender(ui(structuredClone(COVER)));
    expect(area().value).toBe('Черновик');
    rerender(ui({ ...COVER, text: 'С сервера' }));
    expect(area().value).toBe('С сервера');
  });

  it('a wrong duration is not sent', async () => {
    const { container } = render(<PageEditor bookId="b1" page={EPIGRAPH} onChanged={() => {}} />);
    const inputs = container.querySelectorAll('input[type=text]');
    fireEvent.input(inputs[inputs.length - 1], { target: { value: '999' } });
    fireEvent.click(screen.getByText('Сохранить'));
    expect(screen.getByRole('alert').textContent).toMatch(/600/);
    expect(patchPage).not.toHaveBeenCalled();
  });
});

describe('CoverControls', () => {
  it('no cover → add with title and author, then open it', async () => {
    const onOpen = vi.fn();
    render(<CoverControls bookId="b1" cover={null} defaultTitle="Повесть" defaultAuthor="Иван Петров" onChanged={() => {}} onOpenCover={onOpen} />);
    fireEvent.click(screen.getByText('Добавить обложку'));
    await vi.waitFor(() => expect(addCover).toHaveBeenCalledWith('b1', 'Повесть', 'Иван Петров'));
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith('pg-new'));
  });

  it('delete asks for a confirmation and reports an incomplete cleanup', async () => {
    render(<CoverControls bookId="b1" cover={COVER} defaultTitle="" defaultAuthor="" onChanged={() => {}} onOpenCover={() => {}} />);
    fireEvent.click(screen.getByText('Удалить обложку'));
    expect(deleteCover).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Удалить обложку')!);
    await vi.waitFor(() => expect(deleteCover).toHaveBeenCalledWith('b1'));
    await vi.waitFor(() => expect(screen.getByText(/не все файлы убраны: media/)).toBeTruthy());
  });
});

describe('RebuildTitleButton', () => {
  it('rebuilds only after the confirmation', async () => {
    const onChanged = vi.fn();
    render(<RebuildTitleButton bookId="b1" chapterId="ch-1" onChanged={onChanged} />);
    fireEvent.click(screen.getByText('Пересобрать титул'));
    expect(rebuildTitlePage).not.toHaveBeenCalled();
    fireEvent.click([...screen.getByRole('dialog').querySelectorAll('button')].find((b) => b.textContent === 'Пересобрать титул')!);
    await vi.waitFor(() => expect(rebuildTitlePage).toHaveBeenCalledWith('b1', 'ch-1'));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
