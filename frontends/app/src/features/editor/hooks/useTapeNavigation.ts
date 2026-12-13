// The position on the editor tape and every way to move it: the cards and the
// arrows, the rail, the arrow keys, a jump to a draft field or to a scene.
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import type { MutableRef } from 'preact/hooks';
import { PAGES_CHAPTER, findPage } from '../../../api/models';
import type { BookChapter, BookData } from '../../../api/models';
import { navigateTo, position as positionSignal } from '../../../state/positionStore';
import { unitId } from '../carousel/tapeItem';
import { bookScreen, closeBookScreens, openBookScreen, sameScreen, sheetOpen } from '../bookScreen';
import type { BookScreen } from '../bookScreen';
import { findScene, parseTarget } from '../draftFields';
import { openFrame, quickField, quickMore } from '../editorPlace';
import { buildEditorTape, tapeIndexOf, tapeSection } from '../editorTape';
import type { TapeItem } from '../editorTape';
import { fieldHome } from '../frames';
import type { FrameId } from '../frames';
import type { PendingPlace } from './useEditorBook';

export function useTapeNavigation({ bookData, chapters, loading, isDesktop, pendingPlace, seekToPosition }: {
  bookData: BookData | null;
  chapters: BookChapter[];
  loading: boolean;
  isDesktop: boolean;
  /** A draft field to focus once its place is loaded (useEditorBook marks it ready). */
  pendingPlace: MutableRef<PendingPlace | null>;
  /** Of the Player; only the page imports that package (player-contour.guard). Stable. */
  seekToPosition: (chapterId: string, sceneId: string, unitIndex: number, unitId: string | null) => Promise<void>;
}) {
  const screen = bookScreen.value;
  const sheet = sheetOpen.value;

  // ── Editor tape: the one order of the carousel, the arrows and the rail ──
  const tape = useMemo(() => buildEditorTape(bookData), [bookData]);
  const tapeIndex = tapeIndexOf(tape, positionSignal.value);
  const currentItem: TapeItem | null = tape[tapeIndex] ?? null;
  // The position is a page (_pages / page_id): the scene indexes above mean
  // nothing then — the page panel stands in place of the property tabs.
  const pageId = positionSignal.value.chapterId === PAGES_CHAPTER ? positionSignal.value.sceneId : null;
  const page = pageId ? findPage(bookData, pageId) : null;

  const [placeTick, setPlaceTick] = useState(0);

  // ── Carousel navigation — position + seekToPosition. A page goes to the
  //    player as its media pair (_pages / page_id), like from the Navigator. ──
  const goToTapeItem = useCallback((item: TapeItem) => {
    const unit = item.kind === 'unit' ? item.unit : null;
    navigateTo({
      chapterId: item.chapterId,
      sceneId: item.sceneId,
      unitId: unit?.id ?? null,
      chunkId: null,
      unitIndex: item.unitIndex,
    });
    void seekToPosition(item.chapterId, item.sceneId, item.unitIndex, unit ? unitId(unit, item.unitIndex) : null);
  }, []);

  const navigateUnit = useCallback((delta: number) => {
    const at = tapeIndexOf(tape, positionSignal.value);
    const target = at < 0 ? undefined : tape[at + delta];
    if (target) goToTapeItem(target);
  }, [tape, goToTapeItem]);

  // ── Jump to a rail element (plan §5.3) — same semantics as the arrows.
  const jumpToTapeItem = useCallback((item: TapeItem) => {
    if (item.key === tape[tapeIndexOf(tape, positionSignal.value)]?.key) return;
    goToTapeItem(item);
  }, [tape, goToTapeItem]);

  // ── Open the place of a draft field (the unsaved list, a failed check):
  //    element → button, quick row or full-screen view → focus. A move reloads
  //    the editor, so the focus waits for that load.
  const openPlace = (key: string, field: string): void => {
    const p = parseTarget(key);
    const onScreen: BookScreen | null = p.kind === 'hero' || p.kind === 'location' ? { kind: p.kind, id: p.id }
      : p.kind === 'book' ? { kind: 'book' } : null;
    const home = fieldHome(key, field);
    const frame: FrameId | null = onScreen || home === 'quick' || home === 'more' ? null : home as FrameId;
    // The phone shows either a sheet or what is under it; the inspector of the
    // desktop keeps its button.
    if (frame) openFrame.value = frame;
    else if (!isDesktop) openFrame.value = null;
    if (home === 'quick' || home === 'more') quickField.value = field;
    if (home === 'more') quickMore.value = true;
    if (onScreen) openBookScreen(onScreen);
    else if (screen) closeBookScreens();
    const before = positionSignal.value;
    const go = (item: TapeItem | undefined, chapterId: string, sceneId: string): void => {
      if (item) goToTapeItem(item);
      else navigateTo({ chapterId, sceneId, unitId: null, chunkId: null, unitIndex: 0 });
    };
    const unitOf = (ch: string, sc: string) => tape.find((i) => i.kind === 'unit' && i.chapterId === ch && i.sceneId === sc);
    if (p.kind === 'page') {
      if (pageId !== p.id) go(tape.find((i) => i.kind === 'page' && i.sceneId === p.id), PAGES_CHAPTER, p.id);
    } else if (p.kind === 'unit') {
      const index = findScene(bookData, p.chapterId, p.sceneId)?.units?.findIndex((u) => u.id === p.unitId) ?? -1;
      const item = tape.find((i) => i.kind === 'unit' && i.chapterId === p.chapterId && i.sceneId === p.sceneId && i.unitIndex === index);
      if (item && item.key !== currentItem?.key) goToTapeItem(item);
      if (isDesktop) openFrame.value = 'unit'; // until the desktop has the quick block
    } else if (p.kind === 'scene') {
      if (before.chapterId !== p.chapterId || before.sceneId !== p.sceneId) go(unitOf(p.chapterId, p.sceneId), p.chapterId, p.sceneId);
    } else if (p.kind === 'chapter') {
      const first = chapters.find((c) => c.chapter_id === p.chapterId)?.scenes?.[0]?.scene_id;
      if (before.chapterId !== p.chapterId && first) go(unitOf(p.chapterId, first), p.chapterId, first);
    }
    const now = positionSignal.value;
    const moved = now.chapterId !== before.chapterId || now.sceneId !== before.sceneId || now.unitIndex !== before.unitIndex;
    pendingPlace.current = { place: `${key}|${field}`, ready: !moved, screen: onScreen, sheet: !isDesktop && frame !== null };
    setPlaceTick((n) => n + 1);
  };
  useEffect(() => {
    const want = pendingPlace.current;
    // Opening and closing a full-screen view or a sheet ends later, with the history.
    if (!want?.ready || loading || !sameScreen(screen, want.screen) || sheet !== want.sheet) return;
    pendingPlace.current = null;
    const el = [...document.querySelectorAll<HTMLElement>('[data-draft-key]')].find((x) => x.dataset.draftKey === want.place);
    el?.scrollIntoView({ block: 'center' });
    el?.focus({ preventScroll: true });
  }, [loading, placeTick, bookData, screen, sheet]);

  // ── Arrow-key unit navigation (desktop, plan §5.3/§11): Left/Right move the
  //    active unit only when focus is NOT inside an editable control (input,
  //    textarea, select, contenteditable) — text editing shortcuts stay
  //    untouched. Gated by isDesktop so mobile keeps its existing behaviour.
  useEffect(() => {
    if (!isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented) return; // the rail and the menus have arrows of their own
      if (bookScreen.peek() || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      e.preventDefault();
      navigateUnit(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, navigateUnit]);

  // «Where the look is in effect» → open that chapter / scene on «Сцена»
  // (sceneId null — the first scene of the chapter). The position observer
  // reloads the editor onto it, exactly like a tap in the Navigator.
  const goToSceneFromHero = (chapterId: string, sceneId: string | null): void => {
    const ch = chapters.find((c) => c.chapter_id === chapterId);
    const sc = sceneId ? ch?.scenes?.find((s) => s.scene_id === sceneId) : ch?.scenes?.[0];
    if (!ch || !sc?.scene_id) return;
    if (screen) closeBookScreens();
    navigateTo({ chapterId, sceneId: sc.scene_id, unitId: sc.units?.[0]?.id ?? null, unitIndex: 0 });
    openFrame.value = 'scene';
  };

  // ── Carousel data — the neighbours of the current element on the tape ──
  const carousel = {
    prev: tapeIndex >= 0 ? tape[tapeIndex - 1] ?? null : null,
    current: currentItem,
    next: tapeIndex >= 0 ? tape[tapeIndex + 1] ?? null : null,
  };

  return {
    pageId, page, currentItem, carousel,
    railItems: tapeSection(tape, tapeIndex),
    navigateUnit, jumpToTapeItem, openPlace, goToScene: goToSceneFromHero,
  };
}
