// Manual unit boundaries in the editor waveform (19.12.2026, parity: android
// EditFragment.clampUnitDrag). The server (@animastor/player 0.5.2 PUT /timings)
// refuses a unit shorter than MIN_UNIT_MS or a boundary past its neighbour; the
// drag never produces one: the dragged unit keeps at least MIN_UNIT_MS, its left
// handle stops MIN_UNIT_MS after the previous unit's start, its right handle
// MIN_UNIT_MS before the next unit's end (the last one — at the audio end).

export const MIN_UNIT_MS = 200;

export interface DragUnit { start_ms: number | null; end_ms: number | null }

/** The dragged range of unit [idx] clamped so every unit stays >= MIN_UNIT_MS
 *  and in order. Returns [startMs, endMs]. */
export function clampUnitDrag(units: DragUnit[], idx: number, startMs: number, endMs: number, durationMs: number): [number, number] {
  const prevStart = idx > 0 ? (units[idx - 1]?.start_ms ?? 0) : null;
  const nextEnd = idx + 1 < units.length ? (units[idx + 1]?.end_ms ?? durationMs) : null;
  const lo = prevStart == null ? 0 : prevStart + MIN_UNIT_MS;
  const hi = nextEnd == null ? durationMs : nextEnd - MIN_UNIT_MS;
  let s = Math.round(startMs);
  let e = Math.round(endMs);
  s = Math.max(lo, Math.min(s, hi - MIN_UNIT_MS));
  e = Math.max(s + MIN_UNIT_MS, Math.min(e, hi));
  return [s, e];
}
