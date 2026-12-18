// 19.12.2026 — «За пределами алгоритмов», Пролог, sc-42f603b3 (4 units, 21.936 s):
// the player showed unit 3 from the scene start and held it; units 1 and 2 never.
// The storyboard answered start_ms = null for units 2 and 3 (@animastor/player
// 0.5.0), and the position → unit loop read null as 0. Now ONE boundary list
// (playbackGate.unitStarts) drives the unit change, the subtitles and the seek
// of "Старт" from a unit.
import { describe, expect, it } from 'vitest';
import { unitEndMs, unitIndexAt, unitStartMs, unitStarts } from '../src/playbackGate';
import type { GateIu } from '../src/playbackGate';

const iu = (startMs: number | null, durationMs: number): GateIu => ({ startMs, durationMs });

// What @animastor/player 0.5.1 answers for the scene (= GET /timings, the editor).
const FIXED: GateIu[] = [iu(0, 2032), iu(2032, 9882), iu(11914, 5116), iu(17030, 4906)];
// What 0.5.0 answered (image_units 0–17904, 17904–17904 ×2, 17904–21936).
const OLD: GateIu[] = [iu(0, 17904), iu(null, 9882), iu(null, 5116), iu(17904, 4032)];

describe('unit boundaries of sc-42f603b3 (player = editor)', () => {
  it('the server boundaries are taken as they are', () => {
    expect(unitStarts(FIXED)).toEqual([0, 2032, 11914, 17030]);
    expect([0, 1, 2, 3].map((i) => unitEndMs(FIXED, i))).toEqual([2032, 11914, 17030, 21936]);
  });

  it('position → unit: every unit is shown in its own span, in order', () => {
    const at = (ms: number) => unitIndexAt(FIXED, ms);
    expect([0, 1500, 2031].map(at)).toEqual([0, 0, 0]);
    expect([2032, 6000, 11913].map(at)).toEqual([1, 1, 1]);
    expect([11914, 15000].map(at)).toEqual([2, 2]);
    expect([17030, 21000, 30000].map(at)).toEqual([3, 3, 3]);
  });

  it('"Старт" from unit N: the audio seek and the shown unit agree for every N', () => {
    for (let n = 0; n < FIXED.length; n++) {
      const seek = unitStartMs(FIXED, n);
      expect(unitIndexAt(FIXED, seek)).toBe(n);
    }
    expect(unitStartMs(FIXED, 2)).toBe(11914);
  });

  it('a missing start_ms is never read as 0: the scene start shows unit 1, not unit 3', () => {
    expect(unitIndexAt(OLD, 0)).toBe(0);
    expect(unitIndexAt(OLD, 1000)).toBe(0);
    const starts = unitStarts(OLD);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThanOrEqual(starts[i - 1]);
  });

  it('zero-width units are passed over, the order is kept', () => {
    const zero: GateIu[] = [iu(0, 1000), iu(1000, 0), iu(1000, 2000)];
    expect(unitIndexAt(zero, 1000)).toBe(2);
    expect(unitIndexAt(zero, 999)).toBe(0);
  });

  it('a legacy storyboard without timestamps: cumulative durations', () => {
    const legacy: GateIu[] = [iu(null, 1000), iu(null, 2000), iu(null, 500)];
    expect(unitStarts(legacy)).toEqual([0, 1000, 3000]);
    expect(unitIndexAt(legacy, 2999)).toBe(1);
  });
});
