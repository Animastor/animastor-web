// The editor waveform drag never leaves a unit shorter than MIN_UNIT_MS or a
// boundary past its neighbour (the server refuses those, @animastor/player 0.5.2).
// Scene sc-42f603b3 as the editor shows it (proportional, 21.936 s).
import { describe, expect, it } from 'vitest';
import { clampUnitDrag, MIN_UNIT_MS } from './timingDrag';

const u = (s: number, e: number) => ({ start_ms: s, end_ms: e });
const SHOWN = [u(0, 2032), u(2032, 11914), u(11914, 17030), u(17030, 21936)];
const DUR = 21936;

describe('clampUnitDrag (sc-42f603b3)', () => {
  it('a drag inside the limits is kept', () => {
    expect(clampUnitDrag(SHOWN, 1, 2032, 12500, DUR)).toEqual([2032, 12500]);
  });
  it('right handle onto / past the next unit end stops MIN before it', () => {
    expect(clampUnitDrag(SHOWN, 1, 2032, 17030, DUR)).toEqual([2032, 17030 - MIN_UNIT_MS]);
    expect(clampUnitDrag(SHOWN, 1, 2032, 30000, DUR)).toEqual([2032, 17030 - MIN_UNIT_MS]);
  });
  it('left handle onto / before the previous unit start stops MIN after it', () => {
    expect(clampUnitDrag(SHOWN, 2, 0, 17030, DUR)).toEqual([2032 + MIN_UNIT_MS, 17030]);
  });
  it('the dragged unit itself keeps MIN', () => {
    const [s, e] = clampUnitDrag(SHOWN, 2, 15000, 15050, DUR);
    expect(e - s).toBe(MIN_UNIT_MS);
  });
  it('first unit: start >= 0; last unit: end <= audio end', () => {
    expect(clampUnitDrag(SHOWN, 0, -500, 2032, DUR)).toEqual([0, 2032]);
    expect(clampUnitDrag(SHOWN, 3, 17030, 25000, DUR)).toEqual([17030, DUR]);
    expect(clampUnitDrag(SHOWN, 3, 21900, 21936, DUR)).toEqual([DUR - MIN_UNIT_MS, DUR]);
  });
  it('after the drag every unit is >= MIN and in order (shared boundaries applied as the editor does)', () => {
    for (const [idx, s0, e0] of [[1, -1e6, 1e6], [2, 0, 0], [0, 5000, 100], [3, 0, 1e6]] as const) {
      const [s, e] = clampUnitDrag(SHOWN, idx, s0, e0, DUR);
      const units = SHOWN.map((x, i) => (i === idx ? u(s, e) : i === idx - 1 ? u(x.start_ms!, s) : i === idx + 1 ? u(e, x.end_ms!) : x));
      for (let i = 0; i < units.length; i++) {
        expect(units[i].end_ms! - units[i].start_ms!).toBeGreaterThanOrEqual(MIN_UNIT_MS);
        if (i > 0) expect(units[i].start_ms).toBe(units[i - 1].end_ms);
      }
    }
  });
});
