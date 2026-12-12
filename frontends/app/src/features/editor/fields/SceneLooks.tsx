// Scene tab — the look of every participant that has looks: «as in the
// chapter» / base / a named look. An immediate action (POST /looks/assign),
// not part of the scene draft.
import { tf, t } from '../../../app/i18n';
import type { BookChapter, BookData, BookScene } from '../../../api/models';
import { BASE_LOOK, findLook, orderHeroes, resolveLook } from '../../heroes/heroModel';

/** `lookId` null — «as in the chapter». */
export type AssignSceneLook = (chapterId: string, sceneId: string, heroId: string, lookId: string | null) => void;

export function SceneLooks({ heroes, chapter: ch, scene: sc, busy, onAssign }: {
  heroes: BookData['heroes'];
  chapter: BookChapter | undefined;
  scene: BookScene;
  busy: boolean;
  onAssign: AssignSceneLook;
}) {
  const chId = ch?.chapter_id;
  const scId = sc.scene_id;
  const withLooks = orderHeroes(heroes).filter((h) => (sc.participants ?? []).includes(h.id) && h.passport && (h.looks ?? []).length > 0);
  if (!chId || !scId || withLooks.length === 0) return null;
  return (
    <div class="edit-scene-looks">
      {withLooks.map((h) => {
        const inherited = resolveLook(h, ch, null);
        const inheritedName = inherited && inherited.look_id !== BASE_LOOK ? (findLook(h, inherited.look_id)?.label ?? inherited.look_id) : t('look_base');
        return (
          <label class="edit-field" key={h.id}>
            <span class="edit-field__label">{tf('scene_look_label', h.name || h.id)}</span>
            <select class="select" value={sc.looks?.[h.id] ?? ''} disabled={busy}
              onChange={(e) => {
                const value = (e.target as HTMLSelectElement).value;
                onAssign(chId, scId, h.id, value === '' ? null : value);
              }}>
              <option value="">{tf('scene_look_inherit', inheritedName)}</option>
              <option value={BASE_LOOK}>{t('look_base')}</option>
              {(h.looks ?? []).map((l) => <option key={l.id} value={l.id}>{l.label || l.id}</option>)}
            </select>
          </label>
        );
      })}
    </div>
  );
}
