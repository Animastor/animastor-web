// A field of the draft: shows the typed text, else the server value. It keeps
// no value of its own — everything is read from and written to the draft store.
import { FieldConflict, issueProps } from '../DraftControls';
import { fieldLabel } from '../draftLabels';
import { fieldValue, setField } from '../draftStore';

/** What all the fields of one mounted editor share. */
export interface FieldForm {
  isDesktop: boolean;
  /** `target|field` → textarea or input, chosen once per opened field. Lives as
   *  long as the editor page, longer than a sheet. */
  areaFields: Map<string, boolean>;
}

/** Give it `key={draftKey(target, field)}`: another target is another element. */
export const draftKey = (target: string, field: string): string => `${target}|${field}`;

export function InputCard({ form, target, field, server, maxLength, hideLabel, label, area, input }: {
  form: FieldForm;
  target: string;
  field: string;
  server: string;
  maxLength?: number;
  /** The quick block shows the name on its own row. */
  hideLabel?: boolean;
  /** A name other than the common one of the field («Негатив»). */
  label?: string;
  /** Always multiline: a text where line breaks are typed. */
  area?: boolean;
  input?: { placeholder?: string; inputMode?: 'decimal'; disabled?: boolean };
}) {
  const { isDesktop, areaFields } = form;
  const key = draftKey(target, field);
  const value = fieldValue(target, field, server);
  // Values containing line breaks MUST use a multiline textarea — a single-line
  // <input type="text"> strips "\n" on render, and an edit would save the
  // stripped value back, destroying TTS paragraph breaks. The kind is chosen
  // once per opened field: a swap while typing would lose the focus.
  // Desktop prompt editors (image.prompt / video.action, plan §5.4) are ALWAYS
  // multiline textareas; mobile keeps the single/multiline heuristic.
  const isPromptEditor = isDesktop && (field === 'image.prompt' || field === 'video.action');
  if (!areaFields.has(key)) areaFields.set(key, server.length > 80 || value.length > 80);
  if (value.includes('\n') || server.includes('\n')) areaFields.set(key, true);
  const useTextarea = area || isPromptEditor || areaFields.get(key);
  const ariaLabel = hideLabel ? fieldLabel(target, field) : undefined;
  const onInput = (e: Event): void => setField(target, field, (e.target as HTMLInputElement | HTMLTextAreaElement).value, server);
  return (
    <div class={'edit-field' + (isPromptEditor ? ' edit-field--prompt' : '')}>
      {!hideLabel && <label class="edit-field__label">{label ?? fieldLabel(target, field)}</label>}
      {useTextarea ? (
        <textarea
          class="edit-field__input edit-field__input--area"
          rows={4}
          maxLength={maxLength}
          data-draft-key={key}
          aria-label={ariaLabel}
          value={value}
          onInput={onInput}
          {...issueProps(target, field)}
          {...input}
        />
      ) : (
        <input class="edit-field__input" type="text" maxLength={maxLength} data-draft-key={key} aria-label={ariaLabel} value={value} onInput={onInput} {...issueProps(target, field)} {...input} />
      )}
      {maxLength !== undefined && <div class="edit-field__counter">{value.length}/{maxLength}</div>}
      <FieldConflict target={target} field={field} />
    </div>
  );
}
