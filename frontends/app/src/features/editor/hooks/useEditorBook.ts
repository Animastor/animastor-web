// The book of the editor: reading it (with retries), the chapter / scene of the
// position in it, following changes made elsewhere, and the position label.
// The draft is not here — every answer only goes through reconcileDraft.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { MutableRef } from 'preact/hooks';
import { getJson, postJson } from '../../../api/client';
import { PAGES_CHAPTER, findPage, firstElementPosition, formatPositionLabel, positionLabels } from '../../../api/models';
import type { AppConfig, BookData } from '../../../api/models';
import { t, tf } from '../../../app/i18n';
import { bookId as bookIdSignal, onPlaybackPrepared } from '../../../state/generateStore';
import { navigateTo, position as positionSignal } from '../../../state/positionStore';
import { resilientReload, sharedRecovery } from '../../../state/resilientReloader';
import { bookResource, emitLocal, onResourceInvalidated } from '../../../state/resourceInvalidations';
import { unsupportedVbook } from '../../heroes/heroModel';
import type { UnsupportedVbook } from '../../heroes/heroModel';
import type { BookScreen } from '../bookScreen';
import { bookWrites, saveIdle, saving } from '../draftSave';
import { draftBook, markBookStale, promptLimit, reconcileDraft } from '../draftStore';
import { buildEditorTape } from '../editorTape';

export interface PendingPlace {
  /** `target|field` */
  place: string;
  /** The book of the new position is loaded. */
  ready: boolean;
  /** The full-screen view the field is on; null — the editor itself. */
  screen: BookScreen | null;
  /** The field is in a bottom sheet. */
  sheet: boolean;
}

/** `resetTimeline` — closes the timeline together with the book (the timeline
 *  hook needs the book, so it comes after this one and fills the ref). */
export function useEditorBook(resetTimeline: MutableRef<() => void>) {
  const [bookData, setBookData] = useState<BookData | null>(null);
  const [currentChIndex, setCurrentChIndex] = useState(0);
  const [currentScIndex, setCurrentScIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [posLabel, setPosLabel] = useState(t('navigate_no_position'));
  const [unitCountText, setUnitCountText] = useState('');
  const [hasUnits, setHasUnits] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  // Reload recovery notice ("retrying automatically…") — never an error wall;
  // content already on screen stays visible and usable underneath.
  const [updateNotice, setUpdateNotice] = useState(false);
  // The book on the server is VBook 3.1 (or newer than this client): a
  // dedicated screen state, not the generic load error (VBOOK_FORMAT_V4.md §9).
  const [unsupported, setUnsupported] = useState<UnsupportedVbook | null>(null);

  // A reload that may have changed the narration (the book opened, a finished
  // generation, a change made elsewhere) reloads the timeline; a move of the
  // position and a re-read after Save do not.
  const [timelineEpoch, setTimelineEpoch] = useState(0);

  const bid = bookIdSignal.value;
  const chapters = bookData?.chapters ?? [];

  // ── clearEditor ──
  const clearEditor = useCallback(() => {
    setLoading(false);
    setBookData(null);
    setCurrentChIndex(0);
    setCurrentScIndex(0);
    setPosLabel(t('navigate_no_position'));
    setErrorText(null);
    setUpdateNotice(false);
    setUnsupported(null);
    setHasUnits(false);
    setUnitCountText('');
    resetTimeline.current();
  }, []);

  // Every GET /book answer goes through here: the draft is compared with it
  // (§6.3) before the fields show it. An answer about a closed book is dropped.
  const showBook = useCallback((bId: string, fresh: BookData): boolean => {
    if (bookIdSignal.value !== bId) return false;
    reconcileDraft(fresh);
    setBookData(fresh);
    return true;
  }, []);

  // A GET that a Save overtook would bring the old values back — read again.
  const readBook = useCallback(async (bId: string): Promise<BookData> => {
    for (;;) {
      const before = bookWrites();
      const fresh = await getJson<BookData>(`/book/${encodeURIComponent(bId)}`);
      if (before === bookWrites()) return fresh;
    }
  }, []);

  // For a change made elsewhere: while our own save is on its way, its values may
  // already be on the server and not yet in the draft — wait for it to end.
  const readAfterSave = useCallback(async (bId: string): Promise<BookData> => {
    for (;;) {
      await saveIdle();
      const fresh = await readBook(bId);
      if (!saving.peek()) return fresh;
    }
  }, [readBook]);

  // Save re-reads the book itself (features/editor/draftSave) — show its copy.
  const seenBook = useRef(draftBook.value);
  useEffect(() => {
    const fresh = draftBook.value;
    if (fresh === seenBook.current) return;
    seenBook.current = fresh;
    if (fresh) setBookData(fresh);
  }, [draftBook.value]);
  // Nobody follows the book while the editor is closed: the next Save re-reads it.
  useEffect(() => markBookStale, []);

  // Canonical book JSON re-read after THIS client's own write — store it and
  // report a LOCAL invalidation (Android Repository.notifyBookChanged parity):
  // every local write path funnels here so the data layer (playback preload
  // cache) can evict JSON-derived data uniformly. EXTERNAL events are emitted
  // by the AI Assistant and by the server's events (bookEvents.ts) — this editor only consumes those.
  const applyFreshBook = useCallback((bId: string, fresh: BookData) => {
    if (showBook(bId, fresh)) emitLocal(bookResource(bId));
  }, [showBook]);

  // VBook 5: after a page / cover / title page change re-read the canonical book
  // (thin client: the server decided what changed and what became stale).
  const reloadAfterPageChange = useCallback(() => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    markBookStale();
    void getJson<BookData>(`/book/${encodeURIComponent(bId)}`).then((fresh) => {
      applyFreshBook(bId, fresh);
      setErrorText(null);
      // The page under the position is gone (cover deleted) → the first element.
      const p = positionSignal.value;
      if (p.chapterId === PAGES_CHAPTER && p.sceneId && !findPage(fresh, p.sceneId)) {
        const first = firstElementPosition(fresh);
        if (first) navigateTo({ ...first, unitId: null, chunkId: null, unitIndex: 0 });
      }
    }).catch(() => {
      // The change went through, but the screen no longer shows the book:
      // say so instead of leaving stale values on screen (bug 8).
      setErrorText(t('edit_load_failed'));
    });
  }, [applyFreshBook]);

  // Ref mirror for the resilient reload failure path: "is there already
  // content on screen?" must not put bookData into loadAndSync's deps.
  const bookDataRef = useRef<BookData | null>(null);
  // A draft field to focus once its place is on screen (openPlace).
  const pendingPlace = useRef<PendingPlace | null>(null);
  bookDataRef.current = bookData;

  // ── loadAndSync: fetch book + sync chapter/scene indexes ──
  // Reload recovery layer (EditFragment parity): the fetch goes through the
  // resilient reloader — bounded backoff 1s→2s→5s→10s + connectivity-restore
  // fast path. Content already on screen is NEVER replaced by an error: a
  // transient failure shows the unobtrusive retry notice while attempts run;
  // the hard edit_load_failed error is reserved for the initial load.
  // `quiet` — the place did not change (a finished generation, the assistant):
  // the fields stay on screen, the focus and the caret too.
  // `moved` — only the position did: the timeline follows it by itself.
  const loadSeq = useRef(0);
  // A timeline reload is due; it survives a load overtaken by a move.
  const timelineDue = useRef(false);
  const loadAndSync = useCallback(async (chId: string | null, scId: string | null, quiet = false, moved = false) => {
    if (!moved) timelineDue.current = true;
    const bId = bookIdSignal.value;
    if (!bId) {
      clearEditor();
      return;
    }
    const seq = ++loadSeq.current;
    if (!quiet || bookDataRef.current == null) setLoading(true);
    // An unsupported book version is a final answer, not a network blip: it
    // must not go through the retry backoff.
    let wrongVersion: UnsupportedVbook | null = null;
    const result = await resilientReload({
      recovery: sharedRecovery(),
      attempt: async () => {
        try {
          return await (quiet ? readAfterSave : readBook)(bId);
        } catch (e) {
          wrongVersion = unsupportedVbook(e);
          if (wrongVersion) return null;
          throw e;
        }
      },
      onRetry: () => setUpdateNotice(true),
    });
    if (seq !== loadSeq.current) return; // a newer load is on its way
    // The book was closed or replaced while the answer was on its way: the
    // spinner belongs to the book that asked for it, not to the new one.
    if (bookIdSignal.value !== bId) { setLoading(false); return; }
    if (wrongVersion) {
      setUpdateNotice(false);
      setBookData(null);
      setErrorText(null);
      setUnsupported(wrongVersion);
      setLoading(false);
      return;
    }
    if (result.kind === 'success' && result.value) {
      setUnsupported(null);
      setUpdateNotice(false);
      if (!showBook(bId, result.value)) return;
      setErrorText(null);
      if (timelineDue.current) { timelineDue.current = false; setTimelineEpoch((n) => n + 1); }
      // snapshotCurrentBook() — fire-and-forget server snapshot (non-fatal).
      void postJson(`/book/${encodeURIComponent(bId)}/snapshot`).catch(() => {});
      const chs = result.value.chapters ?? [];
      const nc = Math.max(0, chs.findIndex((c) => c.chapter_id === chId));
      const ns = Math.max(0, (chs[nc]?.scenes ?? []).findIndex((s) => s.scene_id === scId));
      setCurrentChIndex(nc);
      setCurrentScIndex(ns);
    } else {
      // "Data really unavailable" vs "network blip": the hard error only
      // fires when there is nothing on screen yet.
      setUpdateNotice(false);
      if (bookDataRef.current == null) setErrorText(t('edit_load_failed'));
    }
    if (pendingPlace.current) pendingPlace.current.ready = true;
    setLoading(false);
  }, [clearEditor, readBook, readAfterSave, showBook]);

  // ── External book change: the canonical JSON was rewritten outside the
  //    editor's save flow. Untouched fields follow the server; the draft stays,
  //    and a field changed on both sides becomes a conflict (§6.3).
  const refreshExternal = useCallback(async () => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    const p = positionSignal.value;
    if (p.chapterId != null && p.sceneId != null) {
      await loadAndSync(p.chapterId, p.sceneId, true);
      return;
    }
    // No position anchored (book open, nothing selected) — still refresh the
    // entity-table snapshot, without emitting a spurious LOCAL event.
    const result = await resilientReload({
      recovery: sharedRecovery(),
      attempt: () => readAfterSave(bId),
      onRetry: () => setUpdateNotice(true),
    });
    setUpdateNotice(false);
    if (result.kind === 'success') showBook(bId, result.value);
  }, [loadAndSync, readAfterSave, showBook]);

  // ── Observe position (observePosition) — reload on every position change ──
  // The draft is not touched: it belongs to the book, not to the place (§6.5).
  // `undefined` — not initialised yet; `null` — a book is open with no position.
  // Seeding the ref in the render on every `null` would hide the first position
  // the auto-position effect puts on the tape, so the book never loads (bug 1).
  const lastPosKey = useRef<string | null | undefined>(undefined);
  if (lastPosKey.current === undefined) {
    const p = positionSignal.value;
    lastPosKey.current = p.chapterId && p.sceneId ? `${p.chapterId}|${p.sceneId}|${p.unitIndex}` : null;
  }
  useEffect(() => {
    const p = positionSignal.value;
    const key = p.chapterId && p.sceneId ? `${p.chapterId}|${p.sceneId}|${p.unitIndex}` : null;
    if (key !== lastPosKey.current) {
      lastPosKey.current = key;
      if (p.chapterId != null && p.sceneId != null) {
        void loadAndSync(p.chapterId, p.sceneId, false, true);
      } else if (!bookIdSignal.value) {
        clearEditor();
      }
    }
  }, [positionSignal.value, loadAndSync, clearEditor]);

  // ── Backend editor limits (imagePromptMaxChars) — fetched once on mount ──
  useEffect(() => {
    void getJson<AppConfig>('/config')
      .then((cfg) => {
        const v = cfg.limits?.image_prompt_max_chars;
        if (typeof v === 'number' && v > 0) promptLimit.value = v;
      })
      .catch(() => { /* limit stays undefined → fields render without a counter */ });
  }, []);

  // ── Reload on book change / playbackPrepared (generation completion) ──
  useEffect(() => {
    const p = positionSignal.value;
    if (bid && p.chapterId != null && p.sceneId != null) {
      void loadAndSync(p.chapterId, p.sceneId);
    }
    return onPlaybackPrepared((prep) => {
      if (bookIdSignal.value && bookIdSignal.value === prep.bookId) {
        const pp = positionSignal.value;
        if (pp.chapterId != null && pp.sceneId != null) void loadAndSync(pp.chapterId, pp.sceneId, true);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid, loadAndSync]);

  // ── Invalidation pipeline (view layer — Android EditFragment parity): the
  //    book bundle changed OUTSIDE the editor's own save flow (AI Assistant
  //    patch, another device). Re-read the canonical JSON so tables and fields
  //    show fresh values without any manual reload — including when the editor
  //    stayed mounted under the assistant dock, or the user just switched back
  //    to the editor (the position observer alone never re-fires for those).
  //    LOCAL events are ignored on purpose: every save/entity/delete path here
  //    already re-fetches.
  useEffect(() => {
    return onResourceInvalidated((e) => {
      const currentBook = bookIdSignal.value;
      if (e.kind !== 'EXTERNAL') return;
      if (!currentBook || e.resource !== bookResource(currentBook)) return;
      void refreshExternal();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshExternal]);

  // ── Auto-position when a book is loaded but no position is selected yet
  //    (EditFragment.loadBookAndAutoPosition parity): a fresh generation can
  //    finish with the position still unset — the RAW_IMPORTED book had no
  //    scenes at import time, so importBookFromFile navigated to null and the
  //    editor would otherwise stay empty. Anchor at the first element of
  //    playback_order (the cover, if any), exactly like Android EditFragment.
  //    applyGenerationResults
  //    also sets the position on generation completion, so this fallback only
  //    fires when the editor is opened directly with a loaded book + null
  //    position (mount or book change).
  const loadBookAndAutoPosition = useCallback(async () => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    const result = await resilientReload({
      recovery: sharedRecovery(),
      attempt: () => getJson<BookData>(`/book/${encodeURIComponent(bId)}`),
    });
    if (result.kind !== 'success') return;
    // Race guard: the user may have picked a position elsewhere while the
    // fetch was in flight — never clobber a newer choice.
    if (positionSignal.value.chapterId != null) return;
    const first = buildEditorTape(result.value)[0];
    if (first) {
      navigateTo({
        chapterId: first.chapterId,
        sceneId: first.sceneId,
        unitId: first.kind === 'unit' ? first.unit?.id ?? null : null,
        chunkId: null,
        unitIndex: 0,
      });
    }
  }, []);

  useEffect(() => {
    const p = positionSignal.value;
    if (p.chapterId == null && bookIdSignal.value) {
      void loadBookAndAutoPosition();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid, loadBookAndAutoPosition]);

  // ── Position label (updatePositionLabel) + unit count ──
  useEffect(() => {
    const p = positionSignal.value;
    if (p.chapterId === PAGES_CHAPTER) {
      // a page: its server label («Обложка», «Титул: Глава первая»)
      setPosLabel(positionLabels(bookData, p.chapterId, p.sceneId)?.scene ?? t('navigate_no_position'));
      setHasUnits(false);
      setUnitCountText('');
      return;
    }
    const ch = chapters[currentChIndex];
    const sc = ch?.scenes?.[currentScIndex];
    const totalUnits = sc?.units?.length ?? 0;
    setHasUnits(totalUnits > 0);
    setUnitCountText(totalUnits > 0 ? tf('edit_unit_label', Math.min(p.unitIndex, totalUnits - 1) + 1, totalUnits) : '');
    if (!p.chapterId || !ch) {
      setPosLabel(t('navigate_no_position'));
      return;
    }
    // VBook 5: chapter / scene labels from the server (display_label)
    const labels = positionLabels(bookData, ch.chapter_id ?? null, sc?.scene_id ?? null);
    setPosLabel(labels ? formatPositionLabel(labels, null) : '—');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentChIndex, currentScIndex, bookData, positionSignal.value]);

  // After a write of this client: read the canonical book, no retries.
  const refreshBook = useCallback(async () => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    markBookStale(); // our own write raised a rev: a save before the answer reads the book first
    try {
      const fresh = await getJson<BookData>(`/book/${encodeURIComponent(bId)}`);
      applyFreshBook(bId, fresh);
      setErrorText(null);
    } catch {
      // The write succeeded but the screen cannot show its result (bug 8).
      setErrorText(t('edit_load_failed'));
    }
  }, [applyFreshBook]);

  return {
    bookData, chapters, currentChIndex, currentScIndex,
    loading, errorText, setErrorText, updateNotice, unsupported,
    posLabel, unitCountText, hasUnits,
    timelineEpoch, pendingPlace,
    applyFreshBook, refreshBook, reloadAfterPageChange,
  };
}
