// @vitest-environment happy-dom
// BottomSheet (EDITOR_LAYOUT_V2.md §2, §7.1, §8, П5, П7): content height capped
// at 90 %, handle swipes, Escape / backdrop / «✕», focus in and back, Tab trap,
// body scroll lock. History is app/historyLayers: the sheet is open while its
// layer is on top, so Back closes the sheet first and the screen below next.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { installFakeHistory } from '../../../app/fakeHistory';
import type { FakeHistory } from '../../../app/fakeHistory';
import { historyLayer, leaveLayers } from '../../../app/historyLayers';
import { bookScreen, openBookScreen } from '../bookScreen';
import { BottomSheet } from './BottomSheet';

function EditorMarker() {
  return <div class="current">{bookScreen.value?.kind ?? 'editor'}</div>;
}

function Harness() {
  const [which, setWhich] = useState<'a' | 'b' | null>(null);
  return (
    <div>
      <button id="trigger-a" type="button" onClick={() => setWhich('a')}>Открыть A</button>
      <button id="trigger-b" type="button" onClick={() => setWhich('b')}>Открыть B</button>
      <button id="open-heroes" type="button" onClick={() => openBookScreen({ kind: 'heroes' })}>Герои</button>
      <EditorMarker />
      <BottomSheet open={which === 'a'} title="Сцена A" onClose={() => setWhich(null)}>
        <button id="inner-a" type="button">Первая A</button>
        <button id="inner-a2" type="button">Вторая A</button>
      </BottomSheet>
      <BottomSheet open={which === 'b'} title="Сцена B" onClose={() => setWhich(null)}>
        <button id="inner-b" type="button">Поле B</button>
      </BottomSheet>
    </div>
  );
}

const settle = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const sheet = (): Element | null => document.querySelector('.bottom-sheet');
const title = (): string | null => document.querySelector('.bottom-sheet__title')?.textContent ?? null;
const current = (): string | null => document.querySelector('.current')?.textContent ?? null;
const click = async (el: Element | null): Promise<void> => {
  await act(async () => { fireEvent.click(el!); });
  await settle();
};
const press = async (selector: string): Promise<void> => {
  const trigger = document.querySelector(selector) as HTMLButtonElement;
  trigger.focus();
  await click(trigger);
};
const browserBack = async (): Promise<void> => {
  history.go(-1);
  await settle();
};

let hist: FakeHistory;

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  document.body.style.overflow = '';
  hist = installFakeHistory('/edit');
  historyLayer.value = null;
});
afterEach(async () => {
  await settle();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('BottomSheet', () => {
  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);
  });

  it('shows the title, the close button and the content; locks page scroll', async () => {
    render(<Harness />);
    await press('#trigger-a');
    expect(title()).toBe('Сцена A');
    expect(document.querySelector('.bottom-sheet__close')!.getAttribute('aria-label')).toBe('Закрыть');
    expect(document.getElementById('inner-a')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    expect((historyLayer.value!.view as { kind: string }).kind).toBe('sheet');
    expect(hist.index).toBe(2);
  });

  it('puts focus inside on open and gives it back to the trigger on close', async () => {
    render(<Harness />);
    const trigger = document.getElementById('trigger-a') as HTMLButtonElement;
    await press('#trigger-a');
    expect(sheet()!.contains(document.activeElement)).toBe(true);
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    await settle();
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape, backdrop and «✕»; every close removes its entry', async () => {
    render(<Harness />);
    await press('#trigger-a');
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    await settle();
    expect(sheet()).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(hist.index).toBe(1);

    await press('#trigger-a');
    await click(document.querySelector('.bottom-sheet-backdrop'));
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);

    await press('#trigger-a');
    await click(document.querySelector('.bottom-sheet__close'));
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);
    expect(historyLayer.value).toBeNull();
  });

  it('keeps Tab inside: last → first, Shift+Tab first → last', async () => {
    render(<Harness />);
    await press('#trigger-a');
    const first = document.querySelector('.bottom-sheet__close') as HTMLButtonElement;
    const last = document.getElementById('inner-a2') as HTMLButtonElement;

    last.focus();
    await act(async () => { fireEvent.keyDown(document, { key: 'Tab' }); });
    expect(document.activeElement).toBe(first);

    first.focus();
    await act(async () => { fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); });
    expect(document.activeElement).toBe(last);
  });

  it('swipe down closes, swipe up expands to the maximum', async () => {
    render(<Harness />);
    await press('#trigger-a');
    const grab = document.querySelector('.bottom-sheet__grab')!;
    const swipe = async (from: number, to: number): Promise<void> => {
      await act(async () => {
        fireEvent.pointerDown(grab, { clientY: from, pointerId: 1 });
        fireEvent.pointerMove(grab, { clientY: to, pointerId: 1 });
        fireEvent.pointerUp(grab, { clientY: to, pointerId: 1 });
      });
      await settle();
    };

    await swipe(100, 200);
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);

    await press('#trigger-a');
    await swipe(200, 100);
    expect(sheet()!.classList.contains('bottom-sheet--expanded')).toBe(true);

    await swipe(200, 180); // a short move changes nothing
    expect(sheet()).toBeTruthy();
  });

  it('browser Back closes the sheet through historyLayers', async () => {
    render(<Harness />);
    await press('#trigger-a');
    expect(title()).toBe('Сцена A');
    await browserBack();
    expect(sheet()).toBeNull();
    expect(current()).toBe('editor');
    expect(hist.index).toBe(1);
    // The parent was told, so the same sheet can open again with a new entry.
    await press('#trigger-a');
    expect(title()).toBe('Сцена A');
    expect(hist.index).toBe(2);
  });

  it('over the «Герои» screen Back closes the sheet first, then the screen', async () => {
    render(<Harness />);
    await press('#open-heroes');
    expect(current()).toBe('heroes');
    await press('#trigger-a');
    expect(title()).toBe('Сцена A');
    expect(hist.index).toBe(3);

    await browserBack();
    expect(sheet()).toBeNull();
    expect(current()).toBe('heroes');
    expect(hist.index).toBe(2);

    await browserBack();
    expect(current()).toBe('editor');
    expect(hist.index).toBe(1);
    expect(historyLayer.value).toBeNull();
  });

  it('leaveLayers with a screen and a sheet returns to the editor page', async () => {
    render(<Harness />);
    await press('#open-heroes');
    await press('#trigger-a');
    expect(hist.index).toBe(3);

    await act(async () => { leaveLayers(); });
    await settle();
    expect(hist.index).toBe(1);
    expect(historyLayer.value).toBeNull();
    expect(sheet()).toBeNull();
    expect(current()).toBe('editor');
  });

  it('two sheets one after another use their own entries', async () => {
    render(<Harness />);
    await press('#trigger-a');
    expect(title()).toBe('Сцена A');
    await click(document.querySelector('.bottom-sheet__close'));
    expect(hist.index).toBe(1);

    await press('#trigger-b');
    expect(title()).toBe('Сцена B');
    expect(document.getElementById('inner-b')).toBeTruthy();
    expect(hist.index).toBe(2);

    await browserBack();
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);

    // The second sheet's entry is gone; the first sheet did not come back.
    await press('#trigger-b');
    expect(title()).toBe('Сцена B');
    await browserBack();
    expect(sheet()).toBeNull();
    expect(hist.index).toBe(1);
  });

  it('capped by CSS, not by the content: expanded adds the maximum-height class', async () => {
    render(<Harness />);
    await press('#trigger-a');
    expect(sheet()!.classList.contains('bottom-sheet--expanded')).toBe(false);
    expect(sheet()!.getAttribute('aria-modal')).toBe('true');
  });
});
