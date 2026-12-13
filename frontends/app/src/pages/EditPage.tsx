// EditPage — 1:1 with EditFragment.kt + fragment_edit.xml (stage 6). Here is
// only the composition of the screen; the parts live in features/editor:
//  - carousel/ — the cards (mobile), the stage with the rail (desktop), the
//    zoom. The img sits in normal flow (width:100%, height:auto) so its own
//    aspect ratio sets the card height (Android loadPreviewImage parity);
//  - timeline/ — waveform, play/stop, range handles, reset;
//  - BookScreenLayer — «Книга», «Герои», «Локации» over the whole editor, with
//    their own history entries (bookScreen.ts, §8);
//  - fields/ — the fields of every button. All of them, and
//    the hero card, edit ONE draft of the whole book (draftStore,
//    EDITOR_LAYOUT_V2.md §6): it survives units, places, routes and a reload;
//  - hooks/ — useEditorBook (reading and following the book), useTapeNavigation
//    (the position on the editor tape), useTimeline, useDraftSave (there is no
//    «Сохранить»: leaving a field, a unit or a place saves the draft, §6.5),
//    useEntityDialogs (add / delete), usePanels, useKeyboard, useImageZoom;
//  - EditorRail + frames.ts — the buttons: of the frame (a sheet on the phone,
//    the inspector on desktop; FramePanel) and of the book (full screens);
//  - quick/ — the fields at hand under the carousel, the same in both layouts.
// Position changes (Navigate/AI) reload the editor; unit navigation calls the
// player's seekToPosition like the Android carousel. This page is the only
// editor file that imports the Player package (player-contour.guard).

import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { seekToPosition, invalidateDeletedScene, invalidateDeletedChapter } from '@animastor/web-player';
import { PAGES_CHAPTER } from '../api/models';
import { useDesktopShell } from '../app/desktop';
import { t } from '../app/i18n';
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp } from '../app/icons';
import { followBook } from '../features/editor/bookEvents';
import { BookScreenLayer } from '../features/editor/BookScreenLayer';
import { bookScreen, closeBookScreens, openHero, openLocation, returnFocus, sheetOpen } from '../features/editor/bookScreen';
import { CardMenu } from '../features/editor/carousel/CardMenu';
import type { CardMenuItem } from '../features/editor/carousel/CardMenu';
import { CarouselCard } from '../features/editor/carousel/CarouselCard';
import { DesktopStage } from '../features/editor/carousel/DesktopStage';
import { ZoomDialog } from '../features/editor/carousel/ZoomDialog';
import { DraftStatus, SaveResult, hasSaveResult } from '../features/editor/DraftControls';
import { EditorDialogs } from '../features/editor/EditorDialogs';
import { findChapter, findScene } from '../features/editor/draftFields';
import { openFrame } from '../features/editor/editorPlace';
import { EditorRail, FRAME_LABELS, framesOf } from '../features/editor/EditorRail';
import type { FieldForm } from '../features/editor/fields/InputCard';
import { FramePanel } from '../features/editor/FramePanel';
import type { FrameId } from '../features/editor/frames';
import { useCarouselSwipe } from '../features/editor/hooks/useCarouselSwipe';
import { useDraftSave } from '../features/editor/hooks/useDraftSave';
import { useEditorBook } from '../features/editor/hooks/useEditorBook';
import { useEntityDialogs } from '../features/editor/hooks/useEntityDialogs';
import { useImageZoom } from '../features/editor/hooks/useImageZoom';
import { useKeyboardOpen } from '../features/editor/hooks/useKeyboard';
import { usePanels } from '../features/editor/hooks/usePanels';
import { useTapeNavigation } from '../features/editor/hooks/useTapeNavigation';
import { useTimeline } from '../features/editor/hooks/useTimeline';
import { FrameChips } from '../features/editor/quick/FrameChips';
import { PageMore, QuickBlock } from '../features/editor/quick/QuickBlock';
import { TimelineMissing, TimelinePanel } from '../features/editor/timeline/TimelinePanel';
import { BottomSheet } from '../features/editor/ui/BottomSheet';
import { CoverControls, RebuildTitleButton } from '../features/pages/PageCommands';
import { UnsupportedBook } from '../features/heroes/BookProblems';
import { bookId as bookIdSignal, buildId as buildIdSignal } from '../state/generateStore';
import { navigateTo } from '../state/positionStore';
import { bookResource, emitExternal } from '../state/resourceInvalidations';

export function EditPage(props: { path?: string }) {
  void props;
  // One breakpoint for the whole app (app/desktop.ts): the rail, the inspector and
  // the unfolded quick block — or the carousel, the sheet and the bottom rail.
  const isDesktop = useDesktopShell();
  // Closes the timeline of a closed book (set below, where the timeline is).
  const resetTimeline = useRef<() => void>(() => {});
  const {
    bookData, chapters, currentChIndex, currentScIndex,
    loading, errorText, setErrorText, updateNotice, unsupported,
    posLabel, unitCountText, hasUnits,
    timelineEpoch, pendingPlace,
    applyFreshBook, refreshBook, reloadAfterPageChange,
  } = useEditorBook(resetTimeline);
  // input or textarea, per opened field (InputCard).
  const areaFields = useRef(new Map<string, boolean>());

  const { carouselCollapsed, setCarouselCollapsed, timelineCollapsed, setTimelineCollapsed } = usePanels();

  const bid = bookIdSignal.value;
  const bld = buildIdSignal.value;

  // A full-screen view was closed → the focus goes back to the button it was
  // opened with, unless a jump to a draft field closed it. Stands BEFORE
  // useTapeNavigation: its effect puts the focus and clears pendingPlace.
  const screen = bookScreen.value;
  const wasScreen = useRef(false);
  useEffect(() => {
    if (wasScreen.current && !screen && !pendingPlace.current) returnFocus();
    wasScreen.current = screen !== null;
  }, [screen]);

  const {
    pageId, page, currentItem, carousel, railItems, navigateUnit, jumpToTapeItem, openPlace, goToScene,
  } = useTapeNavigation({ bookData, chapters, loading, isDesktop, pendingPlace, seekToPosition });
  const timeline = useTimeline({ bookData, chapters, currentChIndex, currentScIndex, pageId, page, timelineEpoch });
  resetTimeline.current = timeline.resetTimeline;
  useDraftSave(openPlace);
  // Edits made on another device: the book is re-read while the editor is open (§6.3).
  useEffect(() => (bid ? followBook(bid, () => emitExternal(bookResource(bid))) : undefined), [bid]);
  const swipe = useCarouselSwipe({ hasPrev: !!carousel.prev, hasNext: !!carousel.next, onStep: navigateUnit });
  // The current card's picture ratio: its wrapper (the «⋮» rides on it) is
  // capped to the picture's width at 40 % of the window height (П7).
  const [currentAspect, setCurrentAspect] = useState<{ key: string; ratio: number } | null>(null);
  const currentRatio = carousel.current && currentAspect?.key === carousel.current.key ? currentAspect.ratio : null;

  const dialogs = useEntityDialogs({
    bookData, chapters, refreshBook, applyFreshBook, setErrorText, invalidateDeletedScene, invalidateDeletedChapter,
  });

  const form: FieldForm = { isDesktop, areaFields: areaFields.current };

  // ── The current unit with its scene and chapter. From the tape, not from the
  //    indexes above: those follow the position only when the book is re-read.
  const unitItem = currentItem?.kind === 'unit' ? currentItem : null;
  const chapter = unitItem && findChapter(bookData, unitItem.chapterId);
  const scene = unitItem && findScene(bookData, unitItem.chapterId, unitItem.sceneId);
  const frames = framesOf(currentItem);
  // A chosen button the unit does not have (a scene without units) → the first one.
  const frameOf = (id: FrameId): FrameId => (frames.includes(id) ? id : frames[0] ?? id);
  const frame = openFrame.value && frameOf(openFrame.value);
  const inspected = frameOf(frame ?? 'unit');
  const inspectorTitle = t(unitItem ? FRAME_LABELS[inspected] : 'quick_more');
  const sheetWanted = !isDesktop && !screen && frame !== null && scene !== null;
  const sheet = sheetOpen.value;
  const keyboard = useKeyboardOpen(!isDesktop);
  const draftAt = unitItem && { chapterId: unitItem.chapterId, sceneId: unitItem.sceneId, unitId: unitItem.unit?.id ?? '' };

  const panel = (id: FrameId): JSX.Element => chapter && scene && unitItem ? (
    <FramePanel frame={id} form={form} bookId={bid} bookData={bookData} chapter={chapter} scene={scene}
      unitIndex={unitItem.unitIndex} timings={timeline.timings} dialogs={dialogs}
      onChanged={reloadAfterPageChange} onOpenScene={goToScene} />
  ) : <div class="edit-empty-inline" />;

  // ── «⋮» of the current card (§5) — a page has its commands under «Ещё» ──
  const menuItems = (item: NonNullable<typeof unitItem>): CardMenuItem[] => {
    const { chapterId, sceneId, unit } = item;
    const ask = (kind: 'scene' | 'unit', id: string) => () => dialogs.askDeleteStructure({ kind, chapterId, sceneId, id });
    return [
      { id: 'add-unit', label: t('structure_add_unit'), onSelect: () => dialogs.openStructureAdd('unit') },
      { id: 'delete-unit', label: t('structure_remove_unit'), danger: true, disabled: !unit?.id, onSelect: ask('unit', unit?.id ?? '') },
      { id: 'add-scene', label: t('structure_add_scene'), onSelect: () => dialogs.openStructureAdd('scene') },
      // The only scene of a chapter: the server answers 400.
      { id: 'delete-scene', label: t('structure_remove_scene'), danger: true, disabled: (chapter?.scenes ?? []).length < 2, onSelect: ask('scene', sceneId) },
    ];
  };
  const cardMenu = unitItem && scene && <CardMenu key={unitItem.key} items={menuItems(unitItem)} />;

  // ── The quick block (§4) ──
  const pageCommands = page?.kind === 'cover' ? (
    <CoverControls bookId={bid} cover={page} defaultTitle={bookData?.book?.title ?? ''} defaultAuthor={bookData?.book?.author ?? ''}
      onChanged={reloadAfterPageChange} />
  ) : page?.kind === 'chapter_title' && currentItem?.kind === 'page' && currentItem.ownerChapterId ? (
    <RebuildTitleButton key={currentItem.ownerChapterId} bookId={bid} chapterId={currentItem.ownerChapterId} onChanged={reloadAfterPageChange} />
  ) : null;
  const quick = (): JSX.Element | null => {
    if (!bookData) return loading ? <div class="progress"><div class="progress__bar" /></div> : null;
    if (page) return <QuickBlock form={form} target={{ kind: 'page', page }} more={pageCommands} expanded={isDesktop} />;
    if (unitItem?.unit && scene) return (
      <QuickBlock form={form} target={{ kind: 'unit', bookId: bid, chapterId: unitItem.chapterId, scene, unit: unitItem.unit }} expanded={isDesktop}
        onChanged={reloadAfterPageChange} />
    );
    if (unitItem && scene) return (
      <div class="quick-empty">
        <span>{t('quick_no_units')}</span>
        <button type="button" class="btn btn--outlined" onClick={() => dialogs.openStructureAdd('unit')}>{t('structure_add_unit')}</button>
      </div>
    );
    return currentItem || loading ? null : <div class="edit-empty-inline">{t('navigate_no_position')}</div>;
  };

  const { zoom, zoomFailed, openZoom, closeZoom, failZoom } = useImageZoom(bid, bld);

  // ── The full-screen views of the whole book ──
  const openCover = (id: string): void => {
    if (screen) closeBookScreens();
    navigateTo({ chapterId: PAGES_CHAPTER, sceneId: id, unitId: null, unitIndex: 0 });
  };

  // Shown once: in the open full-screen view, else under the editor.
  // Result of the last save: what was not saved and why, what became stale.
  // Made anew for each place: one element cannot be in two of them.
  const saveResult = (): JSX.Element => <SaveResult onOpen={openPlace} />;
  const draftStatus = (): JSX.Element => <DraftStatus onOpen={openPlace} />;
  // Update-retry notice (reload recovery layer): shown while a failed reload is
  // retrying with backoff — content on screen stays.
  const notices = (): JSX.Element => (<>
    {updateNotice && <div class="edit-update-notice">{t('edit_update_retrying')}</div>}
    {errorText && <div class="edit-error">{errorText}</div>}
  </>);

  return (
    <section class={'page edit-page' + (screen ? ' edit-page--covered' : '')}>
      {/* Desktop editor header (plan §5.1/§5.2) — breadcrumb, unit ordinal,
          previous/next and the save state; desktop-only. */}
      {isDesktop && (
        <div class="edit-header">
          <span class="edit-header__pos" title={posLabel}>{posLabel}</span>
          {hasUnits && <span class="edit-header__units">{unitCountText}</span>}
          <span class="edit-header__nav">
            <button
              type="button"
              class="edit-header__nav-btn"
              aria-label={t('edit_previous_unit')}
              disabled={!carousel.prev}
              onClick={() => navigateUnit(-1)}
            >
              <IconChevronLeft width={18} height={18} />
            </button>
            <button
              type="button"
              class="edit-header__nav-btn"
              aria-label={t('edit_next_unit')}
              disabled={!carousel.next}
              onClick={() => navigateUnit(1)}
            >
              <IconChevronRight width={18} height={18} />
            </button>
          </span>
          {draftStatus()}
        </div>
      )}

      {/* Where we are: a text, not a button (the desktop has it in the header),
          and the save state. Above the scrolled column, so it is always seen. */}
      {!isDesktop && bookData && (
        <div class="edit-place">
          <span class="edit-place__label" title={posLabel}>{posLabel}</span>
          {hasUnits && <span class="edit-place__units">{unitCountText}</span>}
          {draftStatus()}
        </div>
      )}

      {isDesktop && bookData && <EditorRail orientation="vertical" frames={frames} active={unitItem && inspected} at={draftAt} />}

      {/* Desktop editor columns: the preview column (stage, tracks, quick
          block) and the inspector each fill the workspace height
          on desktop (grid rows minmax(0,1fr)), so neither starves the other.
          On the phone .edit-preview is the one scrolled column between the place
          line and the rail (§2). */}
      <div class="edit-preview">

      {/* Unit carousel — collapsible panel (web deviation: frees vertical
          space for the editor). Expanded = original carousel + a small
          collapse chevron floating in its top-right corner (zero extra
          height). Collapsed = thin title strip that re-expands on tap.
          The carousel stays mounted (hidden via CSS) so image sizes restore
          exactly; current card opens the full-size image. */}
      <div class={'edit-panel edit-panel--carousel' + (carouselCollapsed ? ' edit-panel--collapsed' : '')}>
        <button class="edit-panel__strip" type="button" aria-expanded={!carouselCollapsed} onClick={() => setCarouselCollapsed(false)}>
          <span class="edit-panel__title">{t('edit_carousel_title')}</span>
          <span class="edit-panel__chev" aria-hidden="true"><IconChevronDown width={18} height={18} /></span>
        </button>
        <button class="edit-panel__collapse" type="button" aria-label={t('edit_collapse')} onClick={() => setCarouselCollapsed(true)}>
          <IconChevronUp width={16} height={16} />
        </button>
        {isDesktop ? (
          /* Desktop preview stage + unit rail (plan §5.3): a bounded canvas for
             the current element (click → full-size zoom) and a horizontally
             scrollable rail of its tape section (the scene's units and the
             pages right before them); selecting a rail thumb jumps through the
             shared position. */
          <>
          <DesktopStage
            bid={bid}
            bld={bld}
            items={railItems}
            current={currentItem}
            onZoom={() => openZoom(currentItem)}
            onJump={jumpToTapeItem}
          />
          {cardMenu}
          </>
        ) : (
          <div class="edit-carousel" {...swipe}>
            <CarouselCard kind="prev" bid={bid} bld={bld} item={carousel.prev} onClick={() => carousel.prev && navigateUnit(-1)} />
            <div
              class={'edit-carousel__current' + (currentRatio ? ' edit-carousel__current--aspect' : '')}
              style={currentRatio ? ({ '--card-ar': String(currentRatio) } as JSX.CSSProperties) : undefined}
            >
              <CarouselCard
                kind="current" bid={bid} bld={bld} item={carousel.current}
                onClick={() => openZoom(carousel.current)}
                onRatio={(ratio) => { if (carousel.current) setCurrentAspect({ key: carousel.current.key, ratio }); }}
              />
              {cardMenu}
            </div>
            <CarouselCard kind="next" bid={bid} bld={bld} item={carousel.next} onClick={() => carousel.next && navigateUnit(1)} />
          </div>
        )}
      </div>

      {bookData && unitItem && scene && (
        <FrameChips bookId={bid} book={bookData} scene={scene} unit={unitItem.unit}
          onOpenHero={openHero} onOpenLocation={openLocation} onOpenProblem={() => { openFrame.value = 'scene'; }} />
      )}

      {timeline.visible && (
        <TimelinePanel timeline={timeline} fixed={!!pageId} collapsed={timelineCollapsed} onCollapse={setTimelineCollapsed} />
      )}
      {!timeline.visible && timeline.missing && <TimelineMissing />}

      <div class="edit-quick">{quick()}</div>
      </div>

      {/* The inspector of the desktop: what the chosen button opens, «Модуль» by
          default; on a page — its «Ещё» (§7.2). */}
      {isDesktop && bookData && currentItem && (
        <section class="edit-inspector" aria-label={inspectorTitle}>
          <h2 class="edit-inspector__title">{inspectorTitle}</h2>
          <div class="edit-content">
            {unitItem ? panel(inspected) : page && <PageMore key={page.page_id} form={form} page={page} expanded>{pageCommands}</PageMore>}
          </div>
        </section>
      )}

      {!screen && !sheet && saveResult()}

      {!screen && !sheet && notices()}

      {!isDesktop && bookData && (
        <EditorRail orientation="horizontal" frames={frames} active={sheet ? frame : null} at={draftAt} hidden={keyboard && !sheet} />
      )}
      {!isDesktop && (
        <BottomSheet open={sheetWanted} title={t(FRAME_LABELS[frame ?? 'unit'])} onClose={() => { openFrame.value = null; }}
          status={draftStatus()}
          footer={hasSaveResult() || updateNotice || errorText ? <>{saveResult()}{notices()}</> : undefined}>
          {panel(frame ?? 'unit')}
        </BottomSheet>
      )}

      {/* Empty state */}
      {!bid && !loading && <div class="edit-empty">{t('no_book_loaded')}</div>}

      {/* Unsupported book format (VBook 3.1) — the editor has nothing to show */}
      {bid && !loading && unsupported && (
        <UnsupportedBook info={unsupported} bookId={bid} />
      )}

      {screen && (
        <BookScreenLayer screen={screen} form={form} bookId={bid} bookData={bookData} loading={loading}
          empty={unsupported ? <UnsupportedBook info={unsupported} bookId={bid} /> : !bid && <div class="edit-empty-inline">{t('no_book_loaded')}</div>}
          messages={<>{saveResult()}{notices()}</>}
          isPlacePending={() => pendingPlace.current !== null}
          onOpenPlace={openPlace}
          onBookChanged={refreshBook} onPagesChanged={reloadAfterPageChange}
          onOpenCover={openCover} onOpenScene={goToScene}
          onAddLocation={() => dialogs.askAddEntity('location')} onDeleteLocation={(id) => dialogs.askDeleteEntity('location', id)} />
      )}

      <ZoomDialog zoom={zoom} failed={zoomFailed} onClose={closeZoom} onFail={failZoom} />

      <EditorDialogs dialogs={dialogs} chapters={chapters} />
    </section>
  );
}
