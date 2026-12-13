// What a button of the «кадр» group opens (EDITOR_LAYOUT_V2.md §3.1): the same
// fields in the bottom sheet of the phone and in the inspector of the desktop.
import type { JSX } from 'preact';
import type { BookChapter, BookData, BookScene, SceneTiming } from '../../api/models';
import { AudioFields } from './fields/AudioFields';
import { ChapterFields } from './fields/ChapterFields';
import type { FieldForm } from './fields/InputCard';
import { SceneFields } from './fields/SceneFields';
import { UnitFields } from './fields/UnitFields';
import type { FrameId } from './frames';
import type { useEntityDialogs } from './hooks/useEntityDialogs';

export function FramePanel({ frame, form, bookId, bookData, chapter, scene, unitIndex, timings, dialogs, onChanged, onOpenScene }: {
  frame: FrameId;
  form: FieldForm;
  bookId: string;
  bookData: BookData | null;
  chapter: BookChapter;
  scene: BookScene;
  unitIndex: number;
  timings: SceneTiming | null;
  dialogs: ReturnType<typeof useEntityDialogs>;
  /** The server changed the book itself (a title page, the voice text): read it again. */
  onChanged: () => void;
  onOpenScene: (chapterId: string, sceneId: string | null) => void;
}): JSX.Element {
  switch (frame) {
    case 'chapter': return (
      <ChapterFields form={form} bookId={bookId} chapter={chapter} onlyChapter={(bookData?.chapters ?? []).length < 2}
        onAdd={() => dialogs.openStructureAdd('chapter')} onDelete={dialogs.askDeleteStructure} onChanged={onChanged} />
    );
    case 'scene': return (
      <SceneFields form={form} bookData={bookData} chapter={chapter} scene={scene} looksBusy={dialogs.entityBusy}
        onAssignLook={dialogs.assignSceneLook} onOpenScene={onOpenScene} />
    );
    case 'audio': return (
      <AudioFields form={form} bookId={bookId} chapterId={chapter.chapter_id} scene={scene} onChanged={onChanged} />
    );
    default: return (
      <UnitFields form={form} bookId={bookId} chapterId={chapter.chapter_id} scene={scene}
        unitIndex={unitIndex} timings={timings} onChanged={onChanged} />
    );
  }
}
