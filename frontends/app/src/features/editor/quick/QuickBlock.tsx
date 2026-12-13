// Быстрый блок (EDITOR_LAYOUT_V2.md §4, задача 6): the few most used fields of
// the current unit under the carousel. Collapsed to one line each; a tap opens
// the editor of that field, «Готово» or a second tap closes it.
//
// Values are read and written ONLY through the draft store (features/editor/
// draftStore.ts) with the same target and field keys as the tab fields, so an
// edit here and an edit in «Модуль» / the page panel are one edit.
import type { JSX } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { BookData, BookPage, BookScene, BookUnit } from '../../../api/models';
import { t } from '../../../app/i18n';
import { pageDraftOf } from '../../pages/pageFields';
import { pageToFields, readUnitField, targets } from '../draftFields';
import { entryOf, fieldValue, formOf, promptLimit, setField } from '../draftStore';
import { fieldLabel } from '../draftLabels';
import { InputCard } from '../fields/InputCard';
import type { FieldForm } from '../fields/InputCard';
import { FrameChips } from './FrameChips';
import { ShotPicker } from './ShotPicker';
import { shotLabel } from './quickModel';

export type QuickBlockTarget =
  | { kind: 'unit'; bookId: string; chapterId: string; scene: BookScene; unit: BookUnit }
  | { kind: 'page'; page: BookPage };

export type FrameChipHandlers = {
  book: BookData | null;
  onOpenHero: (id: string) => void;
  onOpenLocation: (id: string) => void;
  onOpenProblem?: () => void;
};

/** One line of text for the collapsed row. */
const firstLine = (text: string): string => (text.split('\n').find((l) => l.trim() !== '') ?? '').trim();

function QuickField({ form, target, field, server, maxLength, open, onToggle }: {
  form: FieldForm;
  target: string;
  field: string;
  server: string;
  maxLength?: number;
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const value = fieldValue(target, field, server);
  const changed = entryOf(target, field) !== null;
  return (
    <div class={'quick-field' + (open ? ' quick-field--open' : '')} data-field={field}>
      <button type="button" class="quick-field__head" aria-expanded={open} onClick={onToggle}>
        <span class="quick-field__label">{fieldLabel(target, field)}</span>
        <span class={'quick-field__preview' + (value.trim() ? '' : ' quick-field__preview--empty')}>
          {value.trim() ? firstLine(value) : t('quick_empty')}
        </span>
        {maxLength !== undefined && <span class="quick-field__counter">{value.length}/{maxLength}</span>}
        {changed && <span class="quick-field__dot" role="img" aria-label={t('quick_unsaved_field')} title={t('quick_unsaved_field')} />}
      </button>
      {open && (
        <div class="quick-field__body">
          <InputCard form={form} target={target} field={field} server={server} maxLength={maxLength} hideLabel />
          <button type="button" class="btn btn--outlined quick-field__done" onClick={onToggle}>{t('quick_done')}</button>
        </div>
      )}
    </div>
  );
}

/** «План кадра»: a picker instead of a free text field. */
function ShotField({ target, server, open, onToggle }: {
  target: string;
  server: string;
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const value = fieldValue(target, 'image.shot', server);
  const changed = entryOf(target, 'image.shot') !== null;
  return (
    <div class={'quick-field quick-field--shot' + (open ? ' quick-field--open' : '')} data-field="image.shot">
      <button type="button" class="quick-field__head" aria-expanded={open} onClick={onToggle}>
        <span class="quick-field__label">{t('field_shot')}</span>
        <span class="quick-field__preview">{shotLabel(value)}</span>
        {changed && <span class="quick-field__dot" role="img" aria-label={t('quick_unsaved_field')} title={t('quick_unsaved_field')} />}
      </button>
      {open && (
        <div class="quick-field__body">
          <ShotPicker value={value} onSelect={(v) => setField(target, 'image.shot', v, server)} />
          <button type="button" class="btn btn--outlined quick-field__done" onClick={onToggle}>{t('quick_done')}</button>
        </div>
      )}
    </div>
  );
}

export function QuickBlock({ target, chips }: {
  target: QuickBlockTarget;
  /** The chips of the frame; absent — no chips (a page has none). */
  chips?: FrameChipHandlers;
}): JSX.Element | null {
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  // The same shape the tab fields use; only the input / textarea choice lives here.
  const form = useRef<FieldForm>({ isDesktop: false, areaFields: new Map() }).current;

  const toggle = (field: string) => () => setOpen((now) => (now === field ? null : field));
  const row = (draftTarget: string, field: string, server: string, maxLength?: number) => (
    <QuickField
      key={`${draftTarget}|${field}`}
      form={form}
      target={draftTarget}
      field={field}
      server={server}
      maxLength={maxLength}
      open={open === field}
      onToggle={toggle(field)}
    />
  );

  if (target.kind === 'unit') {
    const { unit, scene, chapterId } = target;
    if (!chapterId || !scene.scene_id || !unit.id) return null;
    const draftTarget = targets.unit(chapterId, scene.scene_id, unit.id);
    return (
      <div class="quick-block">
        {row(draftTarget, 'image.prompt', readUnitField(unit, 'image.prompt'), promptLimit.value)}
        {row(draftTarget, 'video.action', readUnitField(unit, 'video.action'), promptLimit.value)}
        <ShotField target={draftTarget} server={readUnitField(unit, 'image.shot')} open={open === 'image.shot'} onToggle={toggle('image.shot')} />
        {chips && (
          <FrameChips
            bookId={target.bookId}
            book={chips.book}
            scene={scene}
            unit={unit}
            onOpenHero={chips.onOpenHero}
            onOpenLocation={chips.onOpenLocation}
            onOpenProblem={chips.onOpenProblem}
          />
        )}
      </div>
    );
  }

  const draftTarget = targets.page(target.page.page_id);
  const server = pageToFields(pageDraftOf(target.page));
  const noAudio = formOf(draftTarget, server).noAudio === '1';
  return (
    <div class="quick-block quick-block--page">
      {row(draftTarget, 'text', server.text)}
      {noAudio
        ? <div class="quick-field quick-field--off" data-field="audioText"><span class="quick-field__hint">{t('quick_audio_off')}</span></div>
        : row(draftTarget, 'audioText', server.audioText)}
      {row(draftTarget, 'style', server.style)}
      <button type="button" class="quick-block__more" aria-expanded={more} onClick={() => setMore((v) => !v)}>{t('quick_more')}</button>
      {more && (
        <div class="quick-block__extra">
          {row(draftTarget, 'voice', server.voice)}
          <label class="quick-field quick-field--flag">
            <input
              type="checkbox"
              data-draft-key={`${draftTarget}|noAudio`}
              checked={noAudio}
              onChange={(e) => setField(draftTarget, 'noAudio', (e.target as HTMLInputElement).checked ? '1' : '', server.noAudio)}
            />
            {t('page_no_audio')}
          </label>
          {row(draftTarget, 'prompt', server.prompt)}
          {row(draftTarget, 'hold', server.hold)}
          <div class="quick-field__hint">{t('page_hold_hint')}</div>
        </div>
      )}
    </div>
  );
}
