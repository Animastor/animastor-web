// VBook 5 — editor of the book's pages (VBOOK_V5_API.md §3):
//  - PageEditor: one page (cover, part title, epigraph, chapter title) — text,
//    narration text, voice, style, image prompt, hold_seconds, «без озвучки»
//    (audio: null); the fields live in the editor draft and are saved by its
//    one «Сохранить» (features/editor/draftSave);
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
import { ConflictNote } from '../editor/DraftControls';
import { pageToFields, targets } from '../editor/draftFields';
import { countTargets, dropTargets, formOf, setField } from '../editor/draftStore';
import { pageDraftOf, pageErrorText } from './pageFields';
import type { PageDraft } from './pageFields';

export function PageEditor({ page }: { page: BookPage }) {
  const target = targets.page(page.page_id);
  const server = pageToFields(pageDraftOf(page));
  const d = formOf(target, server);
  const noAudio = d.noAudio === '1';
  const set = (field: keyof PageDraft, value: string) => setField(target, field, value, server[field]);

  const area = (label: string, field: keyof PageDraft, rows = 3, disabled = false) => (
    <div class="edit-field">
      <label class="edit-field__label">{label}</label>
      <textarea class="edit-field__input edit-field__input--area" data-draft-key={`${target}|${field}`} rows={rows} value={d[field]} disabled={disabled}
        onInput={(e) => set(field, (e.target as HTMLTextAreaElement).value)} />
      <ConflictNote target={target} field={field} />
    </div>
  );
  const input = (label: string, field: keyof PageDraft, extra: Record<string, string> = {}, disabled = false) => (
    <div class="edit-field">
      <label class="edit-field__label">{label}</label>
      <input class="edit-field__input" type="text" data-draft-key={`${target}|${field}`} value={d[field]} disabled={disabled} {...extra}
        onInput={(e) => set(field, (e.target as HTMLInputElement).value)} />
      <ConflictNote target={target} field={field} />
    </div>
  );

  return (
    <div class="edit-card page-editor" data-page-id={page.page_id}>
      <div class="edit-card__head"><span class="edit-card__title">{page.display_label ?? page.page_id}</span></div>
      {area(t('page_field_text'), 'text', 4)}
      <label class="page-editor__check">
        <input type="checkbox" data-draft-key={`${target}|noAudio`} checked={noAudio} onChange={(e) => set('noAudio', (e.target as HTMLInputElement).checked ? '1' : '')} />
        {t('page_no_audio')}
      </label>
      <ConflictNote target={target} field="noAudio" />
      {area(t('page_field_audio_text'), 'audioText', 3, noAudio)}
      {input(t('page_field_voice'), 'voice', { placeholder: 'narrator' }, noAudio)}
      {input(t('page_field_style'), 'style')}
      {area(t('page_field_prompt'), 'prompt', 4)}
      {input(t('page_field_hold'), 'hold', { inputmode: 'decimal', placeholder: '5' })}
      <div class="page-editor__hint">{t('page_hold_hint')}</div>
    </div>
  );
}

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
      {notice && <div class="page-editor__notice" aria-live="polite">{notice}</div>}
      {confirm && (
        <ConfirmDialog title={t('title_page_rebuild')} message={t('title_page_rebuild_confirm')} confirmText={t('title_page_rebuild')}
          busy={busy} error={error} onConfirm={() => void run()} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}
