// What the person sees of the editor draft (EDITOR_LAYOUT_V2.md §6.3–§6.5):
//  - DraftStatus — «Сохранено» / «Не сохранено: N» / «Сохранение…» / «Ошибка»;
//    a tap on unsaved edits opens the list target → field with a jump (П4);
//  - ConflictNote — «на сервере другое значение» with the choice, at the field;
//  - SaveResult — what was not saved and why;
//  - LeaveBookDialog — the question before another book opens (app-wide).
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t, tf } from '../../app/i18n';
import { Modal } from '../../lib/ui';
import { FLAG_FIELDS } from './draftFields';
import { fieldLabel, targetLabel } from './draftLabels';
import { isClean, saveDraft, saveReport, saving } from './draftSave';
import type { SaveReport } from './draftSave';
import { clearDraft, draftBook, draftCount, draftEntries, entryOf, isGone, keepMine, revConflicts, takeServer } from './draftStore';
import { leaveQuestion } from './leaveBook';

export type OpenPlace = (key: string, field: string) => void;

function useEscape(onEscape: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onEscape(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}

/** The choice of §6.3 for one field, or for a hero changed elsewhere (no `field`). */
export function ConflictNote({ target, field }: { target: string; field?: string }): JSX.Element | null {
  const server = field === undefined ? undefined : entryOf(target, field)?.server;
  if (field === undefined ? !revConflicts.value.has(target) : server === undefined) return null;
  const shown = server === undefined || FLAG_FIELDS.has(field!) ? null
    : server.trim() === '' ? t('draft_conflict_empty') : server.length > 200 ? `${server.slice(0, 200)}…` : server;
  const keep = () => {
    keepMine(target, field);
    // «Повтор со свежим if_rev» — the refused request is sent again at once.
    if (field === undefined) void saveDraft(target);
  };
  return (
    <div class="draft-conflict" role="alert">
      <span class="draft-conflict__text">{t(field === undefined ? 'hero_rev_conflict' : 'draft_conflict')}</span>
      {shown !== null && <q class="draft-conflict__server">{shown}</q>}
      <span class="draft-conflict__actions">
        <button type="button" class="hero-link" disabled={saving.value} onClick={() => takeServer(target, field)}>{t('draft_take_server')}</button>
        <button type="button" class="hero-link" disabled={saving.value} onClick={keep}>{t('draft_keep_mine')}</button>
      </span>
    </div>
  );
}

function DraftList({ onOpen, onClose }: { onOpen: OpenPlace; onClose: () => void }): JSX.Element {
  useEscape(onClose);
  const book = draftBook.value;
  return (
    <Modal title={tf('draft_unsaved', draftCount.value)} onClose={onClose}
      footer={<button type="button" class="btn btn--outlined" onClick={onClose}>{t('edit_close')}</button>}>
      <div class="draft-list">
        {Object.entries(draftEntries.value).map(([key, fields]) => {
          const gone = isGone(key);
          return (
            <section class="draft-list__target" key={key}>
              <h3 class="draft-list__title">{targetLabel(book, key)}</h3>
              {gone && (
                <div class="draft-conflict" role="alert">
                  <span class="draft-conflict__text">{t('draft_gone')}</span>
                  <button type="button" class="hero-link hero-link--danger" onClick={() => takeServer(key)}>{t('draft_drop')}</button>
                </div>
              )}
              <ConflictNote target={key} />
              {Object.keys(fields).map((field) => (
                <div key={field}>
                  <button type="button" class="draft-list__field" disabled={gone} onClick={() => { onClose(); onOpen(key, field); }}>
                    {fieldLabel(key, field)}
                  </button>
                  <ConflictNote target={key} field={field} />
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </Modal>
  );
}

export function DraftStatus({ onOpen }: { onOpen: OpenPlace }): JSX.Element {
  const [open, setOpen] = useState(false);
  const count = draftCount.value;
  const failed = saveReport.value !== null && !isClean(saveReport.value);
  const state = saving.value ? 'busy' : count === 0 ? 'saved' : failed ? 'error' : 'dirty';
  const unsaved = tf('draft_unsaved', count);
  const text = state === 'busy' ? t('edit_saving') : state === 'saved' ? t('edit_saved')
    : state === 'error' ? `${t('draft_state_error')} · ${unsaved}` : unsaved;
  useEffect(() => { if (count === 0) setOpen(false); }, [count]);
  return (
    <>
      <button type="button" class={`edit-header__state edit-header__state--${state}`} aria-live="polite" aria-haspopup="dialog"
        disabled={count === 0} onClick={() => setOpen(true)}>{text}</button>
      {open && count > 0 && <DraftList onOpen={onOpen} onClose={() => setOpen(false)} />}
    </>
  );
}

function headline(r: SaveReport): string | null {
  if (r.issues.length) return t('draft_fix_first');
  if (r.network) return tf('draft_network', r.saved, r.total);
  if (r.failures.length) return tf('draft_partial', r.saved, r.total);
  return null;
}

export function SaveResult({ onOpen }: { onOpen?: OpenPlace }): JSX.Element | null {
  const r = saveReport.value;
  const bad = r !== null && !isClean(r) && draftCount.value > 0;
  if (!r || (!bad && r.notices.length === 0)) return null;
  const book = draftBook.value;
  return (
    <div class="save-result">
      {bad && (
        <div class="save-result__errors" role="alert">
          <div>{headline(r)}</div>
          {r.issues.map((i) => {
            const text = `${targetLabel(book, i.key)} · ${fieldLabel(i.key, i.field)}: ${i.message}`;
            return onOpen
              ? <button type="button" class="save-result__issue" key={`${i.key}|${i.field}|${i.message}`} onClick={() => onOpen(i.key, i.field)}>{text}</button>
              : <div key={`${i.key}|${i.field}|${i.message}`}>{text}</div>;
          })}
          {r.failures.map((f) => <div key={f.key}>{targetLabel(book, f.key)}: {f.message}</div>)}
        </div>
      )}
      {r.notices.map((n) => <div class="save-result__notice" role="status" key={n}>{n}</div>)}
    </div>
  );
}

/** «Сохранить / Не сохранять / Отмена» before another book opens (§6.5). */
export function LeaveBookDialog(): JSX.Element | null {
  return leaveQuestion.value ? <LeaveBookQuestion answer={leaveQuestion.value} /> : null;
}

function LeaveBookQuestion({ answer }: { answer: (ok: boolean) => void }): JSX.Element {
  const busy = saving.value;
  const cancel = () => { if (!busy) answer(false); };
  useEscape(cancel);
  const save = () => {
    void saveDraft().then(() => { if (draftCount.value === 0) answer(true); });
  };
  return (
    <Modal title={t('draft_leave_title')} onClose={cancel}
      footer={[
        <button key="c" type="button" class="btn btn--outlined" autofocus disabled={busy} onClick={cancel}>{t('dialog_cancel')}</button>,
        <button key="d" type="button" class="btn btn--outlined" disabled={busy} onClick={() => { clearDraft(); answer(true); }}>{t('draft_discard')}</button>,
        <button key="s" type="button" class="btn" disabled={busy} onClick={save}>{busy ? t('edit_saving') : t('edit_save')}</button>,
      ]}>
      <p class="modal__notice">{tf('draft_leave_text', draftCount.value)}</p>
      <SaveResult />
    </Modal>
  );
}
