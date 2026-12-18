// Быстрый блок (EDITOR_LAYOUT_V2.md §4): the few most used fields of the
// current unit under the carousel. On the phone every field is one line; a tap
// opens its editor, «Готово» or a second tap closes it. On desktop the block is
// unfolded, and «Ещё» of a page is in the inspector (PageMore).
//
// Values are read and written ONLY through the draft store (features/editor/
// draftStore.ts). Which row is open is a state of the screen (editorPlace): a
// jump from the unsaved list opens it too.
import type { ComponentChildren, JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { BookPage, BookScene, BookUnit } from '../../../api/models';
import { t } from '../../../app/i18n';
import { pageDraftOf } from '../../pages/pageFields';
import { PageTextLayer } from '../../pages/PageTextLayer';
import { FieldConflict, fieldIssue } from '../DraftControls';
import { pageToFields, readUnitField, targets } from '../draftFields';
import { FullTextNotice } from '../FullTextNotice';
import { entryOf, fieldValue, formOf, promptLimit, setField } from '../draftStore';
import { fieldLabel } from '../draftLabels';
import { quickField, quickMore } from '../editorPlace';
import { InputCard, draftKey } from '../fields/InputCard';
import type { FieldForm } from '../fields/InputCard';
import { ShotPicker } from './ShotPicker';
import { cutPreview, shotLabel } from './quickModel';

export type QuickBlockTarget =
  | { kind: 'unit'; bookId: string; chapterId: string; scene: BookScene; unit: BookUnit }
  | { kind: 'page'; bookId: string; page: BookPage };

/** The text for the collapsed row without empty lines: up to two lines, the unit text — three (base.css). */
const previewText = (text: string): string => text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

const toggle = (field: string): void => { quickField.value = quickField.value === field ? null : field; };

/** The preview cut to the room it has; the CSS clamp (base.css) says how many lines. */
function Preview({ text }: { text: string | null }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = text ?? t('quick_empty');
  useLayoutEffect(() => {
    const el = ref.current!;
    let width = -1;
    const draw = (): void => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.textContent = cutPreview(shown, (s) => {
        el.textContent = s;
        return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth;
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [shown]);
  return <span ref={ref} class={'quick-field__preview' + (text === null ? ' quick-field__preview--empty' : '')} />;
}

/** A row: the name, a preview and the dot of unsaved edits; the editor under it. */
function QuickRow({ target, field, expanded, preview, mark, counter, rowClass, children }: {
  target: string;
  field: string;
  /** Always open (desktop). */
  expanded: boolean;
  /** null — no value. */
  preview: string | null;
  /** A small note in the collapsed row («+ негатив»). */
  mark?: string | null;
  counter?: string;
  /** An extra class of the row (the three-line preview of the unit text). */
  rowClass?: string;
  children: ComponentChildren;
}): JSX.Element {
  const open = expanded || quickField.value === field;
  const dot = entryOf(target, field) !== null
    && <span class="quick-field__dot" role="img" aria-label={t('quick_unsaved_field')} title={t('quick_unsaved_field')} />;
  const label = <span class="quick-field__label">{fieldLabel(target, field)}</span>;
  return (
    <div class={'quick-field' + (open ? ' quick-field--open' : '') + (fieldIssue(target, field) !== null ? ' quick-field--issue' : '') + (rowClass ? ` ${rowClass}` : '')} data-field={field}>
      {expanded ? <div class="quick-field__head quick-field__head--static">{label}{dot}</div> : (
        <button type="button" class="quick-field__head" aria-expanded={open} onClick={() => toggle(field)}>
          {label}
          {/* Open: the input under it shows the text, its counter and the negative. */}
          {!open && <>
            <Preview text={preview} />
            {mark && <span class="quick-field__mark">{mark}</span>}
            {counter && <span class="quick-field__counter">{counter}</span>}
          </>}
          {dot}
        </button>
      )}
      {open && (
        <div class="quick-field__body">
          {children}
          {!expanded && <button type="button" class="btn btn--outlined quick-field__done" onClick={() => toggle(field)}>{t('quick_done')}</button>}
        </div>
      )}
    </div>
  );
}

function QuickField({ form, target, field, server, maxLength, expanded, area, input, mark, rowClass, extra }: {
  form: FieldForm;
  target: string;
  field: string;
  server: string;
  maxLength?: number;
  expanded: boolean;
  area?: boolean;
  input?: Parameters<typeof InputCard>[0]['input'];
  /** A small note in the collapsed row. */
  mark?: string | null;
  rowClass?: string;
  /** More fields inside the opened editor (the negative under the prompt). */
  extra?: ComponentChildren;
}): JSX.Element {
  const value = fieldValue(target, field, server);
  return (
    <QuickRow target={target} field={field} expanded={expanded} preview={previewText(value) || null} mark={mark}
      rowClass={rowClass} counter={maxLength === undefined ? undefined : `${value.length}/${maxLength}`}>
      <InputCard form={form} target={target} field={field} server={server} maxLength={maxLength} hideLabel area={area} input={input} />
      {extra}
    </QuickRow>
  );
}

/** «План кадра»: a picker instead of a free text field. */
function ShotField({ target, server, expanded }: { target: string; server: string; expanded: boolean }): JSX.Element {
  const value = fieldValue(target, 'image.shot', server);
  return (
    <QuickRow target={target} field="image.shot" expanded={expanded} preview={shotLabel(value)}>
      <ShotPicker value={value} draftKey={draftKey(target, 'image.shot')} onSelect={(v) => setField(target, 'image.shot', v, server)} />
      <FieldConflict target={target} field="image.shot" />
    </QuickRow>
  );
}

/** What a page has under «Ещё»; `children` — the commands of its kind. */
export function PageMore({ form, page, expanded, children }: {
  form: FieldForm;
  page: BookPage;
  expanded: boolean;
  children?: ComponentChildren;
}): JSX.Element {
  const target = targets.page(page.page_id);
  const server = pageToFields(pageDraftOf(page));
  const noAudio = formOf(target, server).noAudio === '1';
  const row = (field: string, more: Partial<Parameters<typeof QuickField>[0]>) => (
    <QuickField key={draftKey(target, field)} form={form} target={target} field={field} server={server[field]} expanded={expanded} {...more} />
  );
  return (
    <div class="quick-block__extra">
      {row('voice', { input: { placeholder: 'narrator', disabled: noAudio } })}
      <label class="quick-field quick-field--flag">
        <input
          type="checkbox"
          data-draft-key={draftKey(target, 'noAudio')}
          checked={noAudio}
          onClick={(e) => e.currentTarget.focus()} // Safari: losing the focus saves the choice
          onChange={(e) => setField(target, 'noAudio', (e.target as HTMLInputElement).checked ? '1' : '', server.noAudio)}
        />
        {t('page_no_audio')}
      </label>
      <FieldConflict target={target} field="noAudio" />
      {row('prompt', { area: true })}
      {row('hold', { input: { placeholder: '5', inputMode: 'decimal' } })}
      <div class="quick-field__hint">{t('page_hold_hint')}</div>
      {children}
    </div>
  );
}

export function QuickBlock({ target, form, expanded = false, more, onChanged }: {
  target: QuickBlockTarget;
  form: FieldForm;
  /** Desktop: the fields are unfolded, «Ещё» of a page is elsewhere. */
  expanded?: boolean;
  /** The commands of the page under its «Ещё». */
  more?: ComponentChildren;
  /** The book was changed (a command, the text layer): read it again. */
  onChanged?: () => void;
}): JSX.Element | null {
  if (target.kind === 'unit') {
    const { unit, scene, chapterId } = target;
    if (!chapterId || !scene.scene_id) return null;
    // Without an id the fields would land in the scene: the prompt is only shown, as on Android.
    if (!unit.id) {
      const prompt = readUnitField(unit, 'image.prompt');
      return (
        <div class="quick-block">
          <div class="quick-field" data-field="image.prompt">
            <div class="quick-field__head quick-field__head--static"><span class="quick-field__label">{fieldLabel('unit:', 'image.prompt')}</span></div>
            <div class={'quick-field__readonly' + (prompt ? '' : ' quick-field__preview--empty')}>{prompt || t('quick_empty')}</div>
          </div>
        </div>
      );
    }
    const draftTarget = targets.unit(chapterId, scene.scene_id, unit.id);
    const prompt = (field: string) => (
      <QuickField key={draftKey(draftTarget, field)} form={form} target={draftTarget} field={field} server={readUnitField(unit, field)}
        maxLength={promptLimit.value} expanded={expanded} area />
    );
    // §4: the unit text first, above the prompt; the voice-text notice under it.
    // The negative is the second field inside the opened prompt, not a row of its own.
    const negative = fieldValue(draftTarget, 'image.negative', readUnitField(unit, 'image.negative'));
    const promptWithNegative = (field: string) => (
      <QuickField key={draftKey(draftTarget, field)} form={form} target={draftTarget} field={field} server={readUnitField(unit, field)}
        maxLength={promptLimit.value} expanded={expanded} area
        mark={negative.trim() ? t('quick_negative_mark') : null}
        extra={<InputCard form={form} target={draftTarget} field="image.negative" server={readUnitField(unit, 'image.negative')} label={t('quick_negative')} />} />
    );
    return (
      <div class="quick-block">
        <QuickField key={draftKey(draftTarget, 'text')} form={form} target={draftTarget} field="text" server={readUnitField(unit, 'text')}
          expanded={expanded} area rowClass="quick-field--text" />
        <FullTextNotice compact bookId={target.bookId} chapterId={chapterId} scene={scene} onChanged={onChanged ?? (() => {})} />
        {promptWithNegative('image.prompt')}
        {prompt('video.action')}
        <ShotField target={draftTarget} server={readUnitField(unit, 'image.shot')} expanded={expanded} />
      </div>
    );
  }

  const { bookId, page } = target;
  const draftTarget = targets.page(page.page_id);
  const server = pageToFields(pageDraftOf(page));
  const noAudio = formOf(draftTarget, server).noAudio === '1';
  const row = (field: string, area: boolean) => (
    <QuickField key={draftKey(draftTarget, field)} form={form} target={draftTarget} field={field} server={server[field]} expanded={expanded} area={area} />
  );
  return (
    <div class="quick-block quick-block--page" data-page-id={page.page_id}>
      {row('text', true)}
      {noAudio
        ? <div class="quick-field quick-field--off" data-field="audioText"><span class="quick-field__hint">{t('quick_audio_off')}</span></div>
        : row('audioText', true)}
      {row('style', false)}
      <PageTextLayer bookId={bookId} page={page} onChanged={onChanged ?? (() => {})} />
      {!expanded && (<>
        <button type="button" class="quick-block__more" aria-expanded={quickMore.value} onClick={() => { quickMore.value = !quickMore.value; }}>{t('quick_more')}</button>
        {quickMore.value && <PageMore form={form} page={page} expanded={false}>{more}</PageMore>}
      </>)}
    </div>
  );
}
