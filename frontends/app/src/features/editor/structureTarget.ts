// A chapter / scene / unit about to be deleted, and the draft that goes with it.
import type { StructureKind } from '@animastor/web-editor';
import type { BookChapter } from '../../api/models';
import { parseTarget, targets } from './draftFields';

export interface StructureDeleteTarget {
  kind: StructureKind;
  chapterId: string;
  sceneId: string | null;
  id: string;
}

/** The draft targets that go together with a deleted chapter / scene / unit. */
export function structureTargets(chapters: readonly BookChapter[], target: StructureDeleteTarget): (key: string) => boolean {
  const titlePage = target.kind === 'chapter' ? chapters.find((c) => c.chapter_id === target.id)?.title_page?.page_id : null;
  return (key: string): boolean => {
    const p = parseTarget(key);
    if (titlePage && key === targets.page(titlePage)) return true;
    if (p.chapterId !== target.chapterId) return false;
    if (target.kind === 'chapter') return true;
    if (p.sceneId !== target.sceneId) return false;
    return target.kind === 'scene' || p.unitId === target.id;
  };
}
