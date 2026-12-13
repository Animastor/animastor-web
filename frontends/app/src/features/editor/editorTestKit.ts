// Test helper: the editor is used like a person uses it — a button of the rail,
// a row of the quick block, a card of a list — on the phone and on desktop.
import { act, fireEvent } from '@testing-library/preact';
import { parseTarget } from './draftFields';
import { fieldHome, QUICK_ROW_OF } from './frames';

export type Button = 'unit' | 'scene' | 'audio' | 'chapter' | 'heroes' | 'locations' | 'book';
type Field = HTMLInputElement | HTMLTextAreaElement;

const pause = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

export function editorPlaces(c: Element, settle: () => Promise<void> = pause) {
  const click = async (el: Element | null | undefined): Promise<void> => {
    if (!el) throw new Error('nothing to click');
    await act(async () => { fireEvent.click(el); });
    await settle();
  };
  const rail = (id: Button) => c.querySelector<HTMLButtonElement>(`[data-rail="${id}"]`);
  const sheet = () => c.querySelector('.bottom-sheet');

  /** Back to the editor itself: full-screen views and the sheet are closed. */
  const close = async (): Promise<void> => {
    while (c.querySelector('.book-screen')) await click(c.querySelector('.book-screen__back'));
    if (sheet()) await click(c.querySelector('.bottom-sheet__close'));
  };
  const press = async (id: Button): Promise<void> => {
    await close();
    await click(rail(id));
  };
  const find = (key: string) => [...c.querySelectorAll<HTMLElement>('[data-draft-key]')].find((el) => el.dataset.draftKey === key);

  /** The control of a draft field (`target|field`); its place is opened if needed. */
  const reveal = async (key: string): Promise<HTMLElement> => {
    if (find(key)) return find(key)!;
    const [target, field] = [key.slice(0, key.lastIndexOf('|')), key.slice(key.lastIndexOf('|') + 1)];
    const home = fieldHome(target, field);
    if (home === 'quick' || home === 'more') {
      await close();
      const more = c.querySelector('.quick-block__more');
      if (home === 'more' && more?.getAttribute('aria-expanded') === 'false') await click(more);
      const row = QUICK_ROW_OF[field] ?? field;
      if (!find(key)) await click(c.querySelector(`.quick-field[data-field="${row}"] .quick-field__head`));
    } else {
      await press(home);
      if (home === 'heroes' || home === 'locations') await click(c.querySelector(`[data-entity-id="${parseTarget(target).id}"]`));
    }
    const el = find(key);
    if (!el) throw new Error(`no field ${key}`);
    return el;
  };
  /** Type a value; a switch is set to it, a shot is chosen. */
  const put = async (key: string, value: string): Promise<void> => {
    const el = await reveal(key);
    if (el.classList.contains('shot-picker')) return click(el.querySelector(`[data-shot="${value}"]`));
    await act(async () => { fireEvent.input(el, { target: { value } }); });
  };
  /** A field on screen loses the focus: what is typed is saved (§6.5). */
  const leave = async (key?: string): Promise<void> => {
    const el = key ? find(key) : c.querySelector('[data-draft-key]');
    if (!el) throw new Error('no field to leave');
    await act(async () => { fireEvent.focusOut(el); });
    await settle();
  };
  const ctrlS = async (): Promise<void> => {
    await act(async () => { fireEvent.keyDown(window, { code: 'KeyS', ctrlKey: true }); });
    await settle();
  };
  /** The sign of the draft state as a screen reader says it; a book screen has its own. */
  const state = (): string | null => (c.querySelector('.book-screen .draft-state') ?? c.querySelector('.draft-state'))!.getAttribute('aria-label');
  return { leave, ctrlS, state, click, rail, sheet, close, press, find, reveal, put, value: async (key: string) => ((await reveal(key)) as Field).value };
}
