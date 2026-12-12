// VBook 5 — editor of the book's pages (VBOOK_V5_API.md §3):
//  - PageEditor: one page (cover, part title, epigraph, chapter title) — text,
//    narration text, voice, style, image prompt, hold_seconds, «без озвучки»
//    (audio: null) → PATCH /book/:id/pages/:pageId {fields};
//  - CoverControls: «Добавить обложку» (title, author) / «Удалить обложку»
//    with a confirmation; an incomplete cleanup is reported;
//  - RebuildTitleButton: «Пересобрать титул» of a chapter, with a confirmation
//    (the title page is never rebuilt implicitly — решение of §3).
// Thin client: what becomes stale, the labels and the page text after a
// rebuild all come from the server; the client only sends fields.
import type { MutableRef } from 'preact/hooks';
import { useEffect, useState } from 'preact/hooks';
import type { BookPage } from '../../api/models';
import type { PageFields } from '../../api/vbookApi';
import { addCover, deleteCover, patchPage, rebuildTitlePage } from '../../api/vbookApi';
import { t, tf } from '../../app/i18n';

/** The human text of a failed request: the server's `message`, else the code. */
function errorOf(e: unknown): string {
  const err = e as { code?: string; message?: string; body?: { message?: string; field?: string } };
  if (err?.code === 'invalid_page_field') return tf('page_invalid_field', err.body?.field ?? '', err.body?.message ?? err.message ?? '');
  return err?.body?.message || err?.message || String(e);
}

interface Draft {
  text: string;
  audioText: string;
  voice: string;
  style: string;
  prompt: string;
  hold: string;
  noAudio: boolean;
}

function draftOf(p: BookPage): Draft {
  return {
    text: p.text ?? '',
    audioText: p.audio?.text ?? '',
    voice: p.audio?.voice ?? '',
    style: p.style ?? '',
    prompt: p.image?.prompt ?? '',
    hold: p.hold_seconds == null ? '' : String(p.hold_seconds),
    noAudio: p.audio == null,
  };
}

/** Only the changed fields (the server re-derives what it must). Exported for tests. */
export function pageFieldsDiff(before: BookPage, d: Draft): PageFields | { error: 'hold' } {
  const was = draftOf(before);
  const f: PageFields = {};
  if (d.text !== was.text) f.text = d.text;
  if (d.style !== was.style) f.style = d.style;
  if (d.prompt !== was.prompt) f['image.prompt'] = d.prompt;
  if (d.hold !== was.hold) {
    const v = d.hold.trim();
    if (v === '') f.hold_seconds = null;
    else {
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n <= 0 || n > 600) return { error: 'hold' };
      f.hold_seconds = n;
    }
  }
  if (d.noAudio && !was.noAudio) {
    f.audio = null;
  } else if (!d.noAudio) {
    // «без озвучки» switched off: the narration text brings the audio back
    if (was.noAudio || d.audioText !== was.audioText) f['audio.text'] = d.audioText;
    if (d.voice !== was.voice && d.voice.trim() !== '') f['audio.voice'] = d.voice;
  }
  return f;
}

export function PageEditor(props: {
  bookId: string; page: BookPage; onChanged: () => void;
  /** Reports unsaved edits to the host (the editor asks before leaving them). */
  onDirty?: (dirty: boolean) => void;
  /** The host's handle on Save (Ctrl+S, «Сохранить и перейти»); resolves false when not saved. */
  saveRef?: MutableRef<(() => Promise<boolean>) | null>;
}) {
  const { bookId, page, onChanged } = props;
  const [d, setD] = useState<Draft>(() => draftOf(page));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A new page or a CHANGED server copy resets the draft; re-reading the same
  // book (a finished generation, a reload) must not eat what is being typed.
  const version = JSON.stringify(page);
  useEffect(() => { setD(draftOf(page)); setError(null); }, [version]);

  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setNotice(null); };

  const { onDirty, saveRef } = props;
  const dirty = Object.keys(pageFieldsDiff(page, d)).length > 0;
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => { onDirty?.(false); }, [onDirty]);

  const save = async (): Promise<boolean> => {
    const diff = pageFieldsDiff(page, d);
    if ('error' in diff) { setError(t('page_hold_invalid')); return false; }
    if (Object.keys(diff).length === 0) { setNotice(t('edit_saved')); return true; }
    setBusy(true);
    setError(null);
    try {
      const res = await patchPage(bookId, page.page_id, diff);
      setNotice(res.dirty_scenes > 0 ? tf('page_saved_dirty', res.dirty_scenes) : t('edit_saved'));
      onChanged();
      return true;
    } catch (e) {
      setError(errorOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!saveRef) return;
    saveRef.current = save;
    return () => { saveRef.current = null; };
  });

  const area = (label: string, value: string, on: (v: string) => void, rows = 3, disabled = false) => (
    <div class="edit-field">
      <label class="edit-field__label">{label}</label>
      <textarea class="edit-field__input edit-field__input--area" rows={rows} value={value} disabled={disabled}
        onInput={(e) => on((e.target as HTMLTextAreaElement).value)} />
    </div>
  );
  const input = (label: string, value: string, on: (v: string) => void, extra: Record<string, string> = {}, disabled = false) => (
    <div class="edit-field">
      <label class="edit-field__label">{label}</label>
      <input class="edit-field__input" type="text" value={value} disabled={disabled} {...extra}
        onInput={(e) => on((e.target as HTMLInputElement).value)} />
    </div>
  );

  return (
    <div class="edit-card page-editor" data-page-id={page.page_id}>
      <div class="edit-card__head"><span class="edit-card__title">{page.display_label ?? page.page_id}</span></div>
      {area(t('page_field_text'), d.text, (v) => set({ text: v }), 4)}
      <label class="page-editor__check">
        <input type="checkbox" checked={d.noAudio} onChange={(e) => set({ noAudio: (e.target as HTMLInputElement).checked })} />
        {t('page_no_audio')}
      </label>
      {area(t('page_field_audio_text'), d.audioText, (v) => set({ audioText: v }), 3, d.noAudio)}
      {input(t('page_field_voice'), d.voice, (v) => set({ voice: v }), { placeholder: 'narrator' }, d.noAudio)}
      {input(t('page_field_style'), d.style, (v) => set({ style: v }))}
      {area(t('page_field_prompt'), d.prompt, (v) => set({ prompt: v }), 4)}
      {input(t('page_field_hold'), d.hold, (v) => set({ hold: v }), { inputmode: 'decimal', placeholder: '5' })}
      <div class="page-editor__hint">{t('page_hold_hint')}</div>
      {error && <div class="edit-error" role="alert">{error}</div>}
      {notice && <div class="page-editor__notice" aria-live="polite">{notice}</div>}
      <div class="page-editor__actions">
        <button type="button" class="btn" disabled={busy} onClick={() => void save()}>{busy ? t('edit_saving') : t('edit_save')}</button>
      </div>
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
      setError((e as { code?: string }).code === 'cover_exists' ? t('cover_exists') : errorOf(e));
    } finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true); setError(null);
    try {
      const res = await deleteCover(bookId);
      setConfirm(false);
      const failed = res.cleanup?.failed_steps ?? [];
      setCleanupNote(res.cleanup && !res.cleanup.complete ? tf('cover_cleanup_incomplete', failed.join(', ') || '—') : null);
      onChanged();
    } catch (e) {
      setError(errorOf(e));
    } finally { setBusy(false); }
  };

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
        <ConfirmDialog title={t('cover_delete')} message={t('cover_delete_confirm')} confirmText={t('cover_delete')}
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
      setError((e as { code?: string }).code === 'no_title_page' ? t('title_page_none') : errorOf(e));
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
