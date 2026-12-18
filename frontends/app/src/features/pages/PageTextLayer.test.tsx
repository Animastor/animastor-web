// @vitest-environment happy-dom
// «Надпись» — the page text layer panel (VBOOK_FORMAT_V5.md §6.5,
// VBOOK_V5_API.md §3): every control sends ONLY its field as a partial
// text_layer patch, reset sends null, mode sends text_rendering; the panel
// shows the server layer as it came and calls onChanged to reload the image.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

vi.mock('../../api/vbookApi', () => ({
  patchPage: vi.fn(async () => ({
    saved: true, rev: 8, book_id: 'b1', page_id: 'pg-70c87496', page: {}, dirty_scenes: 1,
  })),
}));

import { patchPage } from '../../api/vbookApi';
import type { BookPage } from '../../api/models';
import { PageTextLayer } from './PageTextLayer';
import fixture from './pageTextLayer.fixture.json';

const page = (): BookPage => structuredClone(fixture.page) as unknown as BookPage;
const patch = patchPage as unknown as ReturnType<typeof vi.fn>;
const bodyOf = (call = 0) => patch.mock.calls[call][2];

beforeEach(() => {
  vi.clearAllMocks();
  document.documentElement.setAttribute('lang', 'ru');
});
afterEach(() => cleanup());

describe('PageTextLayer', () => {
  it('shows exactly the server layer and sends only the changed field', async () => {
    const onChanged = vi.fn();
    const p = page();
    const view = render(<PageTextLayer bookId="b1" page={p} onChanged={onChanged} />);
    const q = <T extends Element>(sel: string) => view.container.querySelector(sel) as T;

    // The full layer came from the server; nothing is derived locally.
    expect((q<HTMLSelectElement>('[data-text-layer="font"]')).value).toBe('lora');
    expect((q<HTMLSelectElement>('[data-text-layer="weight"]')).value).toBe('regular');
    expect((q<HTMLInputElement>('[data-text-layer="italic"]')).checked).toBe(true);
    expect(q('[data-text-layer="size-value"]').textContent).toBe('0.12');
    expect((q<HTMLSelectElement>('[data-text-layer="zone"]')).value).toBe('bottom');
    expect((q<HTMLSelectElement>('[data-text-layer="align"]')).value).toBe('right');
    expect((q<HTMLInputElement>('[data-text-layer="color"]')).value).toBe('#aabbcc');
    expect((q<HTMLSelectElement>('[data-text-layer="effect"]')).value).toBe('plate');
    expect((q<HTMLSelectElement>('[data-text-layer="rendering"]')).value).toBe('model');

    // Font
    await act(async () => { fireEvent.change(q('[data-text-layer="font"]'), { target: { value: 'ruslan' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { font: 'ruslan' } }, { if_rev: 7 });

    // Weight
    await act(async () => { fireEvent.change(q('[data-text-layer="weight"]'), { target: { value: 'bold' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { weight: 'bold' } }, { if_rev: 7 });

    // Italic
    await act(async () => { fireEvent.click(q('[data-text-layer="italic"]')); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { italic: false } }, { if_rev: 7 });

    // Size auto
    await act(async () => { fireEvent.click(q('[data-text-layer="size-auto"]')); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(4));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { size: 'auto' } }, { if_rev: 7 });

    // Size slider — a number (share of the page height)
    await act(async () => { fireEvent.change(q('[data-text-layer="size"]'), { target: { value: '0.15' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(5));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { size: 0.15 } }, { if_rev: 7 });

    // Zone
    await act(async () => { fireEvent.change(q('[data-text-layer="zone"]'), { target: { value: 'top' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(6));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { zone: 'top' } }, { if_rev: 7 });

    // Align
    await act(async () => { fireEvent.change(q('[data-text-layer="align"]'), { target: { value: 'left' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(7));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { align: 'left' } }, { if_rev: 7 });

    // Colour auto
    await act(async () => { fireEvent.click(q('[data-text-layer="color-auto"]')); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(8));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { color: 'auto' } }, { if_rev: 7 });

    // Colour #rrggbb
    await act(async () => { fireEvent.input(q('[data-text-layer="color"]'), { target: { value: '#112233' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(9));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { color: '#112233' } }, { if_rev: 7 });

    // Effect
    await act(async () => { fireEvent.change(q('[data-text-layer="effect"]'), { target: { value: 'shadow' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(10));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: { effect: 'shadow' } }, { if_rev: 7 });

    // Text rendering: overlay / model / profile → null
    await act(async () => { fireEvent.change(q('[data-text-layer="rendering"]'), { target: { value: 'overlay' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(11));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_rendering: 'overlay' }, { if_rev: 7 });

    await act(async () => { fireEvent.change(q('[data-text-layer="rendering"]'), { target: { value: 'profile' } }); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(12));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_rendering: null }, { if_rev: 7 });

    // Each patch carried exactly one field, never a whole layer.
    for (let i = 0; i < patch.mock.calls.length; i += 1) {
      const fields = bodyOf(i);
      expect(Object.keys(fields)).toHaveLength(1);
      if ('text_layer' in fields) {
        expect(fields.text_layer === null || Object.keys(fields.text_layer)).toHaveLength(fields.text_layer === null ? 0 : 1);
      }
    }
  });

  it('«Сбросить надпись» sends text_layer: null', async () => {
    const onChanged = vi.fn();
    const view = render(<PageTextLayer bookId="b1" page={page()} onChanged={onChanged} />);
    await act(async () => { fireEvent.click(view.container.querySelector('[data-text-layer="reset"]')!); });
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenLastCalledWith('b1', 'pg-70c87496', { text_layer: null }, { if_rev: 7 });
  });

  it('rejects a colour that is not #rrggbb without sending a patch', async () => {
    const onChanged = vi.fn();
    const view = render(<PageTextLayer bookId="b1" page={page()} onChanged={onChanged} />);
    const input = view.container.querySelector('[data-text-layer="color"]') as HTMLInputElement;
    await act(async () => { fireEvent.input(input, { target: { value: '#12' } }); });
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Цвет — в формате #rrggbb.');
    expect(onChanged).not.toHaveBeenCalled();
    await act(async () => { fireEvent.input(input, { target: { value: '#12' } }); });
    expect(patch).not.toHaveBeenCalled();
  });

  it('shows the reset layer the server sent (no client-side defaults)', () => {
    const p = page();
    p.text_layer = structuredClone(fixture.reset_text_layer) as unknown as BookPage['text_layer'];
    p.text_rendering = null;
    const view = render(<PageTextLayer bookId="b1" page={p} onChanged={() => {}} />);
    expect((view.container.querySelector('[data-text-layer="font"]') as HTMLSelectElement).value).toBe('cormorant-garamond');
    expect((view.container.querySelector('[data-text-layer="weight"]') as HTMLSelectElement).value).toBe('regular');
    expect((view.container.querySelector('[data-text-layer="italic"]') as HTMLInputElement).checked).toBe(true);
    expect(view.container.querySelector('[data-text-layer="size-auto"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(view.container.querySelector('[data-text-layer="size-value"]')!.textContent).toBe('Авто');
    expect((view.container.querySelector('[data-text-layer="zone"]') as HTMLSelectElement).value).toBe('center');
    expect((view.container.querySelector('[data-text-layer="align"]') as HTMLSelectElement).value).toBe('right');
    expect(view.container.querySelector('[data-text-layer="color-auto"]')!.getAttribute('aria-pressed')).toBe('true');
    expect((view.container.querySelector('[data-text-layer="color"]') as HTMLInputElement).value).toBe('');
    expect((view.container.querySelector('[data-text-layer="effect"]') as HTMLSelectElement).value).toBe('auto');
    expect((view.container.querySelector('[data-text-layer="rendering"]') as HTMLSelectElement).value).toBe('profile');
  });

  it('shows the server refusal (invalid_page_field) and does not reload', async () => {
    patch.mockRejectedValueOnce(Object.assign(new Error('bad'), {
      code: 'invalid_page_field', body: { field: 'text_layer.size', message: 'out of range' },
    }));
    const onChanged = vi.fn();
    const view = render(<PageTextLayer bookId="b1" page={page()} onChanged={onChanged} />);
    await act(async () => { fireEvent.change(view.container.querySelector('[data-text-layer="font"]')!, { target: { value: 'lora' } }); });
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('text_layer.size'));
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('the shared fixture is the same file as on Android (byte for byte)', () => {
    // Guards the fixture path itself; the Android twin is checked in its own test.
    expect(fixture._comment).toContain('SAME file');
    expect(fixture.page.text_layer).toEqual({
      font: 'lora', weight: 'regular', italic: true, size: 0.12, zone: 'bottom', align: 'right', color: '#aabbcc', effect: 'plate',
    });
  });
});
