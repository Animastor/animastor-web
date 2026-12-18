// @vitest-environment happy-dom
// A hero-card series is a real image_reference command, but it does not go
// through POST /generate. Track its command_id so the Generator nav icon
// pulses gold over the poll (item 8) and settles to SUCCESS / ERROR.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => ({
  POLL_REQUEST_TIMEOUT_MS: 10_000,
  API_BASE: 'http://test',
  getJson: vi.fn(),
  putJson: vi.fn(async () => ({})),
  postJson: vi.fn(async () => ({})),
  postJsonLong: vi.fn(async () => ({})),
  deleteJson: vi.fn(async () => ({})),
  getBlob: vi.fn(async () => new Blob([])),
  retryWithBackoff: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  sse: vi.fn(() => (async function* () { /* no stream events in this test */ })()),
}));

import { getJson } from '../api/client';
import { bookId, generationStatus, resetGenerationStatus, trackHeroSeries } from './generateStore';

const progress = (status: string | null) => ({
  book_id: 'b1', orchestration: 'v2', generated_at: '',
  active: status === 'active', totals: {},
  commands: status == null ? [] : [{ command_id: 'c-1', kind: 'image_reference', status, layers: ['image'], scope: { level: 'book' }, by_layer: {}, scenes: [] }],
});

describe('hero-card series: Generator nav-icon pulse (item 8)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    bookId.value = 'b1';
    resetGenerationStatus();
  });
  afterEach(() => {
    resetGenerationStatus();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('arms RUNNING, keeps it while the command is active, then settles to SUCCESS', async () => {
    const get = vi.mocked(getJson);
    get.mockImplementation(async () => progress('active'));
    trackHeroSeries('c-1');
    expect(generationStatus.value).toBe('RUNNING');
    await vi.advanceTimersByTimeAsync(1500);
    expect(get).toHaveBeenCalledWith('/book/b1/generate/progress', expect.any(Object));
    expect(generationStatus.value).toBe('RUNNING');
    get.mockImplementation(async () => progress('done'));
    await vi.advanceTimersByTimeAsync(1500);
    expect(generationStatus.value).toBe('SUCCESS');
  });

  it('a failed series settles to ERROR; another active command keeps RUNNING', async () => {
    const get = vi.mocked(getJson);
    get.mockImplementation(async () => progress('failed'));
    trackHeroSeries('c-1');
    await vi.advanceTimersByTimeAsync(1500);
    expect(generationStatus.value).toBe('ERROR');

    resetGenerationStatus();
    get.mockImplementation(async () => ({
      ...progress('done'),
      commands: [
        { ...progress('done').commands[0] },
        { command_id: 'other', kind: 'image', status: 'active', layers: ['image'], scope: { level: 'book' }, by_layer: {}, scenes: [] },
      ],
    }));
    trackHeroSeries('c-1');
    await vi.advanceTimersByTimeAsync(1500);
    expect(generationStatus.value).toBe('RUNNING');
  });

  it('no command id: nothing changes (a refused click starts nothing)', () => {
    trackHeroSeries(null);
    expect(generationStatus.value).toBe('IDLE');
  });
});
