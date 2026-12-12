// The dialogs of useEntityDialogs; at most one of them is open.
import { DeleteConfirmDialog, ENTITY_SCHEMAS, EntityEditorDialog, StructureAddDialog } from '@animastor/web-editor';
import type { BookChapter } from '../../api/models';
import { editorPorts } from '../../app/editorAdapters';
import { t, tf } from '../../app/i18n';
import { position as positionSignal } from '../../state/positionStore';
import { targets } from './draftFields';
import { countTargets } from './draftStore';
import type { useEntityDialogs } from './hooks/useEntityDialogs';
import { structureTargets } from './structureTarget';

const withDraftWarning = (message: string, match: (key: string) => boolean): string => {
  const n = countTargets(match);
  return n > 0 ? `${message} ${tf('draft_delete_warning', n)}` : message;
};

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
          message={withDraftWarning(t(ENTITY_SCHEMAS[deleteTarget.kind].deleteConfirmKey), (key) => key === targets.location(deleteTarget.id))}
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
      {structureAddKind && (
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

      {/* Structure delete confirmation — chapter/scene/unit (destructive). */}
      {structureDelete && (
        <DeleteConfirmDialog
          ports={editorPorts}
          title={t(structureDelete.kind === 'chapter' ? 'structure_delete_chapter' : structureDelete.kind === 'scene' ? 'structure_delete_scene' : 'structure_delete_unit')}
          message={withDraftWarning(
            t(structureDelete.kind === 'chapter' ? 'structure_delete_chapter_confirm' : structureDelete.kind === 'scene' ? 'structure_delete_scene_confirm' : 'structure_delete_unit_confirm'),
            structureTargets(chapters, structureDelete),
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
