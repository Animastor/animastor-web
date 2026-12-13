// EditPage — 1:1 with EditFragment.kt + fragment_edit.xml (stage 6). Here is
// only the composition of the screen; the parts live in features/editor:
//  - carousel/ — the cards (mobile), the stage with the rail (desktop), the
//    zoom. The img sits in normal flow (width:100%, height:auto) so its own
//    aspect ratio sets the card height (Android loadPreviewImage parity);
//  - timeline/ — waveform, play/stop, range handles, reset;
//  - BookScreenLayer — «Книга», «Герои», «Локации» over the whole editor, with
//    their own history entries (bookScreen.ts, §8);
//  - fields/ — the fields of every property tab and of a page. All of them, and
//    the hero card, edit ONE draft of the whole book (draftStore,
//    EDITOR_LAYOUT_V2.md §6): it survives units, tabs, routes and a reload;
//  - hooks/ — useEditorBook (reading and following the book), useTapeNavigation
//    (the position on the editor tape), useTimeline, useDraftSave (ONE
//    «Сохранить»: a request per target, changed fields only, one GET /book),
//    useEntityDialogs (add / delete), usePanels, useTabStrip, useImageZoom;
//  - editorTabs.ts — the 7 property tabs; the default is the unit.
// Position changes (Navigate/AI) reload the editor; unit navigation calls the
// player's seekToPosition like the Android carousel. This page is the only
// editor file that imports the Player package (player-contour.guard).

import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { seekToPosition, invalidateDeletedScene, invalidateDeletedChapter } from '@animastor/web-player';
import { EntityAddButton } from '@animastor/web-editor';
import { PAGES_CHAPTER } from '../api/models';
import { useDesktopShell } from '../app/desktop';
import { editorPorts } from '../app/editorAdapters';
import { t } from '../app/i18n';
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconSave } from '../app/icons';
import { BookScreenLayer } from '../features/editor/BookScreenLayer';
import { bookScreen, closeBookScreens, openBookScreen, openHero, openLocation, returnFocus, sheetOpen } from '../features/editor/bookScreen';
import { CarouselCard } from '../features/editor/carousel/CarouselCard';
import { DesktopStage } from '../features/editor/carousel/DesktopStage';
import { ZoomDialog } from '../features/editor/carousel/ZoomDialog';
import { DraftStatus, SaveResult } from '../features/editor/DraftControls';
import { saving } from '../features/editor/draftSave';
import { draftCount } from '../features/editor/draftStore';
import { EditorDialogs } from '../features/editor/EditorDialogs';
import { findChapter, findScene } from '../features/editor/draftFields';
import { openFrame } from '../features/editor/editorPlace';
import { EditorRail, FRAME_LABELS, framesOf } from '../features/editor/EditorRail';
import { FRAME_OF_TAB, SCREEN_OF_TAB, TABS } from '../features/editor/editorTabs';
import type { FieldForm } from '../features/editor/fields/InputCard';
import { PagePanel } from '../features/editor/fields/PagePanel';
import { FramePanel } from '../features/editor/FramePanel';
import type { FrameId } from '../features/editor/frames';
import { useDraftSave } from '../features/editor/hooks/useDraftSave';
import { useEditorBook } from '../features/editor/hooks/useEditorBook';
import { useEntityDialogs } from '../features/editor/hooks/useEntityDialogs';
import { useImageZoom } from '../features/editor/hooks/useImageZoom';
import { useKeyboardOpen } from '../features/editor/hooks/useKeyboard';
import { usePanels } from '../features/editor/hooks/usePanels';
import { useTabStrip } from '../features/editor/hooks/useTabStrip';
import { useTapeNavigation } from '../features/editor/hooks/useTapeNavigation';
import { useTimeline } from '../features/editor/hooks/useTimeline';
import { QuickBlock } from '../features/editor/quick/QuickBlock';
import { TimelinePanel } from '../features/editor/timeline/TimelinePanel';
import { BottomSheet } from '../features/editor/ui/BottomSheet';
import { CoverControls, RebuildTitleButton } from '../features/pages/PageEditor';
import { UnsupportedBook } from '../features/heroes/BookProblems';
import { bookId as bookIdSignal, buildId as buildIdSignal } from '../state/generateStore';
import { navigateTo } from '../state/positionStore';

export function EditPage(props: { path?: string }) {
  void props;
  // Desktop prompt editors (image.prompt / video.action) render as dedicated
  // tall textareas ONLY in the desktop shell — mobile keeps the 1:1 Android
  // field rendering (plan §5.4, §10: desktop gated by the shared breakpoint).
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
  const saveBusy = saving.value;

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
  const save = useDraftSave(openPlace);
  const tab = FRAME_OF_TAB.indexOf(openFrame.value ?? 'unit');
  const { tabsScrollRef, canScrollLeft, canScrollRight, scrollTabs, updateTabScrollIndicators } = useTabStrip(tab);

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
  const sheetWanted = !isDesktop && !screen && frame !== null && scene !== null;
  const sheet = sheetOpen.value;
  const keyboard = useKeyboardOpen(!isDesktop);
  const draftAt = unitItem && { chapterId: unitItem.chapterId, sceneId: unitItem.sceneId, unitId: unitItem.unit?.id ?? '' };

  const panel = (id: FrameId): JSX.Element => chapter && scene && unitItem ? (
    <FramePanel frame={id} form={form} bookId={bid} bookData={bookData} chapter={chapter} scene={scene}
      unitIndex={unitItem.unitIndex} timings={timeline.timings} dialogs={dialogs}
      onChanged={reloadAfterPageChange} onOpenScene={goToScene} />
  ) : <div class="edit-empty-inline" />;

  // ── The quick block (§4) ──
  const pageCommands = page?.kind === 'cover' ? (
    <CoverControls bookId={bid} cover={page} defaultTitle={bookData?.book?.title ?? ''} defaultAuthor={bookData?.book?.author ?? ''}
      onChanged={reloadAfterPageChange} />
  ) : page?.kind === 'chapter_title' && currentItem?.kind === 'page' && currentItem.ownerChapterId ? (
    <RebuildTitleButton key={currentItem.ownerChapterId} bookId={bid} chapterId={currentItem.ownerChapterId} onChanged={reloadAfterPageChange} />
  ) : null;
  const quick = (): JSX.Element | null => {
    if (!bookData) return loading ? <div class="progress"><div class="progress__bar" /></div> : null;
    if (page) return <QuickBlock form={form} target={{ kind: 'page', page }} more={pageCommands} />;
    if (unitItem?.unit && scene) return (
      <QuickBlock form={form} target={{ kind: 'unit', bookId: bid, chapterId: unitItem.chapterId, scene, unit: unitItem.unit }}
        chips={{ book: bookData, onOpenHero: openHero, onOpenLocation: openLocation, onOpenProblem: () => { openFrame.value = 'scene'; } }} />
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
  // Result of the last Save: what was not saved and why, what became stale.
  const saveResult = <SaveResult onOpen={openPlace} />;
  const saveButton = (cls: string, size: number): JSX.Element => (
    <button type="button" class={cls} disabled={saveBusy || draftCount.value === 0} onClick={() => void save()}>
      <IconSave width={size} height={size} />
      {t('edit_save')}
    </button>
  );
  // Update-retry notice (reload recovery layer): shown while a failed reload is
  // retrying with backoff — content on screen stays.
  const notices = (<>
    {updateNotice && <div class="edit-update-notice">{t('edit_update_retrying')}</div>}
    {errorText && <div class="edit-error">{errorText}</div>}
  </>);

  return (
    <section class={'page edit-page' + (screen ? ' edit-page--covered' : '')}>
      {/* Desktop editor header (plan §5.1/§5.2) — breadcrumb, unit ordinal,
          previous/next, save state and a persistent Save action. Mobile keeps
          the Android position bar; the header is desktop-only. */}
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
          <DraftStatus onOpen={openPlace} />
          {saveButton('edit-header__save', 16)}
        </div>
      )}

      {/* Desktop editor columns: the preview column (carousel + timeline) and
          the inspector column (tabs + fields) each fill the workspace height
          on desktop (grid rows minmax(0,1fr)), so neither starves the other.
          On the phone .edit-preview is the one scrolled column between the app
          bar and «Сохранить» (§2). */}
      <div class="edit-preview">

      {/* Where we are: a text, not a button (the desktop has it in the header). */}
      {!isDesktop && bookData && (
        <div class="edit-place">
          <span class="edit-place__label">{posLabel}</span>
          {hasUnits && <span class="edit-place__units">{unitCountText}</span>}
        </div>
      )}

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
          <DesktopStage
            bid={bid}
            bld={bld}
            items={railItems}
            current={currentItem}
            onZoom={() => openZoom(currentItem)}
            onJump={jumpToTapeItem}
          />
        ) : (
          <div class="edit-carousel">
            <CarouselCard kind="prev" bid={bid} bld={bld} item={carousel.prev} onClick={() => carousel.prev && navigateUnit(-1)} />
            <CarouselCard kind="current" bid={bid} bld={bld} item={carousel.current} onClick={() => openZoom(carousel.current)} />
            <CarouselCard kind="next" bid={bid} bld={bld} item={carousel.next} onClick={() => carousel.next && navigateUnit(1)} />
          </div>
        )}
      </div>

      {timeline.visible && (
        <TimelinePanel timeline={timeline} fixed={!!pageId} collapsed={timelineCollapsed} onCollapse={setTimelineCollapsed} />
      )}

      {!isDesktop && <div class="edit-quick">{quick()}</div>}
      </div>

      {isDesktop && (
      <div class="edit-inspector">
      {pageId ? (
        <div class="edit-content">
          <PagePanel bookId={bid} bookData={bookData} page={page} loading={loading}
            ownerChapterId={currentItem?.kind === 'page' ? currentItem.ownerChapterId : null} onChanged={reloadAfterPageChange} />
        </div>
      ) : (<>
      {/* Property tabs with scroll indicators */}
      <div class="edit-tabs">
        <button class="edit-tabs__scroll" type="button" aria-label={t('edit_tabs_scroll_left')} disabled={!canScrollLeft} style={{ opacity: canScrollLeft ? 1 : 0.3 }} onClick={() => scrollTabs(-1)}>
          <IconChevronLeft width={20} height={20} />
        </button>
        <div class="edit-tabs__scroll-x" ref={tabsScrollRef} onScroll={updateTabScrollIndicators}>
          {TABS.map((key, i) => (
            <button
              key={key}
              type="button"
              class={'edit-tabs__item' + (i === tab ? ' edit-tabs__item--active' : '')}
              onClick={(e) => {
                const kind = SCREEN_OF_TAB[i];
                if (kind) openBookScreen({ kind }, e.currentTarget);
                else openFrame.value = FRAME_OF_TAB[i]!;
              }}
            >
              {t(key)}
            </button>
          ))}
        </div>
        <button class="edit-tabs__scroll" type="button" aria-label={t('edit_tabs_scroll_right')} disabled={!canScrollRight} style={{ opacity: canScrollRight ? 1 : 0.3 }} onClick={() => scrollTabs(1)}>
          <IconChevronRight width={20} height={20} />
        </button>
      </div>

      {/* Content area — the structure tabs (chapter/scene/unit) get the floating "+" overlay in the
          top-right corner (zero layout space). */}
      <div class="edit-content">
        {loading ? <div class="progress"><div class="progress__bar" /></div> : (
          ['chapter', 'scene', 'unit'].includes(frame ?? 'unit') ? (
            <div class="edit-entity-table">
              <EntityAddButton ports={editorPorts} onClick={() => dialogs.openStructureAdd((frame ?? 'unit') as 'chapter' | 'scene' | 'unit')} />
              {panel(frame ?? 'unit')}
            </div>
          ) : panel(frame ?? 'unit')
        )}
      </div>
      </>)}
      </div>
      )}

      {!screen && !sheet && saveResult}

      {!screen && !sheet && notices}

      {/* The phone: the one Save of the editor, always at hand, and the rail */}
      {!isDesktop && (
        <div class="edit-bottom">
          <DraftStatus onOpen={openPlace} />
          {saveButton('edit-save', 20)}
        </div>
      )}
      {!isDesktop && bookData && (
        <EditorRail orientation="horizontal" frames={frames} active={sheet ? frame : null} at={draftAt} hidden={keyboard && !sheet} />
      )}
      {!isDesktop && (
        <BottomSheet open={sheetWanted} title={t(FRAME_LABELS[frame ?? 'unit'])} onClose={() => { openFrame.value = null; }}
          footer={<>
            {saveResult}
            {notices}
            <div class="edit-bottom">
              <DraftStatus onOpen={openPlace} />
              {saveButton('edit-save', 20)}
            </div>
          </>}>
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
          messages={<>{saveResult}{notices}</>}
          isPlacePending={() => pendingPlace.current !== null}
          onSave={() => void save()} onOpenPlace={openPlace}
          onBookChanged={refreshBook} onPagesChanged={reloadAfterPageChange}
          onOpenCover={openCover} onOpenScene={goToScene}
          onAddLocation={() => dialogs.askAddEntity('location')} onDeleteLocation={(id) => dialogs.askDeleteEntity('location', id)} />
      )}

      <ZoomDialog zoom={zoom} failed={zoomFailed} onClose={closeZoom} onFail={failZoom} />

      <EditorDialogs dialogs={dialogs} chapters={chapters} />
    </section>
  );
}
