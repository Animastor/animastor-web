// The audio timeline of the current element: waveform, unit times with the
// shared range handles, and the playback of the unit range (a page — whole).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { getJson, mediaUrl, putJson } from '../../../api/client';
import { PAGES_CHAPTER } from '../../../api/models';
import type { BookChapter, BookData, BookPage, BookScene, SceneTiming, WaveformData } from '../../../api/models';
import { bookId as bookIdSignal, buildId as buildIdSignal } from '../../../state/generateStore';
import { position as positionSignal } from '../../../state/positionStore';
import { clampUnitDrag } from './timingDrag';

export function useTimeline({ bookData, chapters, currentChIndex, currentScIndex, pageId, page, timelineEpoch }: {
  bookData: BookData | null;
  chapters: BookChapter[];
  currentChIndex: number;
  currentScIndex: number;
  /** The position is a page (null — a scene). */
  pageId: string | null;
  page: BookPage | null;
  /** Grows when the narration may have changed; a move and a re-read after Save leave it. */
  timelineEpoch: number;
}) {
  const [waveformData, setWaveformData] = useState<WaveformData | null>(null);
  // Synchronous mirror — the waveform drag writes it before saveTimings reads it
  // (React setState is async; Android mutated a plain var).
  const timingDataRef = useRef<SceneTiming | null>(null);
  // audio length of the scene on the timeline — the right limit of the last unit's handle
  const audioDurationRef = useRef(0);
  const [timelineVisible, setTimelineVisible] = useState(false);
  // The page whose narration the timeline shows (null — a scene).
  const [timelinePageId, setTimelinePageId] = useState<string | null>(null);
  // The place (timelineKey) whose narration the server does not have yet.
  const [missingAt, setMissingAt] = useState<string | null>(null);
  const timelineLoad = useRef(0);
  // The last read failed (a 404 is an answer, not a failure): the next unit tries again.
  const failed = useRef(false);
  // The narration may have changed while its sound plays: the sound is not cut,
  // the track is read when it stops or at the next unit (TrackLoads.stale, Android).
  const stale = useRef(false);
  /** The book and the place the last read was for. */
  const readFor = useRef('');
  const [selection, setSelection] = useState<{ startMs: number; endMs: number } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const originalTimings = useRef<Record<string, [number, number]>>({});
  const playbackPos = useSignal(-1);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const rafId = useRef<number | null>(null);

  const currentScene = (): BookScene | null => chapters[currentChIndex]?.scenes?.[currentScIndex] ?? null;

  // ── stop playback (no DOM deps) ──
  const stopPlaybackInternal = useCallback(() => {
    if (rafId.current != null) { cancelAnimationFrame(rafId.current); rafId.current = null; }
    playbackPos.value = -1;
    setIsPlaying(false);
    if (audioEl.current) {
      try { audioEl.current.pause(); } catch { /* ignore */ }
      try { audioEl.current.removeAttribute('src'); audioEl.current.load(); } catch { /* ignore */ }
      audioEl.current = null;
    }
  }, [playbackPos]);

  /** The book is closed: nothing to show, nothing to play. */
  const resetTimeline = useCallback(() => {
    stopPlaybackInternal();
    stale.current = false;
    readFor.current = '';
    setWaveformData(null);
    timingDataRef.current = null;
    setSelection(null);
    setTimelineVisible(false);
    setMissingAt(null);
  }, [stopPlaybackInternal]);

  // Leaving the editor stops the sound: the element is detached, so nothing
  // else would pause it.
  useEffect(() => stopPlaybackInternal, [stopPlaybackInternal]);

  // What the timeline shows: the place, its units and whether a page has a
  // narration. Saving text changes none of it — the waveform stays and the
  // sound plays on (§6, задача 2 п.6).
  const timelineScene = currentScene();
  const timelineKey = pageId
    ? `page|${pageId}|${page?.audio != null}`
    : timelineScene ? `scene|${chapters[currentChIndex]?.chapter_id}|${timelineScene.scene_id}|${(timelineScene.units ?? []).map((u) => u.id).join(',')}` : '';

  // ── Timeline: waveform + timings in parallel (loadTimelineData) ──
  const loadTimelineData = useCallback(async () => {
    const bId = bookIdSignal.value;
    const bBuild = buildIdSignal.value;
    if (!bId || !bBuild) return;
    // A slow answer for the previous element must not land on this one.
    const load = ++timelineLoad.current;
    failed.current = false;
    stale.current = false;
    readFor.current = `${bId}|${timelineKey}`;
    // 404 — «audio not ready»; any other failure says nothing about the narration.
    let missing = false;
    const readWave = (path: string) => getJson<WaveformData>(path).catch((e: unknown) => {
      missing = (e as { status?: number } | null)?.status === 404;
      return null;
    });
    if (pageId) {
      // A page has no units: its narration is shown whole, without the timing
      // handles; a page without narration has no timeline at all.
      stopPlaybackInternal();
      setWaveformData(null);
      timingDataRef.current = null;
      setSelection(null);
      setTimelineVisible(false);
      if (page?.audio == null) return;
      const wd = await readWave(`/scene/${encodeURIComponent(bId)}/${PAGES_CHAPTER}/${encodeURIComponent(pageId)}/waveform?build_id=${encodeURIComponent(bBuild)}`);
      if (load !== timelineLoad.current) return;
      setMissingAt(missing ? timelineKey : null);
      failed.current = !wd && !missing;
      if (!wd) return;
      setWaveformData(wd);
      setTimelinePageId(pageId);
      setTimelineVisible(true);
      return;
    }
    const sc = currentScene();
    const ch = chapters[currentChIndex];
    if (!sc || !ch) return;
    const chId = ch.chapter_id ?? '';
    const scId = sc.scene_id ?? '';
    stopPlaybackInternal();
    setWaveformData(null);
    timingDataRef.current = null;
    try {
      const [wd, td] = await Promise.all([
        readWave(`/scene/${encodeURIComponent(bId)}/${encodeURIComponent(chId)}/${encodeURIComponent(scId)}/waveform?build_id=${encodeURIComponent(bBuild)}`),
        getJson<SceneTiming>(`/scene/${encodeURIComponent(bId)}/${encodeURIComponent(chId)}/${encodeURIComponent(scId)}/timings?build_id=${encodeURIComponent(bBuild)}`).catch(() => null),
      ]);
      if (load !== timelineLoad.current) return;
      setTimelinePageId(null);
      setMissingAt(missing ? timelineKey : null);
      failed.current = !missing && !(wd && td);
      if (wd && td) {
        const audioDurationMs = Math.round(wd.duration_sec * 1000);
        audioDurationRef.current = audioDurationMs;
        const computedUnits = td.units
          .slice()
          .sort((a, b) => a.scene_order - b.scene_order)
          .map((u) => {
            const startMs = Math.max(0, u.start_ms ?? 0);
            const endMs = Math.min(Math.max(startMs, u.end_ms ?? startMs), audioDurationMs);
            return { ...u, start_ms: startMs, end_ms: endMs };
          });
        const td2: SceneTiming = { ...td, units: computedUnits };
        originalTimings.current = {};
        computedUnits.forEach((u) => { originalTimings.current[u.unit_id] = [u.start_ms ?? 0, u.end_ms ?? 0]; });
        timingDataRef.current = td2;
        setWaveformData(wd);
        setTimelineVisible(true);
        updateSelectionFromTimings(td2);
      } else {
        setTimelineVisible(false);
      }
    } catch {
      setTimelineVisible(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChIndex, currentScIndex, pageId, bookData, timelineKey, stopPlaybackInternal]);

  // updateTimelineSelection: set waveform selection from the current unit
  function updateSelectionFromTimings(td: SceneTiming | null): void {
    const units = td?.units ?? [];
    const idx = positionSignal.value.unitIndex;
    const unit = units[idx];
    if (unit) {
      setSelection({ startMs: unit.start_ms ?? 0, endMs: unit.end_ms ?? 0 });
    }
  }

  useEffect(() => {
    if (!timelineKey || !bookIdSignal.value) return;
    if (isPlaying && readFor.current === `${bookIdSignal.value}|${timelineKey}`) { stale.current = true; return; }
    void loadTimelineData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelineKey, timelineEpoch]);

  // The sound has ended or was stopped: now the new track is read.
  useEffect(() => {
    if (!isPlaying && stale.current && timelineKey && bookIdSignal.value) void loadTimelineData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  // Another unit of the same scene: only the selection moves — the waveform
  // stays and the sound plays on. (A new scene is the effect above.)
  const { chapterId: posCh, sceneId: posSc, unitIndex } = positionSignal.value;
  const seenUnit = useRef(unitIndex);
  useEffect(() => {
    if (seenUnit.current === unitIndex) return;
    seenUnit.current = unitIndex;
    if (pageId || !timelineScene || timelineScene.scene_id !== posSc || chapters[currentChIndex]?.chapter_id !== posCh) return;
    if (failed.current || stale.current) void loadTimelineData();
    else updateSelectionFromTimings(timingDataRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitIndex]);

  // ── Range drag (handleRangeChange / handleRangeChangeEnd) ──
  const handleRangeChange = useCallback((rawStartMs: number, rawEndMs: number) => {
    const td = timingDataRef.current;
    if (!td) return;
    const idx = positionSignal.value.unitIndex;
    // never past a neighbour, never shorter than MIN_UNIT_MS (the server refuses it)
    const [startMs, endMs] = clampUnitDrag(td.units, idx, rawStartMs, rawEndMs,
      audioDurationRef.current || (td.units[td.units.length - 1]?.end_ms ?? rawEndMs));
    const units = td.units.map((u, i) => {
      if (i === idx) return { ...u, start_ms: startMs, end_ms: endMs };
      // The handles are SHARED boundaries: the left handle is also the previous
      // unit's end, the right handle is also the next unit's start.
      if (i === idx - 1) return { ...u, end_ms: startMs };
      if (i === idx + 1) return { ...u, start_ms: endMs };
      return u;
    });
    const td2 = { ...td, units };
    timingDataRef.current = td2;
    setSelection({ startMs, endMs });
  }, []);

  const saveTimings = useCallback(async () => {
    // The times on screen are of the old narration: not to be written over the new one.
    if (stale.current) { stopPlaybackInternal(); return; }
    const td = timingDataRef.current;
    const sc = currentScene();
    const ch = chapters[currentChIndex];
    const bId = bookIdSignal.value;
    const bBuild = buildIdSignal.value;
    if (!td || !sc || !ch || !bId || !bBuild) return;
    const chId = ch.chapter_id ?? '';
    const scId = sc.scene_id ?? '';
    const load = timelineLoad.current;
    try {
      const res = await putJson<{ units: { unit_id: string; start_ms: number; end_ms: number }[] }>(
        `/scene/${encodeURIComponent(bId)}/${encodeURIComponent(chId)}/${encodeURIComponent(scId)}/timings`,
        { build_id: bBuild, units: td.units.map((u) => ({ unit_id: u.unit_id, start_ms: u.start_ms ?? 0, end_ms: u.end_ms ?? 0 })) }
      );
      if (load !== timelineLoad.current) return; // another track is here by now
      const map = new Map(res.units.map((u) => [u.unit_id, u]));
      const updatedUnits = td.units.map((u) => {
        const r = map.get(u.unit_id);
        return r ? { ...u, start_ms: r.start_ms, end_ms: r.end_ms } : u;
      });
      const td2 = { ...td, units: updatedUnits };
      timingDataRef.current = td2;
      updateSelectionFromTimings(td2);
    } catch {
      // refused (400 invalid_timings / units_mismatch, 409) or lost: what is on screen
      // was NOT saved — re-read the server timings instead of keeping the local ones
      if (load === timelineLoad.current) void loadTimelineData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChIndex, currentScIndex, bookData, loadTimelineData]);

  const handleRangeChangeEnd = useCallback(() => {
    void saveTimings();
  }, [saveTimings]);

  // ── Reset current unit timing ──
  const resetCurrentUnitTiming = useCallback(() => {
    const td = timingDataRef.current;
    if (!td) return;
    const idx = positionSignal.value.unitIndex;
    const unit = td.units[idx];
    if (!unit) return;
    const orig = originalTimings.current[unit.unit_id];
    if (!orig) return;
    const units = td.units.map((u, i) => (i === idx ? { ...u, start_ms: orig[0], end_ms: orig[1] } : u));
    const td2 = { ...td, units };
    timingDataRef.current = td2;
    updateSelectionFromTimings(td2);
    void saveTimings();
  }, [saveTimings]);

  // ── Playback (startPlayback/stopPlayback/togglePlayback) — 1:1 with
  // EditFragment: seek to unit.start_ms, start(), tick every frame and stop at
  // unit.end_ms (Android: `if (cur >= unit.end_ms || cur >= audioDurationMs)
  // stopPlayback()`, plus setOnCompletionListener { stopPlayback() }). ──
  const startPlayback = useCallback(() => {
    const bId = bookIdSignal.value;
    const bBuild = buildIdSignal.value;
    const idx = positionSignal.value.unitIndex;
    // A page plays its whole narration (endMs 0 — to the end of the file).
    const unit = pageId ? null : timingDataRef.current?.units?.[idx];
    const chId = pageId ? PAGES_CHAPTER : chapters[currentChIndex]?.chapter_id;
    const scId = pageId ?? currentScene()?.scene_id;
    if (!bId || !bBuild || !chId || !scId || (!pageId && !unit)) return;
    // Range to play — the current unit's timing boundary on the scene timeline.
    const startMs = unit?.start_ms ?? 0;
    const endMs = unit?.end_ms ?? 0;

    if (!audioEl.current) {
      const a = new Audio(mediaUrl(`/scene/${encodeURIComponent(bId)}/${encodeURIComponent(chId)}/${encodeURIComponent(scId)}/audio?build_id=${encodeURIComponent(bBuild)}`));
      a.preload = 'auto';
      audioEl.current = a;
    }
    const a = audioEl.current;
    // MediaPlayer.setOnCompletionListener { stopPlayback() }.
    a.onended = () => stopPlaybackInternal();

    const play = () => {
      // p.seekTo(unit.start_ms.toInt()) — clamp to the seekable duration.
      const durSec = a.duration && isFinite(a.duration) ? a.duration : Number.MAX_SAFE_INTEGER;
      const seekSec = Math.max(0, Math.min(startMs / 1000, durSec));
      const applySeek = () => { try { a.currentTime = seekSec; } catch { /* not seekable yet */ } };
      applySeek();
      void a.play().then(() => {
        // Belt & suspenders: a few browsers reset currentTime when play() begins
        // (or the first seek was issued before data was buffered). Now that the
        // backend answers Range requests with 206, re-apply the seek once playback
        // is actually running so the range plays from its start marker.
        if (Math.abs((a.currentTime || 0) - seekSec) > 0.25) {
          try { a.currentTime = seekSec; } catch { /* ignore */ }
        }
      }).catch(() => {});
      setIsPlaying(true);
      if (rafId.current != null) cancelAnimationFrame(rafId.current);
      const tick = () => {
        if (!audioEl.current) return;
        const cur = audioEl.current.currentTime * 1000;
        const dur = audioEl.current.duration && isFinite(audioEl.current.duration)
          ? audioEl.current.duration * 1000
          : Number.POSITIVE_INFINITY;
        playbackPos.value = cur;
        if ((endMs > 0 && cur >= endMs) || cur >= dur) {
          stopPlaybackInternal();
          return;
        }
        rafId.current = requestAnimationFrame(tick);
      };
      rafId.current = requestAnimationFrame(tick);
    };
    // readyState >= 1 (HAVE_METADATA) ⇒ seekable; a metadata race (readyState
    // landing on 1 before the listener attaches) would otherwise skip play().
    if (a.readyState >= 1) {
      play();
    } else {
      const onReady = () => {
        a.removeEventListener('loadedmetadata', onReady);
        play();
      };
      a.addEventListener('loadedmetadata', onReady);
      a.addEventListener('error', () => stopPlaybackInternal(), { once: true });
      a.load();
    }
  }, [currentChIndex, currentScIndex, pageId, bookData, stopPlaybackInternal, playbackPos]);

  const togglePlayback = useCallback(() => {
    if (isPlaying) stopPlaybackInternal();
    else startPlayback();
  }, [isPlaying, startPlayback, stopPlaybackInternal]);

  return {
    /** Shown only for the element it was loaded for. */
    visible: timelineVisible && timelinePageId === pageId,
    /** It has no narration yet (a page made silent on purpose does not count). */
    missing: missingAt !== null && missingAt === timelineKey,
    waveformData,
    selection,
    isPlaying,
    playbackPos,
    /** Unit times as they are on the waveform now. */
    timings: timingDataRef.current,
    handleRangeChange,
    handleRangeChangeEnd,
    resetCurrentUnitTiming,
    togglePlayback,
    stopPlayback: stopPlaybackInternal,
    resetTimeline,
  };
}
