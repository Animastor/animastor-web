// Locations tab — a card per location of the book.
import type { JSX } from 'preact';
import { EntityDeleteButton } from '@animastor/web-editor';
import type { BookData } from '../../../api/models';
import { editorPorts } from '../../../app/editorAdapters';
import { t } from '../../../app/i18n';
import { LOCATION_ENV_KEYS, bookLocations, targets } from '../draftFields';
import { InputCard, draftKey } from './InputCard';
import type { FieldForm } from './InputCard';

export function LocationsFields({ form, bookData, onDelete }: {
  form: FieldForm;
  bookData: BookData | null;
  onDelete: (locationId: string) => void;
}): JSX.Element {
  const entries = Object.entries(bookLocations(bookData));
  if (entries.length === 0) return <div class="edit-empty-inline">{t('edit_no_locations')}</div>;
  return (
    <>
      {entries.map(([locId, loc]) => {
        const target = targets.location(locId);
        const env = loc?.environment;
        const field = (key: string, server: string): JSX.Element =>
          <InputCard key={draftKey(target, key)} form={form} target={target} field={key} server={server} />;
        return (
          <div key={locId}>
            <div class="edit-card">
              <div class="edit-card__head">
                <EntityDeleteButton ports={editorPorts} onClick={() => onDelete(locId)} />
                <span class="edit-card__title">{locId}</span>
              </div>
              {field('name', loc?.name ?? '')}
              {field('description', loc?.description ?? '')}
              <div class="edit-section">{t('field_environment')}</div>
              {LOCATION_ENV_KEYS.map((k) => field(`environment.${k}`, env?.[k] ?? ''))}
            </div>
          </div>
        );
      })}
    </>
  );
}
