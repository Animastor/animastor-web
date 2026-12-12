// Test stand-in for the browser history: entries on one page whose go() answers
// later with popstate, as in a browser (happy-dom reloads the page instead).
import { vi } from 'vitest';

export interface FakeHistory { entries: Array<{ url: string; state: unknown }>; index: number }

export function installFakeHistory(url = '/edit'): FakeHistory {
  const fake: FakeHistory = { entries: [{ url: '/play', state: null }, { url, state: null }], index: 1 };
  const go = (delta: number): void => {
    setTimeout(() => {
      const to = fake.index + delta;
      if (to < 0 || to >= fake.entries.length) return;
      fake.index = to;
      window.dispatchEvent(new PopStateEvent('popstate', { state: fake.entries[to].state }));
    }, 0);
  };
  vi.stubGlobal('history', {
    get state() { return fake.entries[fake.index].state; },
    get length() { return fake.entries.length; },
    pushState(state: unknown, _title: string, to?: string) {
      fake.entries.splice(fake.index + 1);
      fake.entries.push({ url: to ?? fake.entries[fake.index].url, state: structuredClone(state) });
      fake.index += 1;
    },
    replaceState(state: unknown, _title: string, to?: string) {
      fake.entries[fake.index] = { url: to ?? fake.entries[fake.index].url, state: structuredClone(state) };
    },
    go, back: () => go(-1), forward: () => go(1),
  });
  // The layer signal follows the new history.
  window.dispatchEvent(new PopStateEvent('popstate'));
  return fake;
}
