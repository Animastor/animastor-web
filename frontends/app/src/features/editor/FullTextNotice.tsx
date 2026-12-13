// «Текст озвучки правился вручную…» (EDITOR_LAYOUT_V2.md §6.6). The server
// keeps a manual audio.full_text when the units change; here it says that the
// two texts differ and offers to rebuild the voice text — only by this command.
import { useState } from 'preact/hooks';
import { t } from '../../app/i18n';
import { rebuildFullText } from '../../api/vbookApi';
import type { BookScene } from '../../api/models';
import { ConfirmDialog } from '../pages/PageCommands';
import { pageErrorText } from '../pages/pageFields';
import { parseTarget } from './draftFields';
import { draftEntries, markBookStale } from './draftStore';
import { saving } from './draftSave';

/** Unsaved unit texts or the voice text of the scene: the server would rebuild from older ones. */
function hasUnsavedText(chapterId: string, sceneId: string): boolean {
  return Object.entries(draftEntries.value).some(([key, fields]) => {
    const p = parseTarget(key);
    if (p.chapterId !== chapterId || p.sceneId !== sceneId) return false;
    return (p.kind === 'unit' && 'text' in fields) || (p.kind === 'scene' && 'audio.full_text' in fields);
  });
}

export function FullTextNotice(props: { bookId: string; chapterId: string; scene: BookScene; onChanged: () => void }) {
  const { bookId, chapterId, scene } = props;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // true, null (a dialogue scene) and absent (an older backend) → nothing to offer
  if (scene.full_text_in_sync !== false || !scene.scene_id) return null;
  const sceneId = scene.scene_id;
  const unsaved = hasUnsavedText(chapterId, sceneId);

  const run = async () => {
    setBusy(true); setError(null);
    try {
      await rebuildFullText(bookId, chapterId, sceneId);
      markBookStale(); // the re-read below may fail: the next «Сохранить» reads the book first
      setConfirm(false);
      props.onChanged();
    } catch (e) {
      setError((e as { code?: string }).code === 'no_unit_text' ? t('full_text_no_unit_text') : pageErrorText(e));
    } finally { setBusy(false); }
  };

  return (
    <div class="full-text-notice" role="note">
      <div>{t('full_text_manual')}</div>
      <div class="full-text-notice__row">
        <button type="button" class="btn btn--outlined" disabled={unsaved || saving.value || busy}
          onClick={() => { setError(null); setConfirm(true); }}>{t('full_text_rebuild')}</button>
        {unsaved && <span class="full-text-notice__hint">{t('full_text_save_first')}</span>}
      </div>
      {confirm && (
        <ConfirmDialog title={t('full_text_rebuild')} message={t('full_text_rebuild_confirm')} confirmText={t('full_text_rebuild')}
          busy={busy} error={error} onConfirm={() => void run()} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}
