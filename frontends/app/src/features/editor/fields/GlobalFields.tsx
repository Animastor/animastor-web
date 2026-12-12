// Global tab («Книга») — book metadata, the cover, the world, the narrator.
import type { JSX } from 'preact';
import type { BookData } from '../../../api/models';
import { t } from '../../../app/i18n';
import { CoverControls } from '../../pages/PageEditor';
import { targets } from '../draftFields';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';
import { readonlyField, sectionLabel } from './parts';

export function GlobalFields({ form, bookId, bookData, onChanged, onOpenCover }: {
  form: FieldForm;
  bookId: string;
  bookData: BookData | null;
  /** The cover was added or deleted: read the book again. */
  onChanged: () => void;
  onOpenCover: (pageId: string) => void;
}): JSX.Element {
  const manifest = bookData?.manifest;
  const bookMeta = bookData?.book;
  const bible = bookData?.bible;
  const field = (key: string, server: string): JSX.Element =>
    <InputCard key={draftKey(targets.book, key)} form={form} target={targets.book} field={key} server={server} />;
  const out: JSX.Element[] = [];
  out.push(sectionLabel(t('field_book_id')));
  if (manifest) {
    out.push(readonlyField(t('field_book_id'), manifest.book_id ?? '—'));
    out.push(readonlyField(t('field_vbook_version'), manifest.vbook_version ?? '—'));
    out.push(readonlyField(t('field_created_at'), manifest.created_at ?? '—'));
  } else {
    out.push(readonlyField(t('field_book_id'), bookMeta?.book_id ?? '—'));
  }
  out.push(sectionLabel(t('edit_tabs_global_book')));
  out.push(
    field('title', bookMeta?.title ?? ''),
    field('author', bookMeta?.author ?? ''),
    field('language', bookMeta?.language ?? ''),
  );
  // VBook 5: the cover is a page — add (title, author) / delete with a confirmation
  out.push(sectionLabel(t('cover_section')));
  out.push(
    <CoverControls key="cover-controls" bookId={bookId} cover={bookMeta?.cover ?? null}
      defaultTitle={bookMeta?.title ?? ''} defaultAuthor={bookMeta?.author ?? ''}
      onChanged={onChanged} onOpenCover={onOpenCover} />
  );
  out.push(sectionLabel(t('edit_tabs_global_world')));
  out.push(
    field('country', bible?.country ?? ''),
    field('epoch', bible?.epoch ?? ''),
    field('render_style', bible?.render_rules?.style ?? ''),
    field('lighting_default', bible?.render_rules?.lighting_default ?? ''),
  );
  out.push(sectionLabel(t('edit_section_audio')));
  out.push(field('narration_voice', bookMeta?.defaults?.narration_voice ?? ''));
  return <>{out}</>;
}
