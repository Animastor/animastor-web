// The dialogs of useEntityDialogs; at most one of them is open.
import { useState } from 'preact/hooks';
import { DeleteConfirmDialog, ENTITY_SCHEMAS, EntityEditorDialog, StructureAddDialog } from '@animastor/web-editor';
import type { StructureParentOption } from '@animastor/web-editor';
import type { BookChapter } from '../../api/models';
import { editorPorts } from '../../app/editorAdapters';
import { t, tf } from '../../app/i18n';
import { Modal } from '../../lib/ui';
import { position as positionSignal } from '../../state/positionStore';
import { targets } from './draftFields';
import { countTargets } from './draftStore';
import type { useEntityDialogs } from './hooks/useEntityDialogs';
import { structureTargets } from './structureTarget';

const withDraftWarning = (message: string, match: (key: string) => boolean, feminine = false): string => {
  const n = countTargets(match);
  const key = feminine ? 'draft_delete_warning_f' : 'draft_delete_warning';
  return n > 0 ? `${message} ${tf(key, n)}` : message;
};

/** «Добавить модуль» — same form as StructureAddDialog, but without the name
 *  field: POST …/units accepts only `id` (and `after_unit_id`), so a typed name
 *  would be lost. */
function StructureAddUnitDialog({ id, scenes, defaultSceneId, busy, error, onSave, onClose }: {
  id: string;
  scenes: StructureParentOption[];
  defaultSceneId: string | null;
  busy: boolean;
  error: string | null;
  onSave: (values: { chapterId: string | null; sceneId: string | null; title: string }) => void;
  onClose: () => void;
}) {
  const [sceneId, setSceneId] = useState(defaultSceneId ?? scenes[0]?.id ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const handleSave = () => {
    if (!sceneId) { setFormError(t('structure_parent_required')); return; }
    setFormError(null);
    onSave({ chapterId: null, sceneId, title: '' });
  };
  return (
    <Modal title={t('structure_add_unit')} onClose={onClose} footer={
      <>
        <button type="button" class="btn btn--outlined" disabled={busy} onClick={onClose}>{t('dialog_cancel')}</button>
        <button type="button" class="btn" disabled={busy} onClick={handleSave}>
          {busy ? t('edit_saving') : t('edit_save')}
        </button>
      </>
    }>
      <div class="entity-form">
        <div class="edit-field">
          <label class="edit-field__label" for="structure-id">{t('entity_id')}</label>
          <input id="structure-id" class="edit-field__input" type="text" value={id} readOnly />
          <span class="entity-form__hint">{t('structure_id_hint')}</span>
        </div>
        <div class="edit-field">
          <label class="edit-field__label" for="structure-scene">{t('field_scene_title')}</label>
          <select
            id="structure-scene"
            class="edit-field__input"
            value={sceneId}
            onChange={(e) => setSceneId((e.target as HTMLSelectElement).value)}
          >
            {scenes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        {(formError || error) && <div class="entity-form__error">{(formError ?? error) as string}</div>}
      </div>
    </Modal>
  );
}

export function EditorDialogs({ dialogs, chapters }: { dialogs: ReturnType<typeof useEntityDialogs>; chapters: BookChapter[] }) {
  const {
    entityAddKind, deleteTarget, structureAddKind, structurePreviewId, structureDelete, entityBusy, entityError,
    entityExistingIds, structureChapters, structureScenes,
    closeDialog, saveEntity, confirmDeleteEntity, saveStructure, confirmDeleteStructure,
  } = dialogs;
  return (
    <>
      {/* Entity add dialog (Characters / Locations / Voices tables) — schema-
          driven reusable form; save closes it and refreshes the table. */}
      {entityAddKind && (
        <EntityEditorDialog
          ports={editorPorts}
          schema={ENTITY_SCHEMAS[entityAddKind]}
          existingIds={entityExistingIds}
          busy={entityBusy}
          error={entityError}
          onSave={(values) => void saveEntity(entityAddKind, values)}
          onClose={closeDialog}
        />
      )}

      {/* Entity delete confirmation — destructive actions never fire without
          explicit confirmation; the text is per-entity (character/location/voice). */}
      {deleteTarget && (
        <DeleteConfirmDialog
          ports={editorPorts}
          title={t(ENTITY_SCHEMAS[deleteTarget.kind].deleteTitleKey)}
          message={withDraftWarning(t(ENTITY_SCHEMAS[deleteTarget.kind].deleteConfirmKey), (key) => key === targets.location(deleteTarget.id), deleteTarget.kind === 'location')}
          busy={entityBusy}
          error={entityError}
          onConfirm={() => void confirmDeleteEntity()}
          onClose={closeDialog}
        />
      )}

      {/* Structure add dialog (chapters / scenes / units) — readonly id preview
          + optional parent dropdown (scene→chapter, unit→scene, pre-filled with
          the current selection) + title. The parent is the explicit user choice;
          the server anchors the insert point. */}
      {structureAddKind && structureAddKind !== 'unit' && (
        <StructureAddDialog
          ports={editorPorts}
          kind={structureAddKind}
          id={structurePreviewId}
          chapters={structureChapters}
          scenes={structureScenes}
          defaultChapterId={positionSignal.value.chapterId}
          defaultSceneId={positionSignal.value.sceneId}
          busy={entityBusy}
          error={entityError}
          onSave={(values) => void saveStructure(structureAddKind, values)}
          onClose={closeDialog}
        />
      )}
      {structureAddKind === 'unit' && (
        <StructureAddUnitDialog
          id={structurePreviewId}
          scenes={structureScenes}
          defaultSceneId={positionSignal.value.sceneId}
          busy={entityBusy}
          error={entityError}
          onSave={(values) => void saveStructure('unit', values)}
          onClose={closeDialog}
        />
      )}

      {/* Structure delete confirmation — chapter/scene/unit (destructive). */}
      {structureDelete && (
        <DeleteConfirmDialog
          ports={editorPorts}
          title={t(structureDelete.kind === 'chapter' ? 'structure_delete_chapter' : structureDelete.kind === 'scene' ? 'structure_delete_scene' : 'structure_delete_unit')}
          message={withDraftWarning(
            t(structureDelete.kind === 'chapter' ? 'structure_delete_chapter_confirm' : structureDelete.kind === 'scene' ? 'structure_delete_scene_confirm' : 'structure_delete_unit_confirm'),
            structureTargets(chapters, structureDelete),
            structureDelete.kind !== 'unit',
          )}
          busy={entityBusy}
          error={entityError}
          onConfirm={() => void confirmDeleteStructure()}
          onClose={closeDialog}
        />
      )}
    </>
  );
}
