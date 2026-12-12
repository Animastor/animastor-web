// Page panel — stands where the property tabs are for a scene unit: the buttons
// of the whole book, the fields of the page and, on a cover / chapter title, its
// own commands.
import type { JSX } from 'preact';
import type { BookData, BookPage } from '../../../api/models';
import { t } from '../../../app/i18n';
import { BookScreenButtons } from '../BookScreenLayer';
import { CoverControls, PageEditor, RebuildTitleButton } from '../../pages/PageEditor';

export function PagePanel({ bookId, bookData, page, loading, ownerChapterId, onChanged }: {
  bookId: string;
  bookData: BookData | null;
  /** null — the book has no such page (or it is not read yet). */
  page: BookPage | null;
  loading: boolean;
  /** The chapter a title page belongs to. */
  ownerChapterId: string | null;
  onChanged: () => void;
}): JSX.Element {
  if (!page) return loading ? <div class="progress"><div class="progress__bar" /></div> : <div class="edit-empty-inline">{t('navigate_no_position')}</div>;
  return (
    <>
      <BookScreenButtons />
      <PageEditor key={page.page_id} page={page} />
      {page.kind === 'cover' && (
        <CoverControls bookId={bookId} cover={page} defaultTitle={bookData?.book?.title ?? ''} defaultAuthor={bookData?.book?.author ?? ''} onChanged={onChanged} />
      )}
      {page.kind === 'chapter_title' && ownerChapterId && (
        <RebuildTitleButton key={ownerChapterId} bookId={bookId} chapterId={ownerChapterId} onChanged={onChanged} />
      )}
    </>
  );
}
