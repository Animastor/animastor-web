// «Модуль» — the fields of the current unit of the scene, except the ones in
// the quick block (QUICK_UNIT_FIELDS, П2).
import type { JSX } from 'preact';
import type { BookScene, SceneTiming } from '../../../api/models';
import { IconClock } from '../../../app/icons';
import { t, tf } from '../../../app/i18n';
import { FullTextNotice } from '../FullTextNotice';
import { readUnitField, targets } from '../draftFields';
import { fieldLabel } from '../draftLabels';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';
import { readonlyField, sectionLabel } from './parts';

export function UnitFields({ form, bookId, chapterId: chId, scene: sc, unitIndex, timings, onChanged }: {
  form: FieldForm;
  bookId: string;
  chapterId: string | null | undefined;
  scene: BookScene;
  /** Position inside the scene; clamped to its units. */
  unitIndex: number;
  /** Unit times as they are on the waveform now — a drag gives a new object. */
  timings: SceneTiming | null;
  /** The voice text was rebuilt: read the book again. */
  onChanged: () => void;
}): JSX.Element | null {
  const units = sc.units ?? [];
  const idx = Math.max(0, Math.min(unitIndex, units.length - 1));
  const u = units[idx];
  if (!u) return null;
  const out: JSX.Element[] = [];
  // Counter on the left, duration on the right — balanced section header.
  // Duration = the current unit's timing (end − start); it tracks waveform
  // drags live.
  const unitTiming = timings?.units?.[idx];
  // Match the waveform labels exactly (they truncate tenths — formatMs uses
  // Math.floor(ms % 1000 / 100)), so the header duration equals what the
  // user reads as end − start on the waveform. Rounding here caused a 0.1 gap.
  const durTenths = unitTiming
    ? Math.max(0, Math.floor((unitTiming.end_ms ?? 0) / 100) - Math.floor((unitTiming.start_ms ?? 0) / 100))
    : 0;
  out.push(
    <div class="edit-section edit-section--row">
      <span class="edit-section__label">{tf('edit_unit_label', idx + 1, units.length)}</span>
      <span class="edit-section__meta">
        <IconClock width={14} height={14} />
        {tf('edit_unit_duration', (durTenths / 10).toFixed(1))}
      </span>
    </div>
  );
  out.push(readonlyField('id', u.id ?? ''));
  out.push(readonlyField(t('field_type'), u.type ?? ''));
  // A unit without an id cannot be addressed: its fields would land in the scene.
  const target = chId && sc.scene_id && u.id ? targets.unit(chId, sc.scene_id, u.id) : null;
  const field = (key: string): JSX.Element => target
    ? <InputCard key={draftKey(target, key)} form={form} target={target} field={key} server={readUnitField(u, key)} />
    : readonlyField(fieldLabel('unit:', key), readUnitField(u, key));
  out.push(
    field('text'),
    <FullTextNotice key={`full-text:${chId ?? ''}/${sc.scene_id}`} bookId={bookId} chapterId={chId ?? ''} scene={sc} onChanged={onChanged} />,
  );
  out.push(sectionLabel(t('edit_section_audio')));
  out.push(field('audio.speaker'), field('audio.text'));
  out.push(sectionLabel(t('edit_section_image')));
  out.push(field('image.negative'));
  return <>{out}</>;
}
