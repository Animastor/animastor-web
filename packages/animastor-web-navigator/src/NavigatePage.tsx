import type { JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type {
  BookData, BookScene, BookUnit, PlaybackQueue, QueueItem, ReadinessState, StoryboardResponse,
} from './models';
import { PAGES_CHAPTER, apiPath, unitIndex } from './models';
import type {
  ActivePosition, NavigatorI18nKey, NavigatorIconProps, NavigatorPorts, NavigatorT,
} from './ports';

// NavigatePage — the book tree (VBook 5, web-navigator 0.2.0).
//  - Rows in the order of `playback_order` (VBOOK_V5_API.md §2): pages are
//    their own rows («Обложка», «Титул: ЧАСТЬ ПЕРВАЯ», «Эпиграф: …»), scenes
//    are grouped under their chapter's `display_label` (a `body` chapter has
//    none — its scenes are top-level). Captions are the server's labels only.
//  - Readiness of a row = `state` of GET /playback-queue (решение 20): an
//    element that is not generated yet is shown with its state, never hidden.
//  - Unit thumbnails = the storyboard `image.url` (state ready) of the scene,
//    read by the queue's versioned storyboard URL; no /preview, no build_id.
//  - Chapter tap toggles collapse; scene tap toggles units; unit / page tap →
//    PositionPort.navigateTo + SeekPort.seekToPosition + (mobile) /play.
//  - Reload book + queue on playbackPrepared (generation progress) and on an
//    EXTERNAL invalidation of the book.
//
// Host boundary: the page consumes ONLY the injected NavigatorPorts.

export type NavItem =
  | { kind: 'chapter'; id: string; label: string; expanded: boolean; chapterId?: string | null }
  | {
      kind: 'page'; id: string; label: string; pageId: string; nested: boolean;
      isActive: boolean; state: string | null; chapterId: string | null;
    }
  | {
      kind: 'scene'; id: string; label: string; expanded: boolean; state: string | null;
      chapterId?: string | null; sceneId?: string | null;
    }
  | {
      kind: 'unit'; id: string; label: string; type?: string | null;
      isActive: boolean; chapterId: string | null; sceneId: string | null;
      unitId: string; index: number; imageUrl: string | null;
    };

/** Unit pictures of a scene: unitId → versioned image URL (ready only). */
export type SceneThumbs = Map<string, Map<string, string>>;

const sceneKey = (chapterId: string | null | undefined, sceneId: string | null | undefined): string | null =>
  chapterId != null && sceneId != null ? `${chapterId}|${sceneId}` : null;

/** The state caption of an element that is not playable yet; null when it plays. */
export function stateCaption(q: QueueItem | undefined, t: NavigatorT): string | null {
  if (!q || q.playable) return null;
  const pick = (s: ReadinessState): boolean => s !== 'ready' && s !== 'none';
  const st: ReadinessState = pick(q.state.audio) ? q.state.audio : pick(q.state.image) ? q.state.image : 'pending';
  return t(`navigate_state_${st}` as NavigatorI18nKey);
}

export function sceneLabel(label: string, sc: BookScene | undefined, t: NavigatorT): string {
  const scTitle = sc?.scene_title?.slice(0, 60).replace(/\n/g, ' ')?.trim();
  const head = scTitle ? `${label} — ${scTitle}` : label;
  const scType = sc?.type;
  // "… — type (style)" with style, else "… (type | scene)" (Android parity)
  return sc?.style != null ? `${head} — ${scType} (${sc.style})` : `${head} (${scType ?? t('navigate_scene_type')})`;
}

export function unitLabel(u: BookUnit, uIdx: number, t: NavigatorT): string {
  const textPreview = u.text?.replace(/\n/g, ' ')?.trim();
  return textPreview
    ? `${t('navigate_unit')} ${uIdx + 1} — ${textPreview}`
    : `${t('navigate_unit')} ${uIdx + 1}`;
}

/** The position bar caption from the server labels. */
export function positionCaption(data: BookData | null, pos: ActivePosition, t: NavigatorT): string {
  if (!data || !pos.chapterId) return t('navigate_no_position');
  if (pos.chapterId === PAGES_CHAPTER) {
    const page = (data.playback_order ?? []).find((o) => o.kind === 'page' && o.gen_scene_id === pos.sceneId);
    return page?.label ?? t('navigate_no_position');
  }
  const ch = data.chapters?.find((c) => c.chapter_id === pos.chapterId);
  if (!ch) return t('navigate_no_position');
  const sc = ch.scenes?.find((s) => s.scene_id === pos.sceneId);
  const uIdx = unitIndex(data, pos.chapterId, pos.sceneId, pos.unitIndex);
  const scTitle = sc?.scene_title?.trim();
  const scene = sc?.display_label ? (scTitle ? `${sc.display_label} — ${scTitle}` : sc.display_label) : null;
  const parts = [ch.display_label?.trim() || null, scene, uIdx > 0 ? `${t('navigate_unit')} ${uIdx}` : null];
  return parts.filter(Boolean).join(' / ') || t('navigate_no_position');
}

// buildStructure — pure: playback_order → rows (pages, chapter headers, scenes, units).
export function buildStructure(
  data: BookData,
  queue: PlaybackQueue | null,
  pos: ActivePosition,
  scenes: Set<string>,
  chapterExp: Map<string, boolean>,
  t: NavigatorT,
  thumbs: SceneThumbs = new Map(),
): NavItem[] {
  const chapters = new Map((data.chapters ?? []).map((c) => [c.chapter_id ?? '', c]));
  const queueByPair = new Map((queue?.items ?? []).map((q) => [`${q.gen_chapter_id}|${q.gen_scene_id}`, q]));
  const chapterCount = data.chapters?.length ?? 0;
  // The chapter of the current position (a chapter title page belongs to its chapter).
  const posChapter = pos.chapterId === PAGES_CHAPTER
    ? ((data.playback_order ?? []).find((o) => o.gen_scene_id === pos.sceneId)?.chapter_id ?? null)
    : pos.chapterId;
  const out: NavItem[] = [];
  let group: string | null = null;
  let groupExpanded = true;
  for (const item of data.playback_order ?? []) {
    const pair = `${item.gen_chapter_id}|${item.gen_scene_id}`;
    const inChapter = item.kind === 'scene' || item.page_kind === 'chapter_title';
    const chId = inChapter ? item.chapter_id : null;
    if (chId == null) {
      group = null;
      groupExpanded = true;
    } else if (chId !== group) {
      group = chId;
      const label = chapters.get(chId)?.display_label?.trim();
      if (label) {
        // Default: current chapter or ≤3 chapters expanded; the override map wins (06 §14).
        const expanded = chapterExp.get(chId) ?? (chId === posChapter || chapterCount <= 3);
        out.push({ kind: 'chapter', id: chId, label, expanded, chapterId: chId });
        groupExpanded = expanded;
      } else {
        groupExpanded = true; // a body chapter has no header — its rows stay visible
      }
    }
    if (!groupExpanded) continue;
    const state = stateCaption(queueByPair.get(pair), t);
    if (item.kind === 'page') {
      const pageId = item.page_id ?? item.gen_scene_id;
      out.push({
        kind: 'page', id: pageId, label: item.label, pageId, nested: chId != null, state,
        isActive: pos.chapterId === PAGES_CHAPTER && pos.sceneId === pageId, chapterId: item.chapter_id,
      });
      continue;
    }
    const sc = chapters.get(item.chapter_id ?? '')?.scenes?.find((s) => s.scene_id === item.scene_id);
    const key = sceneKey(item.chapter_id, item.scene_id);
    const scExpanded = key != null && scenes.has(key);
    out.push({
      kind: 'scene', id: item.scene_id ?? pair, label: sceneLabel(item.label, sc, t), expanded: scExpanded, state,
      chapterId: item.chapter_id, sceneId: item.scene_id,
    });
    if (!scExpanded) continue;
    const pics = key != null ? thumbs.get(key) : undefined;
    (sc?.units ?? []).forEach((u, uIdx) => {
      const unitId = u.id ?? `iu${String(uIdx).padStart(4, '0')}`;
      out.push({
        kind: 'unit',
        id: u.id ?? `u${uIdx}`,
        label: unitLabel(u, uIdx, t),
        type: u.type,
        isActive: item.chapter_id === pos.chapterId && item.scene_id === pos.sceneId && uIdx === pos.unitIndex,
        chapterId: item.chapter_id,
        sceneId: item.scene_id ?? null,
        unitId,
        index: uIdx,
        imageUrl: pics?.get(unitId) ?? null,
      });
    });
  }
  return out;
}

export function NavigatePage(props: { path?: string; ports: NavigatorPorts }) {
  const ports = props.ports;
  const { bookSource, position, seek, invalidations, reload, navigation, shellMode, http, i18n, icons } = ports;
  const positionSignal = position.position;
  // Desktop (plan §4.3): the Navigator is a persistent right panel, so unit
  // selection updates the shared position but must NOT force a mode switch to
  // /play — that would interrupt editing. Mobile keeps the Android 1:1
  // switchToPlayTab() behaviour.
  const isDesktop = shellMode.isDesktop();
  const [bookData, setBookData] = useState<BookData | null>(null);
  const [queue, setQueue] = useState<PlaybackQueue | null>(null);
  // Unit pictures of expanded scenes, keyed by the versioned storyboard URL
  // (a new version of the scene → a new URL → re-read).
  const [thumbs, setThumbs] = useState<SceneThumbs>(new Map());
  const storyboardSeen = useRef(new Map<string, string>());
  const [loading, setLoading] = useState(false);
  // Start with the current position's scene already expanded — avoids the
  // one-frame flash of a collapsed current scene before the auto-expand effect
  // runs (Android builds expandedScenes synchronously in rebuildStructure).
  const [expandedScenes, setExpandedScenes] = useState<Set<string>>(() => {
    const p = positionSignal.value;
    return p.chapterId && p.sceneId ? new Set([`${p.chapterId}|${p.sceneId}`]) : new Set();
  });
  // Chapter expansion: user override map (chapterId → explicitly expanded/collapsed).
  // Entries absent from the map follow the default rule below. A collapsed-only set
  // could never expand a default-collapsed chapter in a book with >3 chapters — the
  // same no-op toggle bug Android has (06 §14). The map fixes both directions.
  const [chapterExpanded, setChapterExpanded] = useState<Map<string, boolean>>(new Map());
  const [items, setItems] = useState<NavItem[]>([]);
  const [posLabel, setPosLabel] = useState(i18n.t('navigate_no_position'));
  const listRef = useRef<HTMLDivElement | null>(null);
  const loadingRef = useRef(false);
  // Lazy-init so the auto-expand effect treats the mount position as already seen.
  const lastPositionKey = useRef<string | null>(null);
  if (lastPositionKey.current === null) {
    const p = positionSignal.value;
    lastPositionKey.current = p.chapterId && p.sceneId ? `${p.chapterId}|${p.sceneId}` : null;
  }

  const bid = bookSource.bookId.value;

  // ── Load book (loadBook with isLoading guard like NavigateFragment) ──
  const loadBook = useCallback(async () => {
    const bId = bookSource.bookId.value;
    if (!bId) {
      setBookData(null);
      setQueue(null);
      setLoading(false);
      return;
    }
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    const result = await reload.resilientReload({
      recovery: reload.sharedRecovery(),
      attempt: () => http.getJson<BookData>(`/book/${encodeURIComponent(bId)}`),
    });
    if (result.kind === 'success') setBookData(result.value);
    // Readiness of the rows — the queue's `state` (non-fatal: rows still show).
    const q = await http.getJson<PlaybackQueue>(`/book/${encodeURIComponent(bId)}/playback-queue`).catch(() => null);
    setQueue(q);
    loadingRef.current = false;
    setLoading(false);
  }, [bookSource, reload, http]);

  useEffect(() => {
    void loadBook();
    // observeGenerationCompletion — reload structure when generation finishes
    return bookSource.onPlaybackPrepared((prep) => {
      if (bookSource.bookId.value && bookSource.bookId.value === prep.bookId) void loadBook();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid, loadBook]);

  // ── Invalidation pipeline (view layer — NavigateFragment parity): the book
  // JSON changed outside this screen (AI Assistant patch, another device) —
  // re-read the structure so the tree shows new/renamed chapters, scenes and
  // units without a manual reload. Matters on desktop where this panel stays
  // mounted; on mobile the remount fetches fresh data anyway.
  useEffect(() => {
    return invalidations.onResourceInvalidated((e) => {
      const currentBook = bookSource.bookId.value;
      if (e.kind !== 'EXTERNAL') return;
      if (!currentBook || e.resource !== invalidations.bookResource(currentBook)) return;
      void loadBook();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bid, loadBook]);

  // ── Auto-expand only the current position's scene, collapse others (NavigateFragment) ──
  useEffect(() => {
    const p = positionSignal.value;
    const posKey = p.chapterId && p.sceneId ? `${p.chapterId}|${p.sceneId}` : null;
    if (posKey != null && posKey !== lastPositionKey.current) {
      lastPositionKey.current = posKey;
      setExpandedScenes(new Set([posKey]));
    }
  }, [positionSignal.value]);

  // ── Unit pictures of the expanded scenes: storyboard image.url (ready) ──
  useEffect(() => {
    if (!queue) return;
    for (const q of queue.items) {
      if (q.kind !== 'scene' || !q.storyboard) continue;
      const key = `${q.gen_chapter_id}|${q.gen_scene_id}`;
      if (!expandedScenes.has(key) || storyboardSeen.current.get(key) === q.storyboard) continue;
      storyboardSeen.current.set(key, q.storyboard);
      const url = q.storyboard;
      void http.getJson<StoryboardResponse>(apiPath(url)).then((sb) => {
        if (storyboardSeen.current.get(key) !== url) return; // superseded by a newer version
        const pics = new Map<string, string>();
        for (const iu of sb.ius ?? []) {
          if (iu.unit_id && iu.image?.state === 'ready' && iu.image.url) pics.set(iu.unit_id, iu.image.url);
        }
        setThumbs((prev) => new Map(prev).set(key, pics));
      }).catch(() => { storyboardSeen.current.delete(key); });
    }
  }, [queue, expandedScenes, http]);

  // ── Build the structure items ──
  useEffect(() => {
    if (!bookData) { setItems([]); return; }
    setItems(buildStructure(bookData, queue, positionSignal.value, expandedScenes, chapterExpanded, i18n.t, thumbs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookData, queue, positionSignal.value, expandedScenes, chapterExpanded, i18n.t, thumbs]);

  // ── Position bar label (server labels) ──
  useEffect(() => {
    setPosLabel(positionCaption(bookData, positionSignal.value, i18n.t));
  }, [positionSignal.value, bookData, i18n.t]);

  // ── Scroll to the active unit after rebuild (scrollToActivePosition) ──
  useEffect(() => {
    if (items.length === 0) return;
    const el = listRef.current?.querySelector('[data-nav-active="true"]');
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [items]);

  // ── Item interactions ──
  const selectUnit = useCallback((item: Extract<NavItem, { kind: 'unit' }>) => {
    // 1:1 with NavigateFragment unit click — seek only when the scene is real
    position.navigateTo({ chapterId: item.chapterId, sceneId: item.sceneId, unitId: item.unitId, unitIndex: item.index });
    if (item.chapterId != null && item.sceneId != null) {
      void seek.seekToPosition(item.chapterId, item.sceneId, item.index, item.unitId);
    }
  }, [position, seek]);

  // Explicit "open in Player" (plan §4.3): select the unit, then switch the
  // workspace to Player. Desktop single-click only selects; double-click or the
  // play button on the active row are the explicit playback actions.
  const openInPlayer = useCallback((item: Extract<NavItem, { kind: 'unit' }>) => {
    selectUnit(item);
    navigation.navigateToPlay();
  }, [selectUnit, navigation]);

  const selectPage = useCallback((item: Extract<NavItem, { kind: 'page' }>) => {
    // A page is a position of its own: the generation pair _pages / page_id.
    position.navigateTo({ chapterId: PAGES_CHAPTER, sceneId: item.pageId, unitId: null, unitIndex: 0 });
    void seek.seekToPosition(PAGES_CHAPTER, item.pageId, 0, null);
  }, [position, seek]);

  const onItemClick = (item: NavItem) => {
    if (item.kind === 'page') {
      selectPage(item);
      if (!isDesktop) navigation.navigateToPlay();
    } else if (item.kind === 'chapter') {
      const id = item.chapterId;
      if (id == null) return;
      setChapterExpanded((prev) => {
        const next = new Map(prev);
        const currentlyExpanded = next.get(id)
          ?? ((items.find((i) => i.kind === 'chapter' && i.chapterId === id) as Extract<NavItem, { kind: 'chapter' }> | undefined)?.expanded ?? false);
        next.set(id, !currentlyExpanded);
        return next;
      });
      // Chapter tap only expands/collapses the chapter — its scenes stay
      // collapsed (only the current-position scene stays expanded); unit
      // buttons appear after tapping a scene (1:1 with NavigateFragment).
    } else if (item.kind === 'scene') {
      const key = item.chapterId != null && item.sceneId != null ? `${item.chapterId}|${item.sceneId}` : null;
      if (key == null) return;
      setExpandedScenes((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
      });
    } else if (item.kind === 'unit') {
      selectUnit(item);
      if (!isDesktop) navigation.navigateToPlay(); // switchToPlayTab()
    }
  };

  const renderItem = (item: NavItem): JSX.Element => {
    if (item.kind === 'chapter') {
      return (
        <button key={item.id} type="button" class="nav-item nav-item--chapter" onClick={() => onItemClick(item)}>
          <span class="nav-item__text">{item.label}</span>
        </button>
      );
    }
    if (item.kind === 'scene') {
      return (
        <button key={item.id} type="button" class={'nav-item nav-item--scene' + (item.state ? ' nav-item--not-ready' : '')} onClick={() => onItemClick(item)}>
          <span class="nav-item__text">{item.label}</span>
          {item.state && <span class="nav-item__state">{item.state}</span>}
        </button>
      );
    }
    if (item.kind === 'page') {
      return (
        <button
          key={item.id}
          type="button"
          data-nav-active={item.isActive ? 'true' : undefined}
          class={'nav-item nav-item--page' + (item.nested ? ' nav-item--page-nested' : '')
            + (item.isActive ? ' nav-item--unit-active' : '') + (item.state ? ' nav-item--not-ready' : '')}
          onClick={() => onItemClick(item)}
        >
          <span class="nav-item__text">{item.label}</span>
          {item.state && <span class="nav-item__state">{item.state}</span>}
        </button>
      );
    }
    return (
      // Row wrapper hosts the explicit desktop "open in Player" action next to
      // the select button (a nested button inside a button would be invalid).
      <div key={item.id} class="nav-unit-row">
        <button
          type="button"
          data-nav-active={item.isActive ? 'true' : undefined}
          class={'nav-item nav-item--unit' + (item.isActive ? ' nav-item--unit-active' : '')}
          onClick={() => onItemClick(item)}
          onDblClick={() => { if (isDesktop) openInPlayer(item); }}
        >
          <UnitThumb imageOff={icons.ImageOff} url={item.imageUrl} />
          <span class="nav-item__text">
            {item.type != null ? `[${item.type}] ` : ''}{item.label}
          </span>
        </button>
        {isDesktop && item.isActive && (
          <button
            type="button"
            class="nav-unit-row__play"
            aria-label={i18n.t('navigate_open_in_player')}
            title={i18n.t('navigate_open_in_player')}
            onClick={() => openInPlayer(item)}
          >
            <icons.Play width={16} height={16} />
          </button>
        )}
      </div>
    );
  };

  return (
    <section class="page nav-page">
      {/* Position bar (include_position_bar) — static, label only (NavigateFragment
          never sets unitCount, so it stays hidden here) */}
      <div class="gen-posbar">
        <span class="gen-posbar__label">{posLabel}</span>
      </div>

      {/* Loading indicator (LinearProgressIndicator) */}
      {loading && <div class="progress nav-progress"><div class="progress__bar" /></div>}

      {/* Empty state */}
      {!bid && !loading && (
        <div class="nav-empty">{i18n.t('navigate_empty')}</div>
      )}
      {bid && !loading && items.length === 0 && (
        <div class="nav-empty">{i18n.t('navigate_empty')}</div>
      )}

      {/* Structure list (RecyclerView) */}
      <div class="nav-list" ref={listRef}>
        {items.map(renderItem)}
      </div>
    </section>
  );
}

// Unit thumbnail — the storyboard image.url (versioned, ready only); a unit
// without a ready picture shows the image-off icon.
function UnitThumb({ imageOff: ImageOff, url }: {
  imageOff: (props: NavigatorIconProps) => JSX.Element;
  url: string | null;
}) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span class="nav-item__thumb">
        <ImageOff width={22} height={22} />
      </span>
    );
  }
  return <img class="nav-item__thumb" src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
