// Chapter tab — a dedicated chapter-level component. Currently shows the
// chapter id + title; future chapter-level data (passport overrides, other
// chapter parameters) belongs here, NOT in the Scene tab.
import type { JSX } from 'preact';
import { EntityDeleteButton } from '@animastor/web-editor';
import type { BookChapter } from '../../../api/models';
import { editorPorts } from '../../../app/editorAdapters';
import { t } from '../../../app/i18n';
import { RebuildTitleButton } from '../../pages/PageEditor';
import { targets } from '../draftFields';
import type { StructureDeleteTarget } from '../structureTarget';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';
import { readonlyField, sectionLabel } from './parts';

export function ChapterFields({ form, bookId, chapter: ch, onDelete, onChanged }: {
  form: FieldForm;
  bookId: string;
  chapter: BookChapter | undefined;
  onDelete: (target: StructureDeleteTarget) => void;
  /** The title page was rebuilt: read the book again. */
  onChanged: () => void;
}): JSX.Element {
  const out: JSX.Element[] = [];
  const chId = ch?.chapter_id;
  if (chId) {
    out.push(
      <div class="edit-card__head" key="chapter-head">
        <EntityDeleteButton ports={editorPorts} onClick={() => onDelete({ kind: 'chapter', chapterId: chId, sceneId: null, id: chId })} />
        <span class="edit-card__title">{chId}</span>
      </div>
    );
  }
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
  return <>{out}</>;
}
