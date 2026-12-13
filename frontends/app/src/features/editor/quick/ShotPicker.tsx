// «План кадра» (EDITOR_LAYOUT_V2.md §4.1): six named shots, «Не задан» and,
// when the book holds something else, that value as it is.
import type { JSX } from 'preact';
import { t } from '../../../app/i18n';
import { shotOptions } from './quickModel';

export function ShotPicker({ value, onSelect, draftKey }: {
  /** The value the book holds or the draft carries; '' — not set. */
  value: string;
  onSelect: (value: string) => void;
  /** `target|field`: a jump from the unsaved list puts the focus here. */
  draftKey?: string;
}): JSX.Element {
  return (
    <div class="shot-picker" role="group" aria-label={t('field_shot')} data-draft-key={draftKey} tabIndex={-1}>
      {shotOptions(value).map((o) => (
        <button
          key={o.value || ':'}
          type="button"
          class={'shot-option' + (o.value === value ? ' shot-option--on' : '') + (o.custom ? ' shot-option--custom' : '')}
          aria-pressed={o.value === value}
          data-shot={o.value}
          onClick={(e) => {
            // Safari does not focus a clicked button; losing the focus saves the choice.
            e.currentTarget.focus();
            onSelect(o.value);
          }}
        >{o.label}</button>
      ))}
    </div>
  );
}
