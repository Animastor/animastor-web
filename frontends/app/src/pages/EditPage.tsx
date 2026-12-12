// EditPage — 1:1 with EditFragment.kt + fragment_edit.xml (stage 6). Here is
// only the composition of the screen; the parts live in features/editor:
//  - carousel/ — the cards (mobile), the stage with the rail (desktop), the
//    zoom. The img sits in normal flow (width:100%, height:auto) so its own
//    aspect ratio sets the card height (Android loadPreviewImage parity);
//  - timeline/ — waveform, play/stop, range handles, reset;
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
import { useRef } from 'preact/hooks';
import { seekToPosition, invalidateDeletedScene, invalidateDeletedChapter } from '@animastor/web-player';
import { EntityAddButton } from '@animastor/web-editor';
import { PAGES_CHAPTER } from '../api/models';
import { useDesktopShell } from '../app/desktop';
import { editorPorts } from '../app/editorAdapters';
import { t } from '../app/i18n';
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconSave } from '../app/icons';
import { navigate } from '../app/router';
import { CarouselCard } from '../features/editor/carousel/CarouselCard';
import { DesktopStage } from '../features/editor/carousel/DesktopStage';
import { ZoomDialog } from '../features/editor/carousel/ZoomDialog';
import { DraftStatus, SaveResult } from '../features/editor/DraftControls';
import { saving } from '../features/editor/draftSave';
import { draftCount } from '../features/editor/draftStore';
import { EditorDialogs } from '../features/editor/EditorDialogs';
import { editorTab } from '../features/editor/editorPlace';
import { AUDIO_TAB, CHAPTER_TAB, GLOBAL_TAB, HEROES_TAB, LOCATIONS_TAB, SCENE_TAB, TABS, UNITS_TAB } from '../features/editor/editorTabs';
import { AudioFields } from '../features/editor/fields/AudioFields';
import { ChapterFields } from '../features/editor/fields/ChapterFields';
import { GlobalFields } from '../features/editor/fields/GlobalFields';
import type { FieldForm } from '../features/editor/fields/InputCard';
import { LocationsFields } from '../features/editor/fields/LocationsFields';
import { PagePanel } from '../features/editor/fields/PagePanel';
import { SceneFields } from '../features/editor/fields/SceneFields';
import { UnitFields } from '../features/editor/fields/UnitFields';
import { useDraftSave } from '../features/editor/hooks/useDraftSave';
import { useEditorBook } from '../features/editor/hooks/useEditorBook';
import { useEntityDialogs } from '../features/editor/hooks/useEntityDialogs';
import { useImageZoom } from '../features/editor/hooks/useImageZoom';
import { usePanels } from '../features/editor/hooks/usePanels';
import { useTabStrip } from '../features/editor/hooks/useTabStrip';
import { useTapeNavigation } from '../features/editor/hooks/useTapeNavigation';
import { useTimeline } from '../features/editor/hooks/useTimeline';
import { TimelinePanel } from '../features/editor/timeline/TimelinePanel';
import { UnsupportedBook } from '../features/heroes/BookProblems';
import { HeroesPanel } from '../features/heroes/HeroesPanel';
import { bookId as bookIdSignal, buildId as buildIdSignal } from '../state/generateStore';
import { navigateTo, position as positionSignal } from '../state/positionStore';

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
  const tab = editorTab.value;
  const setTab = (i: number): void => { editorTab.value = i; };
  const saveBusy = saving.value;

  const { carouselCollapsed, setCarouselCollapsed, timelineCollapsed, setTimelineCollapsed } = usePanels();

  const bid = bookIdSignal.value;
  const bld = buildIdSignal.value;
  const chapter = chapters[currentChIndex];
  const scene = chapter?.scenes?.[currentScIndex] ?? null;

  const {
    pageId, page, currentItem, carousel, railItems, navigateUnit, jumpToTapeItem, openPlace, goToScene,
  } = useTapeNavigation({ bookData, chapters, loading, isDesktop, pendingPlace, seekToPosition });
  const timeline = useTimeline({ bookData, chapters, currentChIndex, currentScIndex, pageId, page, timelineEpoch });
  resetTimeline.current = timeline.resetTimeline;
  const save = useDraftSave(openPlace);
  const { tabsScrollRef, canScrollLeft, canScrollRight, scrollTabs, updateTabScrollIndicators } = useTabStrip(tab);

  const dialogs = useEntityDialogs({
    bookData, chapters, refreshBook, applyFreshBook, setErrorText, invalidateDeletedScene, invalidateDeletedChapter,
  });

  const isEntityTab = tab === LOCATIONS_TAB;
  const isStructureTab = tab === CHAPTER_TAB || tab === SCENE_TAB || tab === UNITS_TAB;

  const form: FieldForm = { isDesktop, areaFields: areaFields.current };

  // Heroes tab — grid of hero cards + the hero sheet (features/heroes). It
  // replaces the Characters / Voices / Behavior tabs: one hero = one card.
  const buildHeroesPanel = (): JSX.Element => (
    <HeroesPanel
      bookId={bid}
      heroes={bookData?.heroes}
      globals={bookData?.behaviour ?? null}
      issues={bookData?.hero_issues}
      chapters={bookData?.chapters}
      onNavigate={goToScene}
      onChanged={refreshBook}
    />
  );

  // ── Tab content (rebuildContent) ──
  const renderContent = (): JSX.Element => {
    if (tab === CHAPTER_TAB) return (
      <ChapterFields form={form} bookId={bid} chapter={chapter} onDelete={dialogs.askDeleteStructure} onChanged={reloadAfterPageChange} />
    );
    if (tab === HEROES_TAB) return buildHeroesPanel();
    if (tab === LOCATIONS_TAB) return (
      <LocationsFields form={form} bookData={bookData} onDelete={(id) => dialogs.askDeleteEntity('location', id)} />
    );
    if (tab === GLOBAL_TAB) return (
      <GlobalFields form={form} bookId={bid} bookData={bookData} onChanged={reloadAfterPageChange}
        onOpenCover={(id) => navigateTo({ chapterId: PAGES_CHAPTER, sceneId: id, unitId: null, unitIndex: 0 })} />
    );
    if (!scene) return <div class="edit-empty-inline" />;
    if (tab === SCENE_TAB) return (
      <SceneFields form={form} bookData={bookData} chapter={chapter} scene={scene} looksBusy={dialogs.entityBusy}
        onAssignLook={dialogs.assignSceneLook} onDelete={dialogs.askDeleteStructure} onOpenScene={goToScene} />
    );
    if (tab === AUDIO_TAB) return (
      <AudioFields form={form} bookId={bid} chapterId={chapter?.chapter_id} scene={scene} onChanged={reloadAfterPageChange} />
    );
    return (
      <UnitFields form={form} bookId={bid} chapterId={chapter?.chapter_id} scene={scene}
        unitIndex={positionSignal.value.unitIndex} timings={timeline.timings} onDelete={dialogs.askDeleteStructure} onChanged={reloadAfterPageChange} />
    );
  };

  const { zoom, zoomFailed, openZoom, closeZoom, failZoom } = useImageZoom(bid, bld);

  return (
    <section class="page edit-page">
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
          <button type="button" class="edit-header__save" disabled={saveBusy || draftCount.value === 0} onClick={() => void save()}>
            <IconSave width={16} height={16} />
            {t('edit_save')}
          </button>
        </div>
      )}

      {/* Position bar — tappable → Navigate (mobile). On desktop the Navigator
          is already a persistent right panel, so the bar is an informational
          breadcrumb and must not route away and empty the workspace. */}
      <button class="gen-posbar edit-posbar" type="button" onClick={() => { if (!isDesktop) navigate('/navigate'); }}>
        <span class="gen-posbar__label">{posLabel}</span>
        {hasUnits && <span class="gen-posbar__units">{unitCountText}</span>}
      </button>

      {/* Desktop editor columns: the preview column (carousel + timeline) and
          the inspector column (tabs + fields) each fill the workspace height
          on desktop (grid rows minmax(0,1fr)), so neither starves the other.
          On mobile the wrappers are display:contents, keeping the flat 1:1
          Android composition (the children stay direct flex children of
          .edit-page). */}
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
      </div>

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
              onClick={() => setTab(i)}
            >
              {t(key)}
            </button>
          ))}
        </div>
        <button class="edit-tabs__scroll" type="button" aria-label={t('edit_tabs_scroll_right')} disabled={!canScrollRight} style={{ opacity: canScrollRight ? 1 : 0.3 }} onClick={() => scrollTabs(1)}>
          <IconChevronRight width={20} height={20} />
        </button>
      </div>

      {/* Content area — entity tables (characters/voices/locations) AND the
          structure tabs (chapter/scene/unit) get the floating "+" overlay in the
          top-right corner (zero layout space). */}
      <div class="edit-content">
        {loading ? <div class="progress"><div class="progress__bar" /></div> : (
          isEntityTab || isStructureTab ? (
            <div class="edit-entity-table">
              <EntityAddButton ports={editorPorts} onClick={() => {
                if (isStructureTab) dialogs.openStructureAdd(tab === CHAPTER_TAB ? 'chapter' : tab === SCENE_TAB ? 'scene' : 'unit');
                else dialogs.askAddEntity('location');
              }} />
              {renderContent()}
            </div>
          ) : renderContent()
        )}
      </div>
      </>)}
      </div>

      {/* Result of the last Save: what was not saved and why, what became stale */}
      <SaveResult onOpen={openPlace} />

      {/* Bottom save row (mobile) — the one Save of the editor, on every tab,
          the page panel and the hero card (решение П3) */}
      {!isDesktop && (
        <div class="edit-bottom">
          <DraftStatus onOpen={openPlace} />
          <button class="edit-save" type="button" disabled={saveBusy || draftCount.value === 0} onClick={() => void save()}>
            <IconSave width={20} height={20} />
            {t('edit_save')}
          </button>
        </div>
      )}

      {/* Update-retry notice (reload recovery layer): shown while a failed
          reload is retrying with backoff — content on screen stays. */}
      {updateNotice && <div class="edit-update-notice">{t('edit_update_retrying')}</div>}

      {/* Error */}
      {errorText && <div class="edit-error">{errorText}</div>}

      {/* Empty state */}
      {!bid && !loading && <div class="edit-empty">{t('no_book_loaded')}</div>}

      {/* Unsupported book format (VBook 3.1) — the editor has nothing to show */}
      {bid && !loading && unsupported && (
        <UnsupportedBook info={unsupported} bookId={bid} />
      )}

      <ZoomDialog zoom={zoom} failed={zoomFailed} onClose={closeZoom} onFail={failZoom} />

      <EditorDialogs dialogs={dialogs} chapters={chapters} />
    </section>
  );
}
