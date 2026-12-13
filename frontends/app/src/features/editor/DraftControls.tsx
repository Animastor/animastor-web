// What the person sees of the editor draft (EDITOR_LAYOUT_V2.md §6.3–§6.5):
//  - DraftStatus — the sign of the state: saved / unsaved edits / saving / error,
//    each of its own shape; a tap on unsaved edits opens the list target → field
//    with a jump (П4), and «Повторить» after an error;
//  - ConflictNote — «на сервере другое значение» with the choice, at the field;
//  - SaveResult — what was not saved and why;
//  - LeaveBookDialog — the question before another book opens (app-wide).
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t, tf } from '../../app/i18n';
import { IconDraftBusy, IconDraftDirty, IconDraftError, IconDraftSaved } from '../../app/icons';
import type { IconProps } from '../../app/icons';
import { Modal } from '../../lib/ui';
import { FLAG_FIELDS } from './draftFields';
import { fieldLabel, targetLabel } from './draftLabels';
import { autosave, isClean, revConflictText, saveDraft, saveReport, saving } from './draftSave';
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

/**
 * The choice of §6.3 at a field: its own conflict, else — at the first edited
 * field — the refusal of the whole target. With field conflicts in the target
 * they are the question: the answer to the last one settles the target.
 */
export function FieldConflict({ target, field }: { target: string; field: string }): JSX.Element | null {
  const fields = draftEntries.value[target] ?? {};
  const whole = revConflicts.value.has(target) && Object.keys(fields)[0] === field
    && Object.values(fields).every((e) => e.server === undefined);
  return <ConflictNote target={target} field={whole ? undefined : field} />;
}

/** The choice of §6.3 for one field, or for a target changed elsewhere (no `field`). */
export function ConflictNote({ target, field }: { target: string; field?: string }): JSX.Element | null {
  const server = field === undefined ? undefined : entryOf(target, field)?.server;
  if (field === undefined ? !revConflicts.value.has(target) : server === undefined) return null;
  const shown = server === undefined || FLAG_FIELDS.has(field!) ? null
    : server.trim() === '' ? t('draft_conflict_empty') : server.length > 200 ? `${server.slice(0, 200)}…` : server;
  const take = () => { takeServer(target, field); autosave(); };
  const keep = () => {
    keepMine(target, field);
    // «Повтор со свежим if_rev» — the refused request is sent again at once.
    if (field === undefined) void saveDraft(target);
    else autosave();
  };
  return (
    <div class="draft-conflict" role="alert">
      <span class="draft-conflict__text">{field === undefined ? revConflictText(target) : t('draft_conflict')}</span>
      {shown !== null && <q class="draft-conflict__server">{shown}</q>}
      <span class="draft-conflict__actions">
        <button type="button" class="hero-link" onClick={take}>{t('draft_take_server')}</button>
        <button type="button" class="hero-link" onClick={keep}>{t('draft_keep_mine')}</button>
      </span>
    </div>
  );
}

function DraftList({ onOpen, onClose }: { onOpen: OpenPlace; onClose: () => void }): JSX.Element {
  useEscape(onClose);
  const book = draftBook.value;
  const failed = saveReport.value !== null && !isClean(saveReport.value);
  return (
    <Modal title={tf('draft_unsaved', draftCount.value)} onClose={onClose}
      footer={[
        <button key="c" type="button" class="btn btn--outlined" onClick={onClose}>{t('edit_close')}</button>,
        ...(failed ? [<button key="r" type="button" class="btn" disabled={saving.value} onClick={() => void saveDraft()}>{t('task_retry')}</button>] : []),
      ]}>
      <div class="draft-list">
        {failed && <SaveResult />}
        {Object.entries(draftEntries.value).map(([key, fields]) => {
          const gone = isGone(key);
          return (
            <section class="draft-list__target" key={key}>
              <h3 class="draft-list__title">{targetLabel(book, key)}</h3>
              {gone && (
                <div class="draft-conflict" role="alert">
                  <span class="draft-conflict__text">{t('draft_gone')}</span>
                  <button type="button" class="hero-link hero-link--danger" onClick={() => { takeServer(key); autosave(); }}>{t('draft_drop')}</button>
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

type DraftState = 'saved' | 'dirty' | 'busy' | 'error';
const STATE_ICONS: Record<DraftState, (p: IconProps) => JSX.Element> = {
  saved: IconDraftSaved, dirty: IconDraftDirty, busy: IconDraftBusy, error: IconDraftError,
};

export function DraftStatus({ onOpen }: { onOpen: OpenPlace }): JSX.Element {
  const [open, setOpen] = useState(false);
  const count = draftCount.value;
  const failed = saveReport.value !== null && !isClean(saveReport.value);
  const state: DraftState = saving.value ? 'busy' : count === 0 ? 'saved' : failed ? 'error' : 'dirty';
  const unsaved = tf('draft_unsaved', count);
  const text = state === 'busy' ? t('edit_saving') : state === 'saved' ? t('edit_saved')
    : state === 'error' ? `${t('draft_state_error')} · ${unsaved}` : unsaved;
  const Icon = STATE_ICONS[state];
  useEffect(() => { if (count === 0) setOpen(false); }, [count]);
  return (
    <>
      <button type="button" class={`draft-state draft-state--${state}`} data-state={state} aria-label={text} title={text} aria-haspopup="dialog"
        disabled={count === 0} onClick={() => setOpen(true)}><Icon width={22} height={22} /></button>
      {open && count > 0 && <DraftList onOpen={onOpen} onClose={() => setOpen(false)} />}
    </>
  );
}

function headline(r: SaveReport): string | null {
  if (r.network) return tf('draft_network', r.saved, r.total);
  if (r.failures.length) return tf('draft_partial', r.saved, r.total);
  if (r.issues.length) return t('draft_fix_first');
  return null;
}

/** Why the field was held back by the last save — null while there is nothing to fix. */
export function fieldIssue(key: string, field: string): string | null {
  if (entryOf(key, field) === null) return null;
  return saveReport.value?.issues.find((i) => i.key === key && i.field === field)?.message ?? null;
}

/** Attributes of a field that was held back: marked, with the reason (§6.2). */
export function issueProps(key: string, field: string): { 'aria-invalid'?: true; title?: string } {
  const issue = fieldIssue(key, field);
  return issue === null ? {} : { 'aria-invalid': true, title: issue };
}

/** `SaveResult` has something to say. */
export function hasSaveResult(): boolean {
  const r = saveReport.value;
  return r !== null && ((!isClean(r) && draftCount.value > 0) || r.notices.length > 0);
}

export function SaveResult({ onOpen }: { onOpen?: OpenPlace }): JSX.Element | null {
  const r = saveReport.value;
  if (!r || !hasSaveResult()) return null;
  const bad = !isClean(r) && draftCount.value > 0;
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
  // The save of the field that was just left has ended: nothing to ask about.
  const left = draftCount.value;
  useEffect(() => { if (left === 0) answer(true); }, [left]);
  useEscape(cancel);
  const save = () => {
    void saveDraft();
  };
  return (
    <Modal title={t('draft_leave_title')} onClose={cancel}
      footer={[
        <button key="c" type="button" class="btn btn--outlined" autofocus disabled={busy} onClick={cancel}>{t('dialog_cancel')}</button>,
        <button key="d" type="button" class="btn btn--outlined" disabled={busy} onClick={() => { clearDraft(); answer(true); }}>{t('draft_discard')}</button>,
        <button key="s" type="button" class="btn" disabled={busy} onClick={save}>{busy ? t('edit_saving') : t('edit_save')}</button>,
      ]}>
      <p class="modal__notice">{tf('draft_leave_text', left)}</p>
      <SaveResult />
    </Modal>
  );
}
