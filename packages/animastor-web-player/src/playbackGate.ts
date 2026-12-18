// Pure reveal-gate logic for the player (T2.2 — unit tested). No DOM, no
// signals, no imports from playbackStore.ts: the whole gate math lives here so
// the three T2.2 scenarios (frame vs position) are testable without a browser.
// playbackStore.ts imports these; IuImageItem satisfies GateIu structurally.
//
// The gate (audio master timeline): after a unit seek the video may reveal the
// surface only once the player is positioned INSIDE the selected unit — the
// raw seek target plus a tolerance (the video can drift a few frames from the
// audio timeline; revealing at start_ms could show the PREVIOUS unit's tail
// frame), clamped so a unit shorter than the tolerance never reveals the video
// already inside the NEXT unit:
//
//   revealPosition = min(unitStart + tolerance, unitEnd - safetyMargin)
//
// T2.1/T2.2: reveal is an AND-gate — the position must be past the gate AND a
// frame must actually be decodable (web: readyState >= HAVE_CURRENT_DATA;
// Android: STATE_READY). Either condition alone must NOT reveal.

/** Minimal shape of an IU item the gate math needs (IuImageItem satisfies it
 *  structurally). */
export interface GateIu {
  startMs: number | null;
  durationMs: number;
}

// Reveal tolerance for the video layer after a unit seek: ~4 frames at 24fps.
export const UNIT_REVEAL_TOLERANCE_MS = 150;
// Keep the reveal position inside the SELECTED unit: never land on (or past)
// the unit's end boundary — a unit shorter than the tolerance would otherwise
// reveal the video already inside the NEXT unit. ~1 frame at 24fps.
export const UNIT_REVEAL_SAFETY_MARGIN_MS = 40;

/** Start offsets (ms) of ALL units on the AUDIO master timeline — the one
 *  boundary list the unit seek ("Старт" from a unit), the position → unit
 *  mapping (subtitles, unit change) and the reveal gate read (19.12.2026).
 *  A unit's own start_ms (server boundary) when present and not before the
 *  previous unit; otherwise the previous start + its durationMs (cumulative —
 *  legacy storyboards without timestamps). A missing start_ms is never read
 *  as 0: that showed the last such unit from the scene start (sc-42f603b3). */
export function unitStarts(ius: GateIu[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < ius.length; i++) {
    const own = ius[i]?.startMs;
    const prev = i > 0 ? out[i - 1] + Math.max(0, ius[i - 1]?.durationMs ?? 0) : 0;
    const floor = i > 0 ? out[i - 1] : 0;
    out.push(own != null && Number.isFinite(own) && own >= floor ? own : prev);
  }
  return out;
}

/** Start offset (ms) of a unit on the AUDIO master timeline (unitStarts). */
export function unitStartMs(ius: GateIu[], unitIndex: number): number {
  if (!ius || unitIndex <= 0 || ius.length === 0) return 0;
  const starts = unitStarts(ius);
  return starts[Math.min(unitIndex, starts.length - 1)];
}

/** End offset (ms) of a unit on the AUDIO master timeline: the next unit's
 *  start (unitStarts), the last unit — its start + durationMs. Bounds the
 *  reveal gate so a unit shorter than the reveal tolerance never reveals the
 *  video inside the NEXT unit. */
export function unitEndMs(ius: GateIu[], unitIndex: number): number {
  if (!ius || ius.length === 0) return 0;
  const starts = unitStarts(ius);
  const i = Math.max(0, Math.min(unitIndex, ius.length - 1));
  if (i + 1 < starts.length) return starts[i + 1];
  return starts[i] + Math.max(0, ius[i]?.durationMs ?? 0);
}

/** The unit playing at audio position [posMs]: the last unit whose start
 *  (unitStarts) is <= posMs — a zero-width unit is passed over. The same
 *  boundaries the unit seek uses, so "Старт" from unit N shows unit N. */
export function unitIndexAt(ius: GateIu[], posMs: number): number {
  if (!ius || ius.length === 0) return 0;
  const starts = unitStarts(ius);
  let idx = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] <= posMs) idx = i;
    else break;
  }
  return idx;
}

/** Reveal gate (sec) for the video layer after a unit seek: the raw seek
 *  target plus the tolerance, clamped to stay INSIDE the selected unit
 *  (audio master timeline) — `revealPosition = min(unitStart + tolerance,
 *  unitEnd - safetyMargin)`. Falls back to the raw gate when the unit
 *  boundaries aren't available. */
export function unitRevealGateSec(ius: GateIu[], unitIndex: number, targetSec: number): number {
  const raw = targetSec + UNIT_REVEAL_TOLERANCE_MS / 1000;
  if (!ius || ius.length === 0 || unitIndex < 0 || unitIndex >= ius.length) return raw;
  const end = unitEndMs(ius, unitIndex) / 1000;
  return Math.max(targetSec, Math.min(raw, end - UNIT_REVEAL_SAFETY_MARGIN_MS / 1000));
}

/** T2.1/T2.2 AND-gate for the unit-seek reveal. Reveal only when ALL hold:
 *  the seek has landed (not in flight), a frame is actually decodable
 *  ([hasFrame] — web: readyState >= HAVE_CURRENT_DATA), a gate is armed
 *  ([revealGateSec] >= 0), the position is past the gate AND still inside the
 *  selected unit ([withinUnit]). Each condition alone must NOT reveal. */
export function shouldRevealSeekVideo(o: {
  seekInFlight: boolean;
  hasFrame: boolean;
  revealGateSec: number; // < 0 ⇒ no gate armed
  posSec: number;
  withinUnit: boolean;
}): boolean {
  if (o.seekInFlight || !o.hasFrame || o.revealGateSec < 0) return false;
  return o.posSec >= o.revealGateSec && o.withinUnit;
}
