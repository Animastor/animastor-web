// Adding and deleting the parts of the book: locations, chapters, scenes, units.
// The state of the dialogs (EditorDialogs shows them) and the requests behind.
import { useCallback, useMemo, useRef, useState } from 'preact/hooks';
import { chapterId as genChapterId, sceneId as genSceneId, unitId as genUnitId } from '@animastor/web-editor';
import type { EntityKind, StructureKind, StructureParentOption } from '@animastor/web-editor';
import { deleteJson, getJson, postJson } from '../../../api/client';
import type { BookChapter, BookData, BookUnit } from '../../../api/models';
import { bookId as bookIdSignal, buildId as buildIdSignal } from '../../../state/generateStore';
import { navigateTo, position as positionSignal } from '../../../state/positionStore';
import { assignLook } from '../../heroes/heroApi';
import { targets } from '../draftFields';
import { dropTargets, markBookStale } from '../draftStore';
import { structureTargets } from '../structureTarget';
import type { StructureDeleteTarget } from '../structureTarget';

/** The unit a new one is added after: the position, clamped like the tape does. */
const currentUnitId = (units: BookUnit[] | null | undefined): string | null =>
  units?.[Math.min(positionSignal.value.unitIndex, units.length - 1)]?.id ?? null;

export function useEntityDialogs({ bookData, chapters, refreshBook, applyFreshBook, setErrorText, invalidateDeletedScene, invalidateDeletedChapter }: {
  bookData: BookData | null;
  chapters: BookChapter[];
  refreshBook: () => Promise<void>;
  applyFreshBook: (bookId: string, fresh: BookData) => void;
  setErrorText: (text: string | null) => void;
  /** Of the Player; only the page imports that package (player-contour.guard). */
  invalidateDeletedScene: (chapterId: string, sceneId: string, buildId: string) => void;
  invalidateDeletedChapter: (chapterId: string, sceneIds: string[], buildId: string) => void;
}) {
  // The book as it is now, for what runs after an await or a re-read that came
  // while a dialog was open.
  const book = useRef({ bookData, chapters });
  book.current = { bookData, chapters };

  // Entity Add/Delete (Characters / Locations / Voices tables) — one reusable
  // schema-driven pattern; both dialogs share the busy/error state since only
  // one is open at a time.
  const [entityAddKind, setEntityAddKind] = useState<EntityKind | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: EntityKind; id: string } | null>(null);
  const [entityBusy, setEntityBusy] = useState(false);
  const [entityError, setEntityError] = useState<string | null>(null);

  // Structure Add/Delete (chapters / scenes / units — the editor hierarchy).
  // Reuses the entity busy/error state: only one dialog is open at a time.
  const [structureAddKind, setStructureAddKind] = useState<StructureKind | null>(null);
  // Readonly id preview for the open add dialog (generated client-side, the
  // server keeps it when unique and otherwise regenerates it).
  const [structurePreviewId, setStructurePreviewId] = useState('');
  const [structureDelete, setStructureDelete] = useState<StructureDeleteTarget | null>(null);

  // ── Entity add/delete (Locations; heroes live on the hero card) ──
  // Save/delete go through the dedicated backend endpoints (POST/DELETE
  // /locations); after success the canonical book data is
  // re-fetched so the table updates without a manual page reload. The id stays
  // free-form here — the server transliterates non-canonical input via the
  // existing backend utility (never duplicated on the client).
  const entityCollection = useCallback((kind: EntityKind): string =>
    kind === 'location' ? 'locations' : `${kind}s`, []);

  // VBook 4: the only generic entity left is a location (heroes have their
  // own card — features/heroes).
  const buildCreateBody = useCallback((_kind: EntityKind, values: Record<string, string>): Record<string, unknown> => {
    const body: Record<string, unknown> = {};
    const id = (values.id ?? '').trim();
    const name = (values.name ?? '').trim();
    if (id) body.id = id;
    if (name) body.name = name;
    const desc = (values.description ?? '').trim();
    if (desc) body.description = desc;
    const env: Record<string, string> = {};
    ['time', 'season', 'lighting', 'weather', 'mood', 'atmosphere'].forEach((f) => {
      const v = (values[`environment.${f}`] ?? '').trim();
      if (v) env[f] = v;
    });
    if (Object.keys(env).length > 0) body.environment = env;
    return body;
  }, []);

  const saveEntity = useCallback(async (kind: EntityKind, values: Record<string, string>) => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    setEntityBusy(true);
    setEntityError(null);
    try {
      await postJson(`/book/${encodeURIComponent(bId)}/${entityCollection(kind)}`, buildCreateBody(kind, values));
      setEntityAddKind(null);
      await refreshBook();
    } catch (e) {
      setEntityError((e as Error).message);
    } finally {
      setEntityBusy(false);
    }
  }, [entityCollection, buildCreateBody, refreshBook]);

  const confirmDeleteEntity = useCallback(async () => {
    const target = deleteTarget;
    const bId = bookIdSignal.value;
    if (!target || !bId) return;
    setEntityBusy(true);
    setEntityError(null);
    try {
      await deleteJson(`/book/${encodeURIComponent(bId)}/${entityCollection(target.kind)}/${encodeURIComponent(target.id)}`);
      dropTargets((key) => key === targets.location(target.id));
      setDeleteTarget(null);
      await refreshBook();
    } catch (e) {
      setEntityError((e as Error).message);
    } finally {
      setEntityBusy(false);
    }
  }, [deleteTarget, entityCollection, refreshBook]);

  const entityExistingIds = useMemo(() => {
    const bd = bookData;
    if (!bd) return new Set<string>();
    return new Set(Object.keys(bd.locations ?? {}));
  }, [bookData, entityAddKind]);

  // ── Structure add/delete (chapters / scenes / units) ──
  // POST/DELETE through the dedicated endpoints; after success the canonical book
  // is re-fetched and the shared position is re-anchored, so the position
  // observer reloads the editor onto the new/nearest element. The ids come from
  // the server (the readonly dialog preview is used verbatim when unique). New
  // chapters/scenes are seeded with one unit by the backend — the editor is
  // always anchored on a valid chapter+scene+unit position.

  const openStructureAdd = useCallback((kind: StructureKind) => {
    setEntityError(null);
    setStructurePreviewId(kind === 'chapter' ? genChapterId() : kind === 'scene' ? genSceneId() : genUnitId());
    setStructureAddKind(kind);
  }, []);

  const structureChapters = useMemo<StructureParentOption[]>(() =>
    (bookData?.chapters ?? []).map((c, i) => ({
      id: c.chapter_id ?? '',
      label: c.display_label?.trim() || c.title?.trim() || (c.chapter_id ?? `ch-${i}`),
    })), [bookData]);

  const structureScenes = useMemo<StructureParentOption[]>(() =>
    (bookData?.chapters ?? []).flatMap((c) =>
      (c.scenes ?? []).map((s) => ({
        chapterId: c.chapter_id ?? '',
        id: s.scene_id ?? '',
        label: s.scene_title?.trim() ? s.scene_title.trim() : (s.scene_id ?? ''),
      }))), [bookData]);

  const saveStructure = useCallback(async (kind: StructureKind, values: { chapterId: string | null; sceneId: string | null; title: string }) => {
    const bId = bookIdSignal.value;
    if (!bId) return;
    setEntityBusy(true);
    setEntityError(null);
    try {
      const here = positionSignal.value;
      let position: { chapterId: string; sceneId: string; unitId: string; unitIndex: number } | null = null;
      if (kind === 'chapter') {
        const res = await postJson<{ chapter_id: string; scene_id: string; unit_id: string }>(`/book/${encodeURIComponent(bId)}/chapters`, {
          id: structurePreviewId,
          title: values.title,
          after_chapter_id: positionSignal.value.chapterId ?? null,
        });
        position = { chapterId: res.chapter_id, sceneId: res.scene_id, unitId: res.unit_id, unitIndex: 0 };
      } else if (kind === 'scene') {
        const res = await postJson<{ scene_id: string; unit_id: string }>(`/book/${encodeURIComponent(bId)}/chapters/${encodeURIComponent(values.chapterId ?? '')}/scenes`, {
          id: structurePreviewId,
          title: values.title,
          // Right after the current scene (§5); in another chapter — at the end.
          ...(values.chapterId === here.chapterId && here.sceneId ? { after_scene_id: here.sceneId } : {}),
        });
        position = { chapterId: values.chapterId ?? '', sceneId: res.scene_id, unitId: res.unit_id, unitIndex: 0 };
      } else {
        const owner = (bookData?.chapters ?? []).find((c) => (c.scenes ?? []).some((s) => s.scene_id === values.sceneId));
        const chosenChapter = owner?.chapter_id ?? here.chapterId ?? '';
        const after = values.sceneId === here.sceneId ? currentUnitId(owner?.scenes?.find((s) => s.scene_id === values.sceneId)?.units) : null;
        const res = await postJson<{ unit_id: string; unit_index: number }>(`/book/${encodeURIComponent(bId)}/chapters/${encodeURIComponent(chosenChapter)}/scenes/${encodeURIComponent(values.sceneId ?? '')}/units`, {
          id: structurePreviewId,
          ...(after ? { after_unit_id: after } : {}),
        });
        position = { chapterId: chosenChapter, sceneId: values.sceneId ?? '', unitId: res.unit_id, unitIndex: res.unit_index };
      }
      setStructureAddKind(null);
      markBookStale(); // the rev of the scene grew
      const fresh = await getJson<BookData>(`/book/${encodeURIComponent(bId)}`);
      applyFreshBook(bId, fresh);
      if (position) {
        navigateTo({
          chapterId: position.chapterId || null,
          sceneId: position.sceneId || null,
          unitId: position.unitId || null,
          chunkId: null,
          unitIndex: position.unitIndex,
        });
      }
    } catch (e) {
      setEntityError((e as Error).message);
    } finally {
      setEntityBusy(false);
    }
  }, [structurePreviewId, bookData, applyFreshBook]);

  const confirmDeleteStructure = useCallback(async () => {
    const target = structureDelete;
    const bId = bookIdSignal.value;
    if (!target || !bId) return;
    setEntityBusy(true);
    setEntityError(null);
    try {
      const scId = target.sceneId ?? '';
      const path = target.kind === 'chapter'
        ? `/book/${encodeURIComponent(bId)}/chapters/${encodeURIComponent(target.id)}`
        : target.kind === 'scene'
          ? `/book/${encodeURIComponent(bId)}/chapters/${encodeURIComponent(target.chapterId)}/scenes/${encodeURIComponent(target.id)}`
          : `/book/${encodeURIComponent(bId)}/chapters/${encodeURIComponent(target.chapterId)}/scenes/${encodeURIComponent(scId)}/units/${encodeURIComponent(target.id)}`;
      await deleteJson(path);
      // What the book holds NOW: the dialog may have been open for long (bug 7).
      const before = book.current;
      dropTargets(structureTargets(before.chapters, target));
      setStructureDelete(null);
      // ── Cache invalidation (Local Cache Invalidation, §4-6) ──
      // Invalidate media cache + player queue for the deleted entity
      // BEFORE re-fetching fresh book data. The server is now the
      // source of truth — local cache must not resurrect deleted entities.
      const bld = buildIdSignal.value;
      if (target.kind === 'chapter') {
        // Collect all scene IDs in this chapter from the CURRENT book data
        // (before the fresh fetch replaces it)
        const ch = before.chapters.find((c) => c.chapter_id === target.id);
        const sceneIds = (ch?.scenes ?? []).map((s) => s.scene_id ?? '').filter(Boolean);
        invalidateDeletedChapter(target.id, sceneIds, bld);
      } else if (target.kind === 'scene') {
        invalidateDeletedScene(target.chapterId, target.id, bld);
      } else {
        // Unit delete: invalidate the parent scene's media cache
        // (the scene still exists, but its cached blobs may reference the unit)
        invalidateDeletedScene(target.chapterId, target.sceneId ?? '', bld);
      }
      markBookStale(); // the rev of the scene grew
      const fresh = await getJson<BookData>(`/book/${encodeURIComponent(bId)}`);
      applyFreshBook(bId, fresh);
      // Re-anchor the position to the neighbour: what now stands where the deleted
      // element stood, or the last one.
      const chs = fresh.chapters ?? [];
      if (chs.length > 0) {
        const here = positionSignal.value;
        const near = <T,>(list: T[], idOf: (item: T) => string | undefined, id: string | null, old: T[]): number => {
          const at = list.findIndex((x) => idOf(x) === id);
          return at >= 0 ? at : Math.max(0, Math.min(old.findIndex((x) => idOf(x) === id), list.length - 1));
        };
        const ch = chs[near(chs, (c) => c.chapter_id ?? undefined, here.chapterId, before.chapters)];
        const sameChapter = ch.chapter_id === here.chapterId;
        const oldScenes = sameChapter ? before.chapters.find((c) => c.chapter_id === ch.chapter_id)?.scenes ?? [] : [];
        const sc = ch.scenes?.[near(ch.scenes ?? [], (s) => s.scene_id ?? undefined, here.sceneId, oldScenes)];
        const units = sc?.units ?? [];
        const unitIndex = sc?.scene_id === here.sceneId ? Math.max(0, Math.min(here.unitIndex, units.length - 1)) : 0;
        navigateTo({
          chapterId: ch.chapter_id ?? null,
          sceneId: sc?.scene_id ?? null,
          unitId: units[unitIndex]?.id ?? null,
          chunkId: null,
          unitIndex,
        });
      }
    } catch (e) {
      setEntityError((e as Error).message);
    } finally {
      setEntityBusy(false);
    }
  }, [structureDelete, applyFreshBook]);

  const askAddEntity = (kind: EntityKind): void => { setEntityError(null); setEntityAddKind(kind); };
  const askDeleteEntity = (kind: EntityKind, id: string): void => { setEntityError(null); setDeleteTarget({ kind, id }); };
  const askDeleteStructure = (target: StructureDeleteTarget): void => { setEntityError(null); setStructureDelete(target); };
  /** Closes whichever dialog is open; not while its request is running. */
  const closeDialog = (): void => {
    if (entityBusy) return;
    setEntityAddKind(null);
    setDeleteTarget(null);
    setStructureAddKind(null);
    setStructureDelete(null);
    setEntityError(null);
  };

  // Not a dialog, but the same busy flag: the look of a hero in the scene.
  const assignSceneLook = (chapterId: string, sceneId: string, heroId: string, lookId: string | null): void => {
    setEntityBusy(true);
    setErrorText(null);
    void assignLook(bookIdSignal.value, heroId, lookId, { chapters: [], scenes: [{ chapter_id: chapterId, scene_id: sceneId }] })
      .then(() => refreshBook())
      .catch((err) => setErrorText((err as Error).message))
      .finally(() => setEntityBusy(false));
  };

  return {
    entityAddKind, deleteTarget, structureAddKind, structurePreviewId, structureDelete, entityBusy, entityError,
    entityExistingIds, structureChapters, structureScenes,
    askAddEntity, askDeleteEntity, openStructureAdd, askDeleteStructure, closeDialog,
    saveEntity, confirmDeleteEntity, saveStructure, confirmDeleteStructure, assignSceneLook,
  };
}
