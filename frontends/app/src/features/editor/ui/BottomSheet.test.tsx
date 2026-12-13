// @vitest-environment happy-dom
// BottomSheet (EDITOR_LAYOUT_V2.md §2, §7.1, П5, П7): content height capped at
// 90 %, handle swipes, Escape / backdrop / «✕», focus in and back, Tab trap,
// body scroll lock, and one history entry that browser Back closes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { BottomSheet } from './BottomSheet';

function Harness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <div>
      <button id="trigger" type="button" onClick={() => setOpen(true)}>Открыть</button>
      <BottomSheet open={open} title="Сцена" onClose={() => setOpen(false)}>
        <button id="inner-a" type="button">Первая</button>
        <button id="inner-b" type="button">Вторая</button>
      </BottomSheet>
    </div>
  );
}

const openSheet = async (): Promise<void> => {
  const trigger = document.getElementById('trigger') as HTMLButtonElement;
  trigger.focus();
  await act(async () => { fireEvent.click(trigger); });
};

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  document.body.style.overflow = '';
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('BottomSheet', () => {
  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(document.querySelector('.bottom-sheet')).toBeNull();
  });

  it('shows the title, the close button and the content; locks page scroll', async () => {
    render(<Harness />);
    await openSheet();
    expect(document.querySelector('.bottom-sheet__title')!.textContent).toBe('Сцена');
    expect(document.querySelector('.bottom-sheet__close')!.getAttribute('aria-label')).toBe('Закрыть');
    expect(document.getElementById('inner-a')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('puts focus inside on open and gives it back to the trigger on close', async () => {
    render(<Harness />);
    const trigger = document.getElementById('trigger') as HTMLButtonElement;
    await openSheet();
    expect(document.querySelector('.bottom-sheet')!.contains(document.activeElement)).toBe(true);
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape, backdrop and «✕»; the scroll lock goes away', async () => {
    render(<Harness />);
    await openSheet();
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
    expect(document.body.style.overflow).toBe('');

    await openSheet();
    await act(async () => { fireEvent.click(document.querySelector('.bottom-sheet-backdrop')!); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();

    await openSheet();
    await act(async () => { fireEvent.click(document.querySelector('.bottom-sheet__close')!); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
  });

  it('keeps Tab inside: last → first, Shift+Tab first → last', async () => {
    render(<Harness />);
    await openSheet();
    const first = document.querySelector('.bottom-sheet__close') as HTMLButtonElement;
    const last = document.getElementById('inner-b') as HTMLButtonElement;

    last.focus();
    await act(async () => { fireEvent.keyDown(document, { key: 'Tab' }); });
    expect(document.activeElement).toBe(first);

    first.focus();
    await act(async () => { fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); });
    expect(document.activeElement).toBe(last);
  });

  it('swipe down closes, swipe up expands to the maximum', async () => {
    render(<Harness />);
    await openSheet();
    const grab = document.querySelector('.bottom-sheet__grab')!;
    const swipe = async (from: number, to: number): Promise<void> => {
      await act(async () => {
        fireEvent.pointerDown(grab, { clientY: from, pointerId: 1 });
        fireEvent.pointerMove(grab, { clientY: to, pointerId: 1 });
        fireEvent.pointerUp(grab, { clientY: to, pointerId: 1 });
      });
    };

    await swipe(100, 200);
    expect(document.querySelector('.bottom-sheet')).toBeNull();

    await openSheet();
    await swipe(200, 100);
    expect(document.querySelector('.bottom-sheet')!.classList.contains('bottom-sheet--expanded')).toBe(true);

    // A short move changes nothing.
    await swipe(200, 180);
    expect(document.querySelector('.bottom-sheet')).toBeTruthy();
  });

  it('owns one history entry: browser Back closes it, a button close removes it', async () => {
    const push = vi.spyOn(history, 'pushState');
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    render(<Harness />);

    await openSheet();
    expect(push).toHaveBeenCalledTimes(1);
    expect((push.mock.calls[0][0] as { __bottomSheet?: number }).__bottomSheet).toBeTypeOf('number');

    // Browser Back: the sheet closes, no extra history.back() from the cleanup.
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
    expect(back).not.toHaveBeenCalled();

    // Button close: one history.back(), then the popstate that it causes is ours.
    await openSheet();
    const onCloseAgain = back.mock.calls.length;
    await act(async () => { fireEvent.click(document.querySelector('.bottom-sheet__close')!); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
    expect(back.mock.calls.length).toBe(onCloseAgain + 1);
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(document.querySelector('.bottom-sheet')).toBeNull();
    expect(back.mock.calls.length).toBe(onCloseAgain + 1);
  });

  it('capped by CSS, not by the content: expanded adds the maximum-height class', async () => {
    render(<Harness />);
    await openSheet();
    expect(document.querySelector('.bottom-sheet')!.classList.contains('bottom-sheet--expanded')).toBe(false);
    expect(document.querySelector('.bottom-sheet')!.getAttribute('aria-modal')).toBe('true');
  });
});
