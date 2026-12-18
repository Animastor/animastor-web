// @vitest-environment happy-dom
// «Картинки этой книги»: the path is automatic, only «Качество / Черновик» is chosen
// and saved after the count and a confirmation (IMAGE_REFERENCES.md §2, §8.1).
// On the wire; the answers are the shared fixture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { SettingsPage } from '../../pages/SettingsPage';
import { workerType } from '../../app/routeState';
import { bookId } from '../../state/generateStore';
import { imageProfileFixture as fx } from '../heroes/outfitFixtures';

type Answer = { status?: number; body: unknown };
let calls: { method: string; path: string; body: unknown }[];
let answers: Record<string, Answer>;

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  bookId.value = 'b1';
  workerType.value = 'image';
  calls = [];
  answers = {
    'GET /book/b1/layer-config': { body: fx.layer_config.new_passport },
    'GET /book/b1/image-profile/affected': { body: fx.profile_affected.some },
    'PUT /book/b1/layer-config': { body: fx.layer_config.new_draft },
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace(/^.*\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers[`${method} ${path.split('?')[0]}`] ?? { body: {} };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); bookId.value = ''; workerType.value = 'audio'; });

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const choice = (v: string) => document.querySelector<HTMLButtonElement>(`[data-testid="image-profile"] button[data-value="${v}"]`);
const writes = () => calls.filter((c) => c.method !== 'GET');
async function open() {
  render(<SettingsPage section="worker" />);
  await waitFor(() => expect(byId('image-profile')).not.toBeNull());
}

describe('image profile of the book', () => {
  it('no path choice: only «Качество / Черновик», the path line says by text without a node', async () => {
    await open();
    expect(choice('passport')).toBeNull();
    expect(choice('reference')).toBeNull();
    expect(choice('quality')!.getAttribute('aria-pressed')).toBe('true');
    expect(byId('image-path')!.textContent).toBe(fx.path_lines.text_no_worker.ru);
    document.documentElement.setAttribute('lang', 'en');
    cleanup();
    await open();
    expect(byId('image-path')!.textContent).toBe(fx.path_lines.text_no_worker.en);
  });

  it('a book with the node: the path line says by references (ru/en), the mode is shown', async () => {
    answers['GET /book/b1/layer-config'] = { body: fx.layer_config.new_reference };
    await open();
    expect(byId('image-path')!.textContent).toBe(fx.path_lines.reference.ru);
    expect(choice('quality')!.getAttribute('aria-pressed')).toBe('true');
    document.documentElement.setAttribute('lang', 'en');
    cleanup();
    await open();
    expect(byId('image-path')!.textContent).toBe(fx.path_lines.reference.en);
  });

  it('shows the count before saving, saves only the mode after «Сменить», starts no generation', async () => {
    answers['GET /book/b1/layer-config'] = { body: fx.layer_config.new_reference };
    await open();
    fireEvent.click(choice('draft')!);
    await waitFor(() => expect(byId('image-profile-affected')).not.toBeNull());
    expect(calls.map((c) => c.path)).toContain('/book/b1/image-profile/affected?image_reference_mode=draft');
    expect(byId('image-profile-affected')!.textContent).toContain('Устареет картинок: 5');
    expect(byId('image-profile-affected')!.textContent).toContain('Устареет видео сцен: 2');
    expect(writes()).toEqual([]);
    fireEvent.click(byId('image-profile-apply')!);
    await waitFor(() => expect(byId('image-profile-saved')).not.toBeNull());
    expect(writes()).toEqual([{ method: 'PUT', path: '/book/b1/layer-config', body: { image_reference_mode: 'draft' } }]);
    expect(choice('draft')!.getAttribute('aria-pressed')).toBe('true');
    expect(byId('image-profile-saved')!.textContent).toContain('Устарело картинок: 5');
  });

  it('cancel saves nothing and keeps the mode', async () => {
    await open();
    fireEvent.click(choice('draft')!);
    await waitFor(() => expect(byId('image-profile-affected')).not.toBeNull());
    fireEvent.click([...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Отмена')!);
    expect(document.querySelector('.modal')).toBeNull();
    expect(choice('quality')!.getAttribute('aria-pressed')).toBe('true');
    expect(writes()).toEqual([]);
  });

  it('the mode «Черновик» goes back to «Качество» the same way', async () => {
    answers['GET /book/b1/layer-config'] = { body: fx.layer_config.new_draft };
    answers['PUT /book/b1/layer-config'] = { body: fx.layer_config.new_reference };
    await open();
    expect(choice('draft')!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(choice('quality')!);
    await waitFor(() => expect(byId('image-profile-affected')).not.toBeNull());
    fireEvent.click(byId('image-profile-apply')!);
    await waitFor(() => expect(byId('image-profile-saved')).not.toBeNull());
    expect(writes()).toHaveLength(1);
    expect(writes()[0].body).toEqual({ image_reference_mode: 'quality' });
    expect(choice('quality')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('nothing goes out of date → it says so and still asks', async () => {
    answers['GET /book/b1/image-profile/affected'] = { body: fx.profile_affected.none };
    await open();
    fireEvent.click(choice('draft')!);
    await waitFor(() => expect(byId('image-profile-affected')?.textContent).toContain('Готовые картинки не устареют.'));
    expect(writes()).toEqual([]);
  });

  for (const lang of ['ru', 'en'] as const) {
    it(`409 image_profile_busy is a clear text, the choice is not changed (${lang})`, async () => {
      const busy = fx.errors.find((e) => e.about === 'profile')!;
      document.documentElement.setAttribute('lang', lang);
      answers['PUT /book/b1/layer-config'] = { status: busy.status, body: busy.body };
      await open();
      fireEvent.click(choice('draft')!);
      await waitFor(() => expect(byId('image-profile-affected')).not.toBeNull());
      fireEvent.click(byId('image-profile-apply')!);
      await waitFor(() => expect(document.querySelector('.modal [role="alert"]')?.textContent).toBe(busy[lang]));
      expect(choice('quality')!.getAttribute('aria-pressed')).toBe('true');
    });
  }

  it('without the count nothing can be saved', async () => {
    answers['GET /book/b1/image-profile/affected'] = { status: 503, body: { error: 'orch_v2_disabled', code: 'orch_v2_disabled', message: 'off' } };
    await open();
    fireEvent.click(choice('draft')!);
    await waitFor(() => expect(document.querySelector('.modal [role="alert"]')).not.toBeNull());
    expect((byId('image-profile-apply') as HTMLButtonElement).disabled).toBe(true);
  });

  it('an old server (no image_profile) or another layer: no card', async () => {
    answers['GET /book/b1/layer-config'] = { body: fx.layer_config.old_server };
    render(<SettingsPage section="worker" />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(3));
    expect(byId('image-profile')).toBeNull();
    cleanup();
    answers['GET /book/b1/layer-config'] = { body: fx.layer_config.new_passport };
    workerType.value = 'audio';
    render(<SettingsPage section="worker" />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(7));
    expect(byId('image-profile')).toBeNull();
  });
});
