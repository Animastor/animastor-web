// Scene tab — the fields of the scene, the looks of its participants and the
// «passport in this scene» blocks.
import type { JSX } from 'preact';
import { EntityDeleteButton } from '@animastor/web-editor';
import type { BookChapter, BookData, BookScene } from '../../../api/models';
import { editorPorts } from '../../../app/editorAdapters';
import { t } from '../../../app/i18n';
import { BookProblems } from '../../heroes/BookProblems';
import { SceneLookPatch } from '../SceneLookPatch';
import { readField, targets } from '../draftFields';
import { fieldValue } from '../draftStore';
import type { StructureDeleteTarget } from '../structureTarget';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';
import { SceneLooks } from './SceneLooks';
import type { AssignSceneLook } from './SceneLooks';
import { readonlyField, sectionLabel } from './parts';

// «Не более N — участники сцены» of the look blocks; null — no participants.
const lookPatchLimit = (sc: BookScene, target: string): number | null => {
  const raw = fieldValue(target, 'participants', readField(sc, 'participants')).trim();
  return raw ? raw.split(',').filter((x) => x.trim() !== '').length : null;
};

export function SceneFields({ form, bookData, chapter, scene: sc, looksBusy, onAssignLook, onDelete, onOpenScene }: {
  form: FieldForm;
  bookData: BookData | null;
  chapter: BookChapter | undefined;
  scene: BookScene;
  looksBusy: boolean;
  onAssignLook: AssignSceneLook;
  onDelete: (target: StructureDeleteTarget) => void;
  onOpenScene: (chapterId: string, sceneId: string | null) => void;
}): JSX.Element {
  const out: JSX.Element[] = [];
  const scId = sc.scene_id;
  const chId = chapter?.chapter_id;
  const sceneLinkLabel = (chapterId: string, sceneId: string): string => {
    const ch = (bookData?.chapters ?? []).find((c) => c.chapter_id === chapterId);
    const linked = ch?.scenes?.find((s) => s.scene_id === sceneId);
    const chName = ch?.display_label || ch?.title || chapterId;
    return `${chName} · ${linked?.scene_title || sceneId}`;
  };
  if (scId && chId) {
    out.push(
      <div class="edit-card__head" key="scene-head">
        <EntityDeleteButton ports={editorPorts} onClick={() => onDelete({ kind: 'scene', chapterId: chId, sceneId: scId, id: scId })} />
        <span class="edit-card__title">{scId}</span>
      </div>
    );
  }
  // unknown_participant (owner 18.11): the book's problem list with links to its scenes
  out.push(
    <BookProblems key="book-problems" issues={bookData?.hero_issues} currentChapterId={chId} currentSceneId={scId}
      sceneLabel={sceneLinkLabel} onOpenScene={(c, s) => onOpenScene(c, s)} />
  );
  out.push(sectionLabel(t('edit_section_scene_general')));
  out.push(readonlyField('scene_id', sc.scene_id ?? '—'));
  if (!scId || !chId) return <>{out}</>;
  const target = targets.scene(chId, scId);
  const field = (key: string): JSX.Element =>
    <InputCard key={draftKey(target, key)} form={form} target={target} field={key} server={readField(sc, key)} />;
  out.push(...['scene_title', 'type', 'style'].map(field));
  out.push(sectionLabel(t('edit_section_scene_characters')));
  out.push(field('participants'));
  out.push(<SceneLooks key="scene-looks" heroes={bookData?.heroes} chapter={chapter} scene={sc} busy={looksBusy} onAssign={onAssignLook} />);
  out.push(<SceneLookPatch key={`look-patch:${target}`} target={target} scene={sc} limit={lookPatchLimit(sc, target)} />);
  out.push(sectionLabel(t('edit_section_scene_location')));
  out.push(...['location.id', 'env.time', 'env.lighting', 'env.weather', 'env.mood', 'env.atmosphere', 'env.country', 'env.epoch'].map(field));
  return <>{out}</>;
}
