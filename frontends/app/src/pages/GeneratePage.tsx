import type { JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getJson, POLL_REQUEST_TIMEOUT_MS } from '../api/client';
import { onPanelRefreshRequested, requestPanelRefresh, waitForNextPoll } from '../state/panelRefresh';
import { notePollFailure, pollsNeedLogin, waitForPollResume } from '../state/pollLoginPause';
import type { BookData, BookChapter, BookScene, LayerConfigResponse, WorkerCounts } from '../api/models';
import { assetsSummary } from '../features/generation/assetsSummary';
import { formatPositionLabel, positionLabels } from '../api/models';
import { t, tf } from '../app/i18n';
import { navigate } from '../app/router';
import { useDesktopShell } from '../app/desktop';
import { workerType } from '../app/routeState';
import {
  bookId, phase, vbookProgress, isRegenerating,
  audioEnabled, imageEnabled, videoEnabled, vbookEnabled, layerConfigSaving, layerConfigSaveError, assetsState,
  setAudioEnabled, setImageEnabled, setVideoEnabled, setVBookEnabled,
  startGeneration, startVBookGeneration, cancelGeneration, cancelTask, retryStoppedTask, dismissStoppedTask, dismissedTaskIds,
  dismissVBookFailure,
  fetchGenProgressPanel,
  checkAndRestoreGenerationState, checkVBookAgentStatus, computeProgressRows,
  resetGenerationStatus, onPlaybackPrepared,
  liveElapsedSeconds, formatTimerText,
  failedSceneCaption, failureText, formatFailureText, retryLine, userAction,
} from '../state/generateStore';
import type { FailedSceneRef, TaskLabels, TaskRow } from '../state/generateStore';
import { position as positionSignal } from '../state/positionStore';
import { bookResource, onResourceInvalidated } from '../state/resourceInvalidations';
import { resilientReload, sharedRecovery } from '../state/resilientReloader';
import { toast } from '../lib/ui';
import { IconPlay, IconStop, IconSettings, IconLibrary, IconVolumeUp, IconVolumeOff, IconImage, IconImageOff, IconVideocam, IconVideocamOff } from '../app/icons';
import { AnalysisProgressPanel } from './AnalysisProgressPanel';
import { imageRefsPreparingNames, imageRefsTextLine, imageRefSkippedCount, regenerateNeedsConfirm, voicesPreparingNames, voiceSkippedCount } from '../features/generation/generateApi';
import { imagePathOf, imagePathText } from '../features/imageProfile/imageProfileApi';
import type { ImagePath } from '../features/imageProfile/imageProfileApi';
import { genProgress } from '../state/generateStore';
import type { GenerateMode } from '../features/generation/generateApi';
import { ReasoningBudgetNotice, isReasoningBudgetError, reasoningBudgetProvider } from '../features/ai/reasoning';

// GeneratePage — 1:1 with GenerateFragment + fragment_generate.xml (stage 4).
//  - Position bar (include_position_bar) → tap navigates to /navigate.
//  - Global section: Generate All + Stop All.
//  - 4 worker sections (VBook/Audio/Image/Video): header row (accent bar, icon,
//    label "Audio Workers: N", settings gear, toggle chip On/Off), progress rows
//    (item_worker_progress), action buttons (Generate/Stop).
//  - Worker counts polled every ~5s inside the progress poll loop, no-store,
//    forced on mount / tab visible (updateSectionHeader icon states).
//  - Progress panel polled every 1.5s (computeProgressRows), timer 500ms.
//  - checkAndRestoreGenerationState 2.5s after mount.
//  - Scope dialog before Audio/Image/Video generation (DialogGenerateScopeBinding).

const POLL_COUNTS_MS = 5_000;
const POLL_PANEL_MS = 1_500;
const TIMER_TICK_MS = 500;
const RESTORE_DELAY_MS = 2_500;

// mode = "full" — GenUiState.mode default; isNeeded per layer mirrors Android.
type WorkerType = 'vbook' | 'audio' | 'image' | 'video';

export function GeneratePage(props: { path?: string }) {
  void props;
  // Desktop control room (plan §6): a header row (position, active-jobs
  // summary, global actions) plus a responsive grid of worker cards. Mobile
  // keeps the Android 1:1 composition below the shared breakpoint.
  const isDesktop = useDesktopShell();
  const [counts, setCounts] = useState<WorkerCounts | null>(null);
  const [panel, setPanel] = useState<ReturnType<typeof computeProgressRows>>({ kind: 'hidden' });
  const [bookData, setBookData] = useState<BookData | null>(null);
  const [, setTimerTick] = useState(0);
  const [scopeFor, setScopeFor] = useState<WorkerType | 'all' | null>(null);
  const [popupRow, setPopupRow] = useState<TaskRow | null>(null);
  const [imagePath, setImagePath] = useState<ImagePath | null>(null);

  // GPU retry policy — caption of the scene a command failed on (§ТЗ фронтам п.4):
  // resolved from the ALREADY LOADED book, same lookup as the backend scene_label.
  const sceneCaption = useCallback((fs: FailedSceneRef | null): string | null =>
    failedSceneCaption(bookData?.playback_order ?? null, fs), [bookData]);

  const bid = bookId.value;
  const currentPhase = phase.value;

  // ── Position bar (observePosition + updatePositionBar) ──
  const pos = positionSignal.value;
  const [posLabel, setPosLabel] = useState(t('navigate_no_position'));
  const [posUnitCount, setPosUnitCount] = useState<string | null>(null);

  // ── Load book data (loadBook) + reload on playbackPrepared ──
  const loadBook = useCallback(async () => {
    const bId = bookId.value;
    if (!bId) { setBookData(null); return; }
    const result = await resilientReload({
      recovery: sharedRecovery(),
      attempt: () => getJson<BookData>(`/book/${encodeURIComponent(bId)}`),
    });
    if (result.kind === 'success') setBookData(result.value);
  }, []);

  // ── Book image path (IMAGE_REFERENCES.md §2, §8.1): GET /layer-config answers the
  // actual path and its reason (image_path_reason), GET /book carries only the stored config.
  const loadImagePath = useCallback(async () => {
    const bId = bookId.value;
    if (!bId) { setImagePath(null); return; }
    try {
      setImagePath(imagePathOf(await getJson<LayerConfigResponse>(`/book/${encodeURIComponent(bId)}/layer-config`, { cache: 'no-store' })));
    } catch (e) { notePollFailure(e); /* 401 → «sign in»; an old server or offline: no line */ }
  }, []);

  useEffect(() => {
    void loadBook();
    void loadImagePath();
    return onPlaybackPrepared(() => { void loadBook(); void loadImagePath(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid]);

  // ── Invalidation pipeline (view layer — GenerateFragment parity): the book
  // JSON changed outside this screen (AI Assistant patch) — refresh the cached
  // book snapshot so the position bar reflects the new titles.
  useEffect(() => {
    return onResourceInvalidated((e) => {
      const currentBook = bookId.value;
      if (e.kind !== 'EXTERNAL') return;
      if (!currentBook || e.resource !== bookResource(currentBook)) return;
      void loadBook();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid, loadBook]);

  // ── Position bar label (updatePositionBar equivalent) ──
  useEffect(() => {
    const p = positionSignal.value;
    if (!p.chapterId || !bookData) { setPosLabel(t('navigate_no_position')); setPosUnitCount(null); return; }
    // VBook 5: labels from the server; the position may be a page (_pages / page_id)
    const labels = positionLabels(bookData, p.chapterId, p.sceneId);
    if (!labels) { setPosLabel(t('navigate_no_position')); setPosUnitCount(null); return; }
    const ch: BookChapter | undefined = labels.isPage ? undefined : bookData.chapters?.find((c) => c.chapter_id === p.chapterId);
    const sc: BookScene | undefined = ch?.scenes?.find((s) => s.scene_id === p.sceneId);
    const allUnits = sc?.units ?? [];
    const uIdx = allUnits.length ? Math.min(Math.max(p.unitIndex, 0), allUnits.length - 1) : 0;
    const full = formatPositionLabel(labels, allUnits.length ? `${t('navigate_unit')} ${uIdx + 1}` : null);
    setPosLabel(full || t('navigate_no_position'));
    setPosUnitCount(allUnits.length ? tf('navigate_units_count', allUnits.length) : null);
  }, [positionSignal.value, bookData]);

  // ── Auto-detect active generation from previous sessions (2.5s delay) ──
  useEffect(() => {
    const t0 = setTimeout(() => { void checkAndRestoreGenerationState(); }, RESTORE_DELAY_MS);
    return () => clearTimeout(t0);
  }, []);

  // ── Reset nav status when opening Generate tab with no active work
  //    (MainActivity bottom-nav onItemSelected logic) ──
  useEffect(() => {
    const hasActiveWork = isRegenerating.value ||
      (vbookProgress.value.stage !== 'IDLE' && vbookProgress.value.stage !== 'COMPLETED');
    if (!hasActiveWork) resetGenerationStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Polls: progress panel (1.5s) + worker counts (5s) — one loop ──
  // refreshProgressUi + updateSectionHeader. The counts share the panel's
  // timer and `alive` flag, so they cannot stop while the panel keeps polling
  // (reports/2026-11-05/release-J.md §6.6: the chip froze for 30 min while
  // the progress poll kept going). Both GETs are `no-store` (api/client.ts
  // isNoStorePath). О1 (reports/2026-11-07/orch-v2-image-scene-run.md):
  //  - every request of the loop has its own 10 s timeout, so one hung fetch
  //    cannot stop the panel (it froze on 0/1 after a finished command);
  //  - the sleep between polls is interruptible: tab visible again, bfcache
  //    restore (`pageshow`) and SSE `generation_complete` / v2 `progress`
  //    re-poll the panel at once (state/panelRefresh.ts);
  //  - a refresh requested while a poll is in flight is not lost (`again`).
  useEffect(() => {
    let alive = true;
    let countsInFlight = false;
    let countsAgain = false;
    let panelAgain = false;
    let lastCountsAt = Number.NEGATIVE_INFINITY;
    const stop = new AbortController();
    const refreshCounts = () => {
      if (!alive) return;
      if (countsInFlight) { countsAgain = true; return; }
      countsInFlight = true;
      countsAgain = false;
      lastCountsAt = Date.now();
      getJson<WorkerCounts>('/worker/counts', { timeoutMs: POLL_REQUEST_TIMEOUT_MS, signal: stop.signal })
        .then((c) => { if (alive) setCounts(c); })
        .catch(() => { /* connection error / timeout — leave chips as-is */ })
        .finally(() => {
          countsInFlight = false;
          if (countsAgain) refreshCounts();
        });
    };
    const unsubscribe = onPanelRefreshRequested(() => { panelAgain = true; });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshCounts();
        requestPanelRefresh('visible');
      }
    };
    const onPageShow = () => {
      refreshCounts();
      requestPanelRefresh('pageshow');
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    const loop = async () => {
      while (alive) {
        panelAgain = false;
        if (Date.now() - lastCountsAt >= POLL_COUNTS_MS) refreshCounts();
        const labels = buildLabels();
        const bId = bookId.value;
        // 401 is not a network blip: no request until the user changes (pollLoginPause.ts).
        if (bId && pollsNeedLogin.value) {
          await waitForPollResume(stop.signal);
          continue;
        }
        if (bId) {
          try {
            // generate API v2: GET /generate/progress (ADR §9 aggregate) → panel rows
            const panelRes = await fetchGenProgressPanel(bId, { timeoutMs: POLL_REQUEST_TIMEOUT_MS, signal: stop.signal });
            const vbookProg = vbookProgress.value;
            const hasVBook = vbookProg != null && vbookProg.stage !== 'IDLE';
            let vbookToShow = vbookProg;
            if (hasVBook) {
              const updated = await checkVBookAgentStatus();
              if (updated.stage !== 'IDLE') vbookToShow = updated;
            }
            const state = computeProgressRows(panelRes, vbookToShow, labels);
            if (alive) setPanel(state);
          } catch (e) { notePollFailure(e); /* 401 → pause; timeout / connection error — next cycle */ }
        }
        if (!alive) break;
        if (!panelAgain) await waitForNextPoll(POLL_PANEL_MS, stop.signal);
      }
    };
    void loop();
    return () => {
      alive = false;
      stop.abort();
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  // ── Timer display refresh (500ms) ──
  useEffect(() => {
    const id = setInterval(() => setTimerTick((n) => n + 1), TIMER_TICK_MS);
    return () => clearInterval(id);
  }, []);

  // ── Section header state (updateSectionHeader) ──
  const isGenerating = currentPhase === 'GENERATING' || currentPhase === 'LOADING_BOOK' || isRegenerating.value;
  const mode: string = 'full'; // GenUiState.mode default
  const isNeeded = (type: 'audio' | 'image' | 'video') =>
    type === 'video' ? mode === 'full' : (mode === 'storyboard' || mode === 'full' || mode === 'image_only');

  type IconState = 'error' | 'active' | 'normal' | 'off';
  function sectionState(type: WorkerType): { total: number; active: number; iconState: IconState; enabled: boolean } {
    const c = counts;
    // What THIS user can use, in PHYSICAL units: the backend reports a
    // deduplicated union (system pool ∪ own private workers, each worker
    // counted once). Falling back to the raw sum would double-count an own
    // worker with an active public share policy (D3 lists it in BOTH the
    // system and the private capacity buckets).
    const union = (base: number, avail?: number) => (avail != null ? avail : base);
    const total = c ? (type === 'vbook' ? c.vbook : union(c[type] + (c[`private_${type}`] ?? 0), c[`available_${type}`])) : 0;
    const active = c ? (type === 'vbook' ? c.active_vbook : union(c[`active_${type}`] + (c[`private_active_${type}`] ?? 0), c[`available_active_${type}`])) : 0;
    const enabled = type === 'vbook' ? vbookEnabled.value
      : type === 'audio' ? audioEnabled.value
      : type === 'image' ? imageEnabled.value
      : videoEnabled.value;
    let iconState: IconState;
    if (type !== 'vbook' && isGenerating && active === 0 && isNeeded(type) && total === 0) {
      iconState = 'error';
    } else if (active > 0) {
      iconState = 'active';
    } else if (total > 0 && enabled) {
      iconState = 'normal';
    } else {
      iconState = 'off';
    }
    return { total, active, iconState, enabled };
  }

  // ── Actions ──
  const onGenerateAll = () => {
    if (!bookId.value) { toast(t('file_status_opening')); return; }
    setScopeFor('all');
  };

  const onStopAll = () => { void cancelGeneration(); };

  const onGenerateVBook = () => {
    if (!bookId.value) { toast(t('file_status_opening')); return; }
    void startVBookGeneration();
    toast(t('generate_started_vbook'));
  };

  const onGenerateLayer = (type: 'audio' | 'image' | 'video') => {
    if (!bookId.value) { toast(t('file_status_opening')); return; }
    const enabled = type === 'audio' ? audioEnabled.value
      : type === 'image' ? imageEnabled.value : videoEnabled.value;
    if (!enabled) {
      toast(type === 'audio' ? t('generate_audio_disabled')
        : type === 'image' ? t('generate_image_disabled') : t('generate_video_disabled'));
      return;
    }
    setScopeFor(type);
  };

  const onStopSection = (type: WorkerType) => { void cancelTask(type); };

  const onOpenSettings = (type: WorkerType) => {
    if (type === 'vbook') { navigate('/settings/vbook'); return; }
    workerType.value = type;
    navigate('/settings/worker');
  };

  // ── VBook button text (updateVBookButtonText) ──
  const hasExistingContent = bookData?.chapters?.some((ch) => (ch.scenes?.length ?? 0) > 0) === true;
  // Manual per-window mode: while a window's green COMPLETED row is shown the
  // session is still regenerating (isRegenerating stays true until the row's
  // 10s display window finalises it) — the button must still offer "Next"
  // (start the next window, fresh timer) during that display.
  const vbookBtnText = hasExistingContent && (!isRegenerating.value || vbookProgress.value.stage === 'COMPLETED') ? t('generate_vbook_next') : t('generate_vbook');

  // ── Rows per section container (renderTaskRowsToSections) ──
  const rowsFor = (type: WorkerType): TaskRow[] => {
    if (panel.kind !== 'rows') return [];
    const dismissed = dismissedTaskIds.value;
    return panel.rows.filter((r) => {
      if (r.taskId && dismissed.has(r.taskId)) return false;
      if (r.type === 'vbook') return type === 'vbook';
      if (r.type === 'audio') return type === 'audio';
      if (r.type === 'image') return type === 'image';
      if (r.type === 'video') return type === 'video';
      return false;
    });
  };

  const showDoneRow = panel.kind === 'done';

  // Active-jobs summary for the desktop header (plan §6): rows that are still
  // running (not done / not cancelled). VBook work appears as rows too, so a
  // single count covers all four worker sections.
  // Stage 155: stopped (failed) rows are not running.
  const runningRows = panel.kind === 'rows' ? panel.rows.filter((r) => r.state === 'active') : [];
  const runningCount = runningRows.length;
  // isGenerating covers the poll gap after start (up to 1.5s) and the vbook
  // green COMPLETED-row display window (isRegenerating stays true for 10s) —
  // the summary must never claim idle while work is actually in flight.
  const summaryActive = runningCount > 0 || isGenerating;
  const runningText = runningCount === 1
    ? tf('generate_tasks_running_one', 1)
    : runningCount > 1 ? tf('generate_tasks_running_many', runningCount)
    : isGenerating ? t('generate_working')
    : t('generate_idle_summary');

  return (
    <section class="page gen-page">
      {/* Position bar (include_position_bar) — mobile-only on desktop (the
          header below carries the position breadcrumb; the bar would route
          away to /navigate and empty the workspace). */}
      <button class="gen-posbar" onClick={() => { if (!isDesktop) navigate('/navigate'); }}>
        <span class="gen-posbar__label">{posLabel}</span>
        {posUnitCount && <span class="gen-posbar__units">{posUnitCount}</span>}
      </button>

      {/* Desktop generator header row (plan §6): current position, a compact
          active-jobs summary (so a long card list never hides running work)
          and the global Generate / Stop actions. Mobile keeps the Global
          section card instead — it is hidden on desktop via CSS. */}
      {isDesktop && (
        <div class="gen-desk-bar">
          <span class="gen-desk-bar__pos" title={posLabel}>{posLabel}</span>
          <span
            class={'gen-desk-bar__summary' + (summaryActive ? ' gen-desk-bar__summary--active' : '')}
            aria-live="polite"
          >
            {runningText}
          </span>
          <span class="gen-desk-bar__actions">
            <button type="button" class="btn gen-desk-bar__gen" disabled={layerConfigSaving.value} onClick={onGenerateAll}>
              <IconPlay width={18} height={18} /> {t('generate_all')}
            </button>
            <button type="button" class="btn btn--outlined gen-desk-bar__stop" onClick={onStopAll}>
              <IconStop width={18} height={18} /> {t('stop_all')}
            </button>
          </span>
        </div>
      )}

      {/* Global section (mobile) — superseded by the desktop header row. */}
      <div class="card gen-card gen-card--global">
        <span class="gen-card__label">{t('generate_global_section')}</span>
        <div class="gen-global-row">
          <button class="btn gen-btn gen-btn--global" disabled={layerConfigSaving.value} onClick={onGenerateAll}>
            <IconPlay width={20} height={20} /> {t('generate_all')}
          </button>
          <button class="btn gen-btn gen-btn--stop" onClick={onStopAll}>
            <IconStop width={20} height={20} /> {t('stop_all')}
          </button>
        </div>
      </div>

      {/* VBook 5: what is ready — counted by the server by readiness over
          playback_order (scenes and pages apart; a placeholder is not ready). */}
      {pollsNeedLogin.value
        ? <div class="gen-assets" aria-live="polite" data-testid="gen-login-required">{t('gen_login_required')}</div>
        : assetsSummary(assetsState.value) && <div class="gen-assets" aria-live="polite">{assetsSummary(assetsState.value)}</div>}
      {layerConfigSaveError.value && <div class="gen-assets gen-assets--error" role="alert">{layerConfigSaveError.value}</div>}

      {/* VBook section */}
      <WorkerSection
        label={tf('generate_section_vbook', sectionState('vbook').total)}
        iconActive={<IconLibrary width={24} height={24} />}
        iconInactive={<IconLibrary width={24} height={24} />}
        state={sectionState('vbook')}
        onToggle={() => { setVBookEnabled(!vbookEnabled.value); }}
        enabled={vbookEnabled.value}
        busy={layerConfigSaving.value}
        onSettings={() => onOpenSettings('vbook')}
        onGenerate={onGenerateVBook}
        genLabel={vbookBtnText}
        onStop={() => onStopSection('vbook')}
        rows={rowsFor('vbook')}
        showDoneRow={showDoneRow}
        onRowStop={setPopupRow}
        sceneCaption={sceneCaption}
      >
        {/* Parallel AI Analysis progress panel (Milestone #2) — renders
            nothing in sequential mode; see AnalysisProgressPanel. */}
        <>
          <AnalysisProgressPanel />
          {/* reasoning_budget_exhausted of the VBook window — plain words + a link to the provider settings.
              Read from the FAILED row's reason (errorMessage), which survives the failure; message is reset. */}
          {vbookProgress.value.stage === 'FAILED' && isReasoningBudgetError(vbookProgress.value.errorMessage) && (
            <ReasoningBudgetNotice provider={reasoningBudgetProvider(vbookProgress.value.errorMessage)} />
          )}
        </>
      </WorkerSection>

      {/* Audio section */}
      <WorkerSection
        label={tf('generate_section_audio', sectionState('audio').total)}
        iconActive={<IconVolumeUp width={24} height={24} />}
        iconInactive={<IconVolumeOff width={24} height={24} />}
        state={sectionState('audio')}
        onToggle={() => { setAudioEnabled(!audioEnabled.value); }}
        enabled={audioEnabled.value}
        busy={layerConfigSaving.value}
        onSettings={() => onOpenSettings('audio')}
        onGenerate={() => onGenerateLayer('audio')}
        genLabel={t('generate_audio')}
        onStop={() => onStopSection('audio')}
        rows={rowsFor('audio')}
        showDoneRow={showDoneRow}
        onRowStop={setPopupRow}
        sceneCaption={sceneCaption}
      />

      {/* Image section */}
      <WorkerSection
        label={tf('generate_section_image', sectionState('image').total)}
        iconActive={<IconImage width={24} height={24} />}
        iconInactive={<IconImageOff width={24} height={24} />}
        state={sectionState('image')}
        onToggle={() => { setImageEnabled(!imageEnabled.value); }}
        enabled={imageEnabled.value}
        busy={layerConfigSaving.value}
        onSettings={() => onOpenSettings('image')}
        onGenerate={() => onGenerateLayer('image')}
        genLabel={t('generate_images')}
        onStop={() => onStopSection('image')}
        rows={rowsFor('image')}
        showDoneRow={showDoneRow}
        onRowStop={setPopupRow}
        sceneCaption={sceneCaption}
        note={imagePathText(imagePath)}
      />

      {/* Video section */}
      <WorkerSection
        label={tf('generate_section_video', sectionState('video').total)}
        iconActive={<IconVideocam width={24} height={24} />}
        iconInactive={<IconVideocamOff width={24} height={24} />}
        state={sectionState('video')}
        onToggle={() => { setVideoEnabled(!videoEnabled.value); }}
        enabled={videoEnabled.value}
        busy={layerConfigSaving.value}
        onSettings={() => onOpenSettings('video')}
        onGenerate={() => onGenerateLayer('video')}
        genLabel={t('generate_video')}
        onStop={() => onStopSection('video')}
        rows={rowsFor('video')}
        showDoneRow={showDoneRow}
        onRowStop={setPopupRow}
        sceneCaption={sceneCaption}
      />

      {/* Scope dialog (DialogGenerateScopeBinding) */}
      {scopeFor != null && (
        <ScopeDialog
          hasPosition={pos.chapterId != null}
          twoModes={scopeFor === 'audio' || scopeFor === 'image' || scopeFor === 'video'}
          onCancel={() => setScopeFor(null)}
          onStart={(scope, ev, mode) => {
            setScopeFor(null);
            const chId = scope !== 'whole_book' ? pos.chapterId : null;
            const scId = (scope === 'current_scene' || scope === 'from_current_scene') ? pos.sceneId : null;
            if (scopeFor === 'all') {
              const layers = [
                vbookEnabled.value && t('worker_vbook'), audioEnabled.value && t('progress_label_audio'),
                imageEnabled.value && t('progress_label_image'), videoEnabled.value && t('progress_label_video'),
              ].filter(Boolean).join(' → ');
              const scopeLabel = scope === 'current_scene' ? t('scope_current_scene')
                : scope === 'current_chapter' ? t('scope_current_chapter')
                : scope === 'from_current_scene' ? t('scope_from_current_scene') : t('scope_whole_book');
              void onGenerateVBook();
              toast(tf('generate_all_started', layers, scopeLabel));
            } else if (scopeFor === 'audio' || scopeFor === 'image' || scopeFor === 'video') {
              void (async () => {
                const res = await startGeneration(
                  { workerTypes: [scopeFor], scope, chapterId: chId, sceneId: scId, mode },
                  userAction('generator.scope_dialog', ev),
                );
                if (res.ok && !res.existing && res.jobsCreated === 0 && res.skippedReady > 0) toast(tf('generate_nothing_missing', res.skippedReady));
                else if (res.ok) toast(tf('generate_started_layer', t(scopeFor === 'audio' ? 'progress_label_audio' : scopeFor === 'image' ? 'progress_label_image' : 'progress_label_video')));
                else toast(res.code === 'layer_disabled' || res.code === 'book_has_no_text' ? res.message : tf('generate_start_failed', res.message));
              })();
            }
          }}
        />
      )}

      {/* Row stop popup (PopupMenu — worker_stop_menu_cancel) */}
      {popupRow && (
        <div class="gen-popup-backdrop" onClick={() => setPopupRow(null)}>
          <div class="gen-popup" role="menu">
            <button
              class="gen-popup__item"
              role="menuitem"
              onClick={() => { void cancelTask(popupRow.type, popupRow.taskId); setPopupRow(null); }}
            >
              {t('worker_stop_menu_cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
//  WORKER SECTION — one card (fragment_generate.xml section block)
// ═══════════════════════════════════════════════════════════════

function WorkerSection({ label, iconActive, iconInactive, state, enabled, busy, onToggle, onSettings, onGenerate, genLabel, onStop, rows, showDoneRow, onRowStop, sceneCaption, note, children }: {
  label: string;
  iconActive: JSX.Element;
  iconInactive: JSX.Element;
  state: { total: number; active: number; iconState: 'error' | 'active' | 'normal' | 'off'; enabled: boolean };
  enabled: boolean;
  /** A layer-config PUT is unconfirmed — block further layer actions. */
  busy?: boolean;
  onToggle: () => void;
  onSettings: () => void;
  onGenerate: () => void;
  genLabel: string;
  onStop: () => void;
  rows: TaskRow[];
  showDoneRow: boolean;
  onRowStop: (row: TaskRow) => void;
  /** Caption of the scene a failed command died on (GPU retry policy). */
  sceneCaption: (failedScene: FailedSceneRef | null) => string | null;
  /** A line about the section (the image path of the book). */
  note?: string | null;
  /** Optional extra block rendered below the progress rows.
   *  Used by the VBook section to inject the parallel-analysis panel. */
  children?: JSX.Element | null;
}) {
  const showActiveIcon = state.iconState !== 'off' && state.iconState !== 'error';
  const pulse = state.iconState === 'active';
  return (
    <div class="card gen-card">
      {/* Header row — updateHeaderPanelStyle (accent bar + bg) */}
      <div class={'gen-header' + (enabled ? ' gen-header--on' : '')} onClick={() => { if (!busy) onToggle(); }}>
        <span class={'gen-header__bar' + (enabled ? ' gen-header__bar--on' : '')} />
        <span class={'gen-header__icon gen-header__icon--' + state.iconState + (pulse ? ' gen-header__icon--pulse' : '')}>
          {showActiveIcon ? iconActive : iconInactive}
        </span>
        <span class="gen-header__label">{label}</span>
        <button
          class="gen-header__gear"
          aria-label={t('settings_title')}
          onClick={(e) => { e.stopPropagation(); onSettings(); }}
        >
          <IconSettings width={22} height={22} />
        </button>
        <button
          class={'gen-toggle' + (enabled ? ' gen-toggle--on' : '')}
          aria-pressed={enabled}
          disabled={busy}
          onClick={(e) => { e.stopPropagation(); onToggle(); }}
        >
          {enabled ? t('toggle_on') : t('toggle_off')}
        </button>
      </div>

      {note && <p class="card__hint gen-card__path" data-testid="image-path">{note}</p>}

      {/* Progress rows */}
      <div class="gen-rows">
        {showDoneRow && <DoneRow />}
        {!showDoneRow && rows.map((row, i) => (
          // A generation task can emit several rows sharing one task_id (per-target
          // rows, e.g. cover + scene) — the key must be unique per ROW or React
          // would reconcile duplicate keys and drop/misrender rows.
          <WorkerRow key={row.taskId ? `${row.taskId}:${row.chapterId ?? ''}:${row.sceneId ?? ''}:${i}` : `${row.type}-${i}`} row={row} onStop={() => onRowStop(row)} sceneCaption={sceneCaption} />
        ))}
        {children}
      </div>

      {/* Action buttons */}
      <div class="gen-actions">
        <button class="btn gen-btn" disabled={busy} onClick={onGenerate}>
          <IconPlay width={20} height={20} /> {genLabel}
        </button>
        <button class="btn gen-btn gen-btn--stop" onClick={onStop}>
          <IconStop width={20} height={20} /> {t('generate_stop')}
        </button>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
//  WORKER ROW — item_worker_progress.xml
// ═══════════════════════════════════════════════════════════════

export function WorkerRow({ row, onStop, sceneCaption }: { row: TaskRow; onStop: () => void; sceneCaption: (failedScene: FailedSceneRef | null) => string | null }) {
  const elapsed = row.frozen ? row.elapsedSeconds : liveElapsedSeconds();
  const name = scopedTaskLabel(row);
  // Android renderTaskRowsToSections: workerCount = countText ?: "${ready}/${total}"
  // (GPU workers have no server countText → shows the ready/total chunk counter,
  // e.g. "2/5" — same format as progress_vbook_scenes). Hidden for indeterminate.
  const countText = row.countText ?? (row.total > 0 ? `${row.ready}/${row.total}` : null);
  // GPU retry policy §ТЗ фронтам п.5: while the server pauses before a retry the
  // row stays ACTIVE (spinner + timer) and a small line counts down to retry_at
  // by the CLIENT clock; once it passes → «Повтор…» until the next progress
  // poll. The frontend performs no actions — the server does the retry.
  const retry = row.retrying ? retryLine(true, row.retryNo, row.retryMax, row.retryAt, Date.now()) : null;
  const retryNote = retry == null ? null
    : retry.key === 'task_retrying_now' ? t('task_retrying_now')
      : tf('task_retrying', ...retry.args);
  // The reason of the LAST error, shown small under the pause line (optional).
  const hasError = row.errorClass != null || row.errorCode != null || row.errorMessage != null;
  const cause = row.retrying && hasError ? failureText(row.errorClass, row.errorCode, row.errorMessage, row.type) : null;
  const causeNote = cause ? formatFailureText(t(cause.key), cause.arg) : null;
  // AUTO_VOICE_REFERENCE.md: «Готовим голоса: диктор, Иван» while the audio command makes
  // its missing voices; «Пропущено сцен: N — голос не удалось создать» after a failed series
  const ownCmd = row.taskId ? (genProgress.value?.commands ?? []).find((c) => c.command_id === row.taskId) : null;
  const cmd = row.type === 'audio' ? ownCmd : null;
  // IMAGE_REFERENCES.md §5: «Готовим референсы: Юра» — the same on the images row
  const imageCmd = row.type === 'image' ? ownCmd : null;
  const voices = voicesPreparingNames(cmd, t('voice_narrator_lc'));
  const refs = imageRefsPreparingNames(imageCmd);
  const voiceNote = voices ? tf('gen_voices_preparing', voices) : refs ? tf('gen_image_refs_preparing', refs) : null;
  const skippedVoice = voiceSkippedCount(cmd);
  const skippedRef = imageRefSkippedCount(imageCmd);
  const skipNote = skippedVoice > 0 ? tf('gen_voice_skipped', String(skippedVoice))
    : skippedRef > 0 ? tf('gen_image_ref_skipped', String(skippedRef)) : null;
  // IMAGE_REFERENCES.md §5.4: «По тексту: Светлана — одежда не описана».
  const imageTextNote = imageRefsTextLine(imageCmd);
  // Stage 155 — a cancelled command: «Отменено», no buttons; it leaves the
  // panel by the existing finished-task logic.
  if (row.state === 'cancelled' || row.cancelled) {
    return (
      <div class="gen-row">
        <span class="gen-row__name gen-row__name--cancelled">
          {t('task_cancelled')} — {name}
        </span>
      </div>
    );
  }
  // Задача K (2026-11-05) — a stopped command (failed) looks like an ordinary
  // progress row: name, ready/total, percent, the bar at its current fill; a
  // short status in place of the timer and two small square icon buttons
  // ▶ «Продолжить» / ■ «Снять». Nothing restarts by itself.
  // (2026-11-28, ORCHESTRATION_V2 этап 4: the blocked / interrupted rows were
  // states of the legacy task registry — orchestration v2 never produces them,
  // aggregateToPanel always says blocked:false / interrupted:false.)
  // VBook window failed (agent session `failed`): a red status row with the
  // reason and two small buttons ↻ (repeat this window — the same call as
  // «Генерировать далее», only on click) / ✕ (remove the row). It never
  // disappears by itself and never restarts by itself.
  if (row.type === 'vbook' && row.state === 'failed') {
    return <VBookFailedRow row={row} />;
  }
  if (row.state === 'failed') {
    const f = failureText(row.errorClass, row.errorCode, row.errorMessage, row.type);
    const status = tf('task_status_failed', formatFailureText(t(f.key), f.arg));
    const caption = row.scope !== 'current_scene' && row.failedScene ? sceneCaption(row.failedScene) : null;
    return <StoppedRow row={row} name={name} countText={countText} status={status} caption={caption} />;
  }
  if (row.indeterminate) {
    return (
      <div class="gen-row">
        <div class="gen-row__line">
          <span class="gen-row__name">{name}</span>
          <span class="gen-row__timer">{formatTimerText(elapsed)}</span>
          <button class="gen-row__stop" aria-label={t('worker_stop_desc')} onClick={onStop}>
            <IconStop width={18} height={18} />
          </button>
        </div>
        <div class="gen-row__bar"><div class="gen-row__bar-ind" /></div>
        {retryNote != null && <div class="gen-row__retryline">{retryNote}</div>}
        {causeNote != null && <div class="gen-row__note">{causeNote}</div>}
      </div>
    );
  }
  if (row.done) {
    return (
      <div class="gen-row">
        <div class="gen-row__line">
          <span class="gen-row__name gen-row__name--done">{t('generation_done')} — {name}</span>
          {countText != null && <span class="gen-row__count gen-row__count--done">{countText}</span>}
          <span class="gen-row__pct gen-row__pct--done">100%</span>
          <span class="gen-row__timer">{formatTimerText(elapsed)}</span>
        </div>
        <div class="gen-row__bar"><div class="gen-row__bar-fill gen-row__bar-fill--done" style={{ width: '100%' }} /></div>
        {imageTextNote != null && <div class="gen-row__note">{imageTextNote}</div>}
        {skipNote != null && <div class="gen-row__note">{skipNote}</div>}
      </div>
    );
  }
  return (
    <div class="gen-row">
      <div class="gen-row__line">
        <span class="gen-row__name">{name}</span>
        {countText != null && <span class="gen-row__count">{countText}</span>}
        <span class="gen-row__pct">{row.percent}%</span>
        <span class="gen-row__timer">{formatTimerText(elapsed)}</span>
        <button class="gen-row__stop" aria-label={t('worker_stop_desc')} onClick={onStop}>
          <IconStop width={18} height={18} />
        </button>
      </div>
      <div class="gen-row__bar">
        <div class="gen-row__bar-fill" style={{ width: `${Math.min(100, Math.max(0, row.percent))}%` }} />
      </div>
      {retryNote != null && <div class="gen-row__retryline">{retryNote}</div>}
      {causeNote != null && <div class="gen-row__note">{causeNote}</div>}
      {voiceNote != null && <div class="gen-row__note gen-row__voices">{voiceNote}</div>}
      {imageTextNote != null && <div class="gen-row__note">{imageTextNote}</div>}
      {skipNote != null && <div class="gen-row__note">{skipNote}</div>}
    </div>
  );
}

// VBook failure row — the ordinary status row of the section (owner decision
// 05.11), red: «VBook — ошибка окна», the human reason in place of the timer,
// ↻ repeat this window / ✕ remove. Same 400 ms arming as the stopped rows so
// the tap that produced the row cannot fall through to its buttons.
function VBookFailedRow({ row }: { row: TaskRow }) {
  const armedAt = useRef(Date.now() + STOPPED_ROW_ARM_MS);
  const inFlight = useRef(false);
  const accept = (): boolean => {
    const now = Date.now();
    if (inFlight.current || now < armedAt.current) return false;
    armedAt.current = now + STOPPED_ROW_ARM_MS;
    return true;
  };
  const onRetry = () => {
    if (!accept()) return;
    inFlight.current = true;
    void startVBookGeneration().finally(() => { inFlight.current = false; });
  };
  const onDismiss = () => {
    if (!accept()) return;
    dismissVBookFailure();
  };
  const status = row.errorMessage?.trim() ? row.errorMessage : t('vbook_failed_generic');
  return (
    <div class="gen-row gen-row--stopped gen-row--failed" data-state="failed">
      <div class="gen-row__line">
        <span class="gen-row__name">{t('vbook_failed_row')}</span>
        <span class="gen-row__status" title={status}>{status}</span>
        <button type="button" class="gen-row__stop gen-row__continue" aria-label={t('vbook_failed_retry')} title={t('vbook_failed_retry')} onClick={onRetry}>
          <IconPlay width={18} height={18} />
        </button>
        <button type="button" class="gen-row__stop gen-row__dismiss" aria-label={t('task_dismiss')} title={t('task_dismiss')} onClick={onDismiss}>
          <IconStop width={18} height={18} />
        </button>
      </div>
      <div class="gen-row__bar">
        <div class="gen-row__bar-fill gen-row__bar-fill--stopped" style={{ width: '0%' }} />
      </div>
    </div>
  );
}

// Задача K — a tap that turned an active row into a stopped one (the ■ of the
// active row, a double tap) must not land on ▶/■ of the stopped row: both icons
// ignore activations during the first STOPPED_ROW_ARM_MS after the stopped row
// appeared and for STOPPED_ROW_ARM_MS after an accepted activation (same 400 ms
// as SCOPE_DIALOG_ARM_MS), and while a request of the row is in flight.
export const STOPPED_ROW_ARM_MS = 400;

export function StoppedRow({ row, name, countText, status, caption }: {
  row: TaskRow; name: string; countText: string | null; status: string; caption: string | null;
}) {
  const armedAt = useRef(Date.now() + STOPPED_ROW_ARM_MS);
  const inFlight = useRef(false);
  const accept = (): boolean => {
    const now = Date.now();
    if (inFlight.current || now < armedAt.current) return false;
    armedAt.current = now + STOPPED_ROW_ARM_MS;
    return true;
  };
  const run = (fn: () => Promise<void>) => {
    inFlight.current = true;
    void fn().finally(() => { inFlight.current = false; });
  };
  const onContinue = (ev: Event) => {
    if (!accept()) return;
    run(() => onRetry(row, ev));
  };
  const onDismiss = () => {
    if (!accept()) return;
    run(async () => {
      const ok = await dismissStoppedTask(row);
      if (!ok) toast(t('task_dismiss_failed'));
    });
  };
  const pct = Math.min(100, Math.max(0, row.percent));
  return (
    <div class={'gen-row gen-row--stopped gen-row--' + row.state} data-state={row.state}>
      <div class="gen-row__line">
        <span class="gen-row__name">{name}</span>
        {countText != null && <span class="gen-row__count">{countText}</span>}
        <span class="gen-row__pct gen-row__pct--stopped">{pct}%</span>
        <span class="gen-row__status" title={status}>{status}</span>
        <button type="button" class="gen-row__stop gen-row__continue" aria-label={t('task_continue')} title={t('task_continue')} onClick={onContinue}>
          <IconPlay width={18} height={18} />
        </button>
        <button type="button" class="gen-row__stop gen-row__dismiss" aria-label={t('task_dismiss')} title={t('task_dismiss')} onClick={onDismiss}>
          <IconStop width={18} height={18} />
        </button>
      </div>
      <div class="gen-row__bar">
        <div class="gen-row__bar-fill gen-row__bar-fill--stopped" style={{ width: `${pct}%` }} />
      </div>
      {caption != null && <div class="gen-row__caption">{caption}</div>}
    </div>
  );
}

// Stage 155 — «Повторить» / «Продолжить»: a NEW explicit POST /generate with the
// row's worker type and scope (never automatic).
async function onRetry(row: TaskRow, ev: Event): Promise<void> {
  const res = await retryStoppedTask(row, userAction('generator.retry_row', ev));
  if (!res) return;
  const typeLabel = t(row.type === 'audio' ? 'progress_label_audio' : row.type === 'video' ? 'progress_label_video' : 'progress_label_image');
  if (res.ok) toast(tf('generate_started_layer', typeLabel));
  else toast(res.code === 'layer_disabled' || res.code === 'book_has_no_text' ? res.message : tf('generate_start_failed', res.message));
}

// showSingleDoneRow — one green Done row across all section containers.
function DoneRow() {
  return (
    <div class="gen-row">
      <div class="gen-row__line">
        <span class="gen-row__name gen-row__name--done">{t('generation_done')}</span>
        <span class="gen-row__pct gen-row__pct--done">100%</span>
        <span class="gen-row__timer">{formatTimerText(globalElapsedSeconds())}</span>
      </div>
      <div class="gen-row__bar"><div class="gen-row__bar-fill gen-row__bar-fill--done" style={{ width: '100%' }} /></div>
    </div>
  );
}

// scopedTaskLabel — label with scope target appended (current_scene etc).
function scopedTaskLabel(row: TaskRow): string {
  const target = row.scope === 'current_scene' ? row.sceneLabel
    : row.scope === 'current_chapter' ? row.chapterLabel
    : row.scope === 'from_current_scene'
      ? (row.sceneLabel && row.endSceneLabel && row.sceneLabel !== row.endSceneLabel
        ? `${row.sceneLabel} — ${row.endSceneLabel}`
        : row.sceneLabel ? `${row.sceneLabel}+` : null)
      : null;
  return target ? `${row.label} · ${target}` : row.label;
}

// Timer helpers — live/frozen elapsed + the shared hh:mm:ss formatter.
// The computation lives in the generation-progress domain
// (state/generationProgress/timer.ts); GeneratePage calls the store
// re-exports (liveElapsedSeconds/formatTimerText).
function globalElapsedSeconds(): number {
  return liveElapsedSeconds();
}

// buildLabels — TaskLabels for computeProgressRows (localized).
function buildLabels(): TaskLabels {
  return {
    audio: t('progress_label_audio'),
    image: t('progress_label_image'),
    video: t('progress_label_video'),
    generationDone: t('generation_done'),
    vbookLabel: 'VBook, scenes',
    vbookAnalyzing: t('progress_vbook_analyzing'),
    vbookScenesFormat: (ready, total) => tf('progress_vbook_scenes', ready, total),
    // VBook 5: «сцены 3/12 · страницы 2/10» (pages only when the scope has any)
    itemsFormat: (i) => [
      i.scenes.total > 0 ? tf('progress_items_scenes', i.scenes.done, i.scenes.total) : null,
      i.pages.total > 0 ? tf('progress_items_pages', i.pages.done, i.pages.total) : null,
    ].filter(Boolean).join(' · ') || null,
  };
}

// ═══════════════════════════════════════════════════════════════
//  SCOPE DIALOG — DialogGenerateScopeBinding (radio group)
// ═══════════════════════════════════════════════════════════════

// A tap that OPENED the dialog (or a double tap on «Генерировать …») must
// never also confirm it: «Старт» ignores activations during the first
// SCOPE_DIALOG_ARM_MS after the dialog appeared (reports/2026-11-04/
// regenerate-sweep-fix.md — a command the owner did not intend).
export const SCOPE_DIALOG_ARM_MS = 400;

function ScopeDialog({ hasPosition, twoModes, onCancel, onStart }: {
  hasPosition: boolean;
  /** Layer generation (audio / image / video): two buttons — «Сгенерировать
   *  недостающее» (mode missing) and «Перегенерировать» (mode all, confirmed
   *  for a scope wider than one scene; ADR §11.2). VBook «Сгенерировать всё»: one. */
  twoModes: boolean;
  onCancel: () => void;
  onStart: (scope: string, ev: Event, mode: GenerateMode) => void;
}) {
  const [scope, setScope] = useState('whole_book');
  const openedAt = useRef(Date.now());
  // Desktop dialog discipline (plan §6/§11): initial focus on the safe action
  // (Cancel), Escape cancels, body scroll is locked while open. onCancel is an
  // inline arrow from the parent, which re-renders every 500ms (timer tick) —
  // so the callback is kept in a ref and the effect subscribes ONCE. Otherwise
  // the effect would re-run constantly and steal focus back to Cancel.
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancelRef.current(); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, []);
  const options: { id: string; label: string; needsPosition: boolean }[] = [
    { id: 'current_scene', label: t('scope_current_scene'), needsPosition: true },
    { id: 'current_chapter', label: t('scope_current_chapter'), needsPosition: true },
    { id: 'from_current_scene', label: t('scope_from_current_scene'), needsPosition: true },
    { id: 'whole_book', label: t('scope_whole_book'), needsPosition: false },
  ];
  return (
    <div class="modal-backdrop" onClick={onCancel} role="presentation">
      <div class="modal" role="dialog" aria-modal="true" aria-label={t('generate_dialog_title')} onClick={(e) => e.stopPropagation()}>
        <div class="modal__title">{t('generate_dialog_title')}</div>
        <div class="modal__body">
          {options.map((o) => {
            const disabled = o.needsPosition && !hasPosition;
            return (
              <label class={'gen-scope' + (disabled ? ' gen-scope--disabled' : '')} key={o.id}>
                <input
                  type="radio"
                  name="gen-scope"
                  value={o.id}
                  checked={scope === o.id}
                  disabled={disabled}
                  onChange={() => setScope(o.id)}
                />
                <span>{o.label}</span>
              </label>
            );
          })}
        </div>
        <div class="modal__footer">
          <button class="btn btn--outlined" ref={cancelRef} onClick={onCancel}>{t('dialog_cancel')}</button>
          {twoModes ? (
            <>
              <button
                class="btn btn--outlined"
                data-mode="all"
                onClick={(ev) => {
                  if (Date.now() - openedAt.current < SCOPE_DIALOG_ARM_MS) return;
                  if (regenerateNeedsConfirm(scope) && !window.confirm(t('generate_regenerate_confirm'))) return;
                  onStart(scope, ev, 'all');
                }}
              >{t('generate_mode_all')}</button>
              <button
                class="btn"
                data-mode="missing"
                onClick={(ev) => {
                  if (Date.now() - openedAt.current < SCOPE_DIALOG_ARM_MS) return;
                  onStart(scope, ev, 'missing');
                }}
              >{t('generate_mode_missing')}</button>
            </>
          ) : (
            <button
              class="btn"
              onClick={(ev) => {
                if (Date.now() - openedAt.current < SCOPE_DIALOG_ARM_MS) return;
                onStart(scope, ev, 'missing');
              }}
            >{t('dialog_start')}</button>
          )}
        </div>
      </div>
    </div>
  );
}
