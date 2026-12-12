// Audio tab — the voice and the voice text of the scene.
import type { JSX } from 'preact';
import type { BookScene } from '../../../api/models';
import { FullTextNotice } from '../FullTextNotice';
import { readField, targets } from '../draftFields';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';

export function AudioFields({ form, bookId, chapterId, scene, onChanged }: {
  form: FieldForm;
  bookId: string;
  chapterId: string | null | undefined;
  scene: BookScene;
  /** The voice text was rebuilt: read the book again. */
  onChanged: () => void;
}): JSX.Element | null {
  if (!chapterId || !scene.scene_id) return null;
  const target = targets.scene(chapterId, scene.scene_id);
  return (
    <>
      {['audio.voice', 'audio.full_text'].map((field) => (
        <InputCard key={draftKey(target, field)} form={form} target={target} field={field} server={readField(scene, field)} />
      ))}
      <FullTextNotice key={`full-text:${chapterId}/${scene.scene_id}`} bookId={bookId} chapterId={chapterId} scene={scene} onChanged={onChanged} />
    </>
  );
}
