// Locations of the book: the list and the card of one location.
import type { JSX } from 'preact';
import { EntityDeleteButton } from '@animastor/web-editor';
import type { BookData } from '../../../api/models';
import { editorPorts } from '../../../app/editorAdapters';
import { t } from '../../../app/i18n';
import { IconChevronRight } from '../../../app/icons';
import { LOCATION_ENV_KEYS, bookLocations, targets } from '../draftFields';
import { fieldValue } from '../draftStore';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';

/** The name as typed, like everywhere on the screen; without one — the id. */
export const locationTitle = (bookData: BookData | null, id: string): string =>
  fieldValue(targets.location(id), 'name', bookLocations(bookData)[id]?.name ?? '').trim() || id;

export function LocationsList({ bookData, onOpen }: {
  bookData: BookData | null;
  onOpen: (locationId: string, from: HTMLElement) => void;
}): JSX.Element {
  const entries = Object.entries(bookLocations(bookData));
  if (entries.length === 0) return <div class="edit-empty-inline">{t('edit_no_locations')}</div>;
  return (
    <div class="location-list">
      {entries.map(([id, loc]) => {
        const description = fieldValue(targets.location(id), 'description', loc?.description ?? '').trim();
        return (
          <button key={id} type="button" class="location-row" data-entity-id={id} onClick={(e) => onOpen(id, e.currentTarget)}>
            <span class="location-row__text">
              <span class="location-row__name">{locationTitle(bookData, id)}</span>
              <span class="location-row__id">{id}</span>
              {description !== '' && <span class="location-row__desc">{description}</span>}
            </span>
            <IconChevronRight width={20} height={20} />
          </button>
        );
      })}
    </div>
  );
}

export function LocationCard({ form, bookData, id, onDelete }: {
  form: FieldForm;
  bookData: BookData | null;
  id: string;
  onDelete: (locationId: string) => void;
}): JSX.Element {
  const loc = bookLocations(bookData)[id];
  const target = targets.location(id);
  const env = loc?.environment;
  const field = (key: string, server: string): JSX.Element =>
    <InputCard key={draftKey(target, key)} form={form} target={target} field={key} server={server} />;
  return (
    <div class="edit-card">
      <div class="edit-card__head">
        <EntityDeleteButton ports={editorPorts} onClick={() => onDelete(id)} />
        <span class="edit-card__title">{id}</span>
      </div>
      {field('name', loc?.name ?? '')}
      {field('description', loc?.description ?? '')}
      <div class="edit-section">{t('field_environment')}</div>
      {LOCATION_ENV_KEYS.map((k) => field(`environment.${k}`, env?.[k] ?? ''))}
    </div>
  );
}
