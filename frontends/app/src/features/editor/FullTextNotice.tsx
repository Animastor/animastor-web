// «Текст озвучки правился вручную…» (EDITOR_LAYOUT_V2.md §6.6). The server
// keeps a manual audio.full_text when the units change; here it says that the
// two texts differ and offers to rebuild the voice text — only by this command.
import { useState } from 'preact/hooks';
import { IconWarning } from '../../app/icons';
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

export function FullTextNotice(props: {
  bookId: string; chapterId: string; scene: BookScene; onChanged: () => void;
  /** One line: the quick block. */
  compact?: boolean;
}) {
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
      markBookStale(); // the re-read below may fail: the next save reads the book first
      setConfirm(false);
      props.onChanged();
    } catch (e) {
      setError((e as { code?: string }).code === 'no_unit_text' ? t('full_text_no_unit_text') : pageErrorText(e));
    } finally { setBusy(false); }
  };

  const button = (cls: string, text: string) => (
    <button type="button" class={cls} aria-label={t('full_text_rebuild')} disabled={unsaved || saving.value || busy}
      onClick={() => { setError(null); setConfirm(true); }}>{text}</button>
  );
  return (
    <div class={'full-text-notice' + (props.compact ? ' full-text-notice--compact' : '')} role="note">
      {props.compact ? (<>
        <IconWarning width={16} height={16} />
        <span class="full-text-notice__text" title={t('full_text_manual')}>{t(unsaved ? 'full_text_save_first' : 'full_text_manual_short')}</span>
        {button('full-text-notice__link', t('full_text_rebuild_short'))}
      </>) : (<>
        <div>{t('full_text_manual')}</div>
        <div class="full-text-notice__row">
          {button('btn btn--outlined', t('full_text_rebuild'))}
          {unsaved && <span class="full-text-notice__hint">{t('full_text_save_first')}</span>}
        </div>
      </>)}
      {confirm && (
        <ConfirmDialog title={t('full_text_rebuild')} message={t('full_text_rebuild_confirm')} confirmText={t('full_text_rebuild')}
          busy={busy} error={error} onConfirm={() => void run()} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}
