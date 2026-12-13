// VBook 5 — commands of the book's pages (VBOOK_V5_API.md §3); their fields are
// in the quick block (features/editor/quick):
//  - CoverControls: «Добавить обложку» (title, author) / «Удалить обложку»
//    with a confirmation; an incomplete cleanup is reported;
//  - RebuildTitleButton: «Пересобрать титул» of a chapter, with a confirmation
//    (the title page is never rebuilt implicitly — решение of §3).
// Thin client: what becomes stale, the labels and the page text after a
// rebuild all come from the server; the client only sends fields.
import { useState } from 'preact/hooks';
import type { BookPage } from '../../api/models';
import { addCover, deleteCover, rebuildTitlePage } from '../../api/vbookApi';
import { t, tf } from '../../app/i18n';
import { targets } from '../editor/draftFields';
import { countTargets, dropTargets } from '../editor/draftStore';
import { pageErrorText } from './pageFields';

/** A confirmation dialog (destructive or explicit actions). */
export function ConfirmDialog(props: {
  title: string; message: string; confirmText: string; busy: boolean; error: string | null;
  onConfirm: () => void; onClose: () => void;
}) {
  return (
    <div class="modal-backdrop" role="presentation" onClick={() => { if (!props.busy) props.onClose(); }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={props.title} onClick={(e) => e.stopPropagation()}>
        <div class="modal__title">{props.title}</div>
        <div class="modal__body">
          <p class="modal__notice">{props.message}</p>
          {props.error && <div class="edit-error" role="alert">{props.error}</div>}
        </div>
        <div class="modal__footer">
          <button type="button" class="btn btn--outlined" disabled={props.busy} onClick={props.onClose}>{t('dialog_cancel')}</button>
          <button type="button" class="btn" disabled={props.busy} onClick={props.onConfirm}>{props.confirmText}</button>
        </div>
      </div>
    </div>
  );
}

/** «Добавить обложку» / «Удалить обложку» (book level). */
export function CoverControls(props: {
  bookId: string; cover: BookPage | null; defaultTitle: string; defaultAuthor: string;
  onChanged: () => void;
  /** Absent on the cover's own panel: there is nowhere to go. */
  onOpenCover?: (pageId: string) => void;
}) {
  const { bookId, cover, onChanged } = props;
  const [title, setTitle] = useState(props.defaultTitle);
  const [author, setAuthor] = useState(props.defaultAuthor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [cleanupNote, setCleanupNote] = useState<string | null>(null);

  const add = async () => {
    if (!title.trim()) { setError(t('cover_title_required')); return; }
    setBusy(true); setError(null); setCleanupNote(null);
    try {
      const res = await addCover(bookId, title.trim(), author.trim() || undefined);
      onChanged();
      props.onOpenCover?.(res.page.page_id);
    } catch (e) {
      setError((e as { code?: string }).code === 'cover_exists' ? t('cover_exists') : pageErrorText(e));
    } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true); setError(null);
    try {
      const res = await deleteCover(bookId);
      if (cover) dropTargets((key) => key === targets.page(cover.page_id));
      setConfirm(false);
      const failed = res.cleanup?.failed_steps ?? [];
      setCleanupNote(res.cleanup && !res.cleanup.complete ? tf('cover_cleanup_incomplete', failed.join(', ') || '—') : null);
      onChanged();
    } catch (e) {
      setError(pageErrorText(e));
    } finally { setBusy(false); }
  };

  const unsaved = cover ? countTargets((key) => key === targets.page(cover.page_id)) : 0;
  return (
    <div class="edit-card cover-controls">
      {cover ? (
        <div class="cover-controls__row">
          {props.onOpenCover && <button type="button" class="btn btn--outlined" onClick={() => props.onOpenCover?.(cover.page_id)}>{t('cover_open')}</button>}
          <button type="button" class="btn btn--outlined btn--danger" disabled={busy} onClick={() => { setError(null); setConfirm(true); }}>{t('cover_delete')}</button>
        </div>
      ) : (
        <>
          <div class="edit-field">
            <label class="edit-field__label">{t('cover_field_title')}</label>
            <input class="edit-field__input" type="text" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          </div>
          <div class="edit-field">
            <label class="edit-field__label">{t('cover_field_author')}</label>
            <input class="edit-field__input" type="text" value={author} onInput={(e) => setAuthor((e.target as HTMLInputElement).value)} />
          </div>
          <button type="button" class="btn" disabled={busy} onClick={() => void add()}>{t('cover_add')}</button>
        </>
      )}
      {!confirm && error && <div class="edit-error" role="alert">{error}</div>}
      {cleanupNote && <div class="edit-error" role="status">{cleanupNote}</div>}
      {confirm && (
        <ConfirmDialog title={t('cover_delete')} message={t('cover_delete_confirm') + (unsaved > 0 ? ` ${tf('draft_delete_warning', unsaved)}` : '')} confirmText={t('cover_delete')}
          busy={busy} error={error} onConfirm={() => void remove()} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}

/** «Пересобрать титул» of a chapter — only by this explicit action (§3). */
export function RebuildTitleButton(props: { bookId: string; chapterId: string; onChanged: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const res = await rebuildTitlePage(props.bookId, props.chapterId);
      setConfirm(false);
      setNotice(res.dirty_scenes > 0 ? tf('page_saved_dirty', res.dirty_scenes) : t('title_page_rebuilt'));
      props.onChanged();
    } catch (e) {
      setError((e as { code?: string }).code === 'no_title_page' ? t('title_page_none') : pageErrorText(e));
    } finally { setBusy(false); }
  };
  return (
    <div class="rebuild-title">
      <button type="button" class="btn btn--outlined" disabled={busy} onClick={() => { setError(null); setNotice(null); setConfirm(true); }}>{t('title_page_rebuild')}</button>
      {notice && <div class="rebuild-title__notice" aria-live="polite">{notice}</div>}
      {confirm && (
        <ConfirmDialog title={t('title_page_rebuild')} message={t('title_page_rebuild_confirm')} confirmText={t('title_page_rebuild')}
          busy={busy} error={error} onConfirm={() => void run()} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}
