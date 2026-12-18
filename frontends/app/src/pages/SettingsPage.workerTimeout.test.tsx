// @vitest-environment happy-dom
// Generator gear opens /settings/worker on image or video: the timeout and the
// prompt profile must come from that type's fields, not from audio's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/preact';
import { SettingsPage } from './SettingsPage';
import { workerType } from '../app/routeState';
import { bookId } from '../state/generateStore';

const answers: Record<string, unknown> = {
  '/book/b1/layer-config': { audio_timeout_minutes: 10, image_timeout_minutes: 45, video_timeout_minutes: 120 },
  '/connectors/profiles': {
    profiles: { audio: 'a-prof', image: 'i-prof', video: 'v-prof' },
    options: { audio: ['a-prof', 'a2'], image: ['i0', 'i-prof'], video: ['v0', 'v-prof'] },
  },
};

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'ru');
  bookId.value = 'b1';
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0];
    return new Response(JSON.stringify(answers[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); bookId.value = ''; workerType.value = 'audio'; });

const selects = () => [...document.querySelectorAll<HTMLSelectElement>('select.select')];
const chosen = (s: HTMLSelectElement) => s.options[s.selectedIndex]?.value ?? s.value;
async function shown(type: 'audio' | 'image' | 'video', timeout: string, profile: string) {
  workerType.value = type;
  render(<SettingsPage section="worker" />);
  await waitFor(() => expect(selects().map(chosen)).toEqual(expect.arrayContaining([timeout, profile])));
}

describe('worker settings opened on a type', () => {
  it('image: the image timeout and profile', () => shown('image', '45', 'i-prof'));
  it('video: the video timeout and profile', () => shown('video', '120', 'v-prof'));
  it('audio: unchanged', () => shown('audio', '10', 'a-prof'));
});
