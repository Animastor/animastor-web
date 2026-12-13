// «Глава» — the fields of the chapter, its title page, and adding / deleting a
// chapter (П8). Chapter-level data belongs here, NOT in «Сцена».
import type { JSX } from 'preact';
import type { BookChapter } from '../../../api/models';
import { t } from '../../../app/i18n';
import { RebuildTitleButton } from '../../pages/PageCommands';
import { targets } from '../draftFields';
import type { StructureDeleteTarget } from '../structureTarget';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';
import { readonlyField, sectionLabel } from './parts';

export function ChapterFields({ form, bookId, chapter: ch, onlyChapter, onAdd, onDelete, onChanged }: {
  form: FieldForm;
  bookId: string;
  chapter: BookChapter | undefined;
  /** The last chapter of a book cannot be deleted (the server answers 400). */
  onlyChapter: boolean;
  onAdd: () => void;
  onDelete: (target: StructureDeleteTarget) => void;
  /** The title page was rebuilt: read the book again. */
  onChanged: () => void;
}): JSX.Element {
  const out: JSX.Element[] = [];
  const chId = ch?.chapter_id;
  out.push(sectionLabel(t('edit_section_chapter_general')));
  out.push(readonlyField('chapter_id', ch?.chapter_id ?? '—'));
  // VBook 5: the chapter name is `title` (sent as `title`)
  if (chId) {
    const target = targets.chapter(chId);
    out.push(<InputCard key={draftKey(target, 'title')} form={form} target={target} field="title" server={ch?.title ?? ''} />);
  }
  if (ch?.display_label) out.push(readonlyField(t('page_editor_title'), ch.display_label));
  // The title page is rebuilt only by this explicit action (VBOOK_V5_API.md §3).
  if (chId && ch?.title_page) {
    out.push(<RebuildTitleButton key="rebuild-title" bookId={bookId} chapterId={chId} onChanged={onChanged} />);
  }
  out.push(
    <div class="edit-structure" key="structure">
      <button type="button" class="btn btn--outlined" data-action="add-chapter" onClick={onAdd}>{t('structure_add_chapter')}</button>
      {chId && (
        <button type="button" class="btn btn--outlined btn--danger" data-action="delete-chapter" disabled={onlyChapter}
          onClick={() => onDelete({ kind: 'chapter', chapterId: chId, sceneId: null, id: chId })}>{t('structure_remove_chapter')}</button>
      )}
    </div>
  );
  return <>{out}</>;
}
