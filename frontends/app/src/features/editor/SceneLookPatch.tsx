// «Сцена» — «passport in this scene» blocks (VBOOK_FORMAT_V4.md §4a.4).
// Every field is a draft key `look_patch.<hero>.<field>`; the component keeps
// only the order of the blocks and the hero id being typed. While the id is not
// valid the values stand under a `?n` id: they stay in the draft, and Save asks
// for the hero.
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { BookScene } from '../../api/models';
import { t, tf } from '../../app/i18n';
import { HERO_ID_RE } from '../heroes/heroModel';
import { LOOK_PATCH_FIELDS, NO_HERO_PREFIX, lookPatchText } from '../heroes/sceneLooks';
import { FieldConflict, issueProps } from './DraftControls';
import { parseLookPatchKey } from './draftFields';
import { fieldLabel } from './draftLabels';
import { draftEntries, fieldValue, setField } from './draftStore';
import { LOOK_PATCH_PREFIX } from './sceneSave';

interface Row { id: string; text: string }
const rowOf = (id: string): Row => ({ id, text: id.startsWith(NO_HERO_PREFIX) ? '' : id });

/** `limit` — how many heroes take part in the scene (null — unknown). */
export function SceneLookPatch({ target, scene, limit }: { target: string; scene: BookScene; limit: number | null }): JSX.Element {
  const [rows, setRows] = useState<Row[]>([]);

  const server = (id: string, f: string): string =>
    lookPatchText((scene.look_patch?.[id] as Record<string, string | string[] | null> | null | undefined)?.[f]);
  const keyOf = (id: string, f: string): string => `${LOOK_PATCH_PREFIX}${id}.${f}`;
  const valueOf = (id: string, f: string): string => fieldValue(target, keyOf(id, f), server(id, f));
  const set = (id: string, f: string, v: string): void => setField(target, keyOf(id, f), v, server(id, f));
  const filled = (id: string): boolean => LOOK_PATCH_FIELDS.some((f) => valueOf(id, f).trim() !== '');

  const known = new Set(Object.keys(scene.look_patch ?? {}));
  for (const key of Object.keys(draftEntries.value[target] ?? {})) {
    const look = parseLookPatchKey(key);
    if (look) known.add(look.heroId);
  }
  const shown: Row[] = [...rows, ...[...known].filter((id) => !rows.some((r) => r.id === id) && filled(id)).map(rowOf)];
  const freeId = (): string => {
    let n = 1;
    while (shown.some((r) => r.id === `${NO_HERO_PREFIX}${n}`)) n += 1;
    return `${NO_HERO_PREFIX}${n}`;
  };
  // One free block at the end, while there are heroes left for it.
  const last = shown[shown.length - 1];
  const used = (r: Row): boolean => !r.id.startsWith(NO_HERO_PREFIX) && filled(r.id);
  if (!last || (used(last) && (limit === null || shown.filter(used).length < limit))) shown.push(rowOf(freeId()));

  const rename = (i: number, text: string): void => {
    const was = shown[i].id;
    const id = text.trim();
    const valid = HERO_ID_RE.test(id) && !shown.some((r, j) => j !== i && r.id === id);
    const next = valid ? id : was.startsWith(NO_HERO_PREFIX) ? was : freeId();
    if (next !== was) {
      for (const f of LOOK_PATCH_FIELDS) {
        const v = valueOf(was, f);
        set(was, f, '');
        set(next, f, v);
      }
    }
    setRows(shown.map((r, j) => (j === i ? { id: next, text } : r)));
  };

  return (
    <div class="edit-overrides">
      {limit !== null && <div class="edit-overrides__hint">{tf('overrides_limit_hint', limit)}</div>}
      {shown.map((row, i) => (
        <div class="edit-card edit-card--override" key={i}>
          <div class="edit-field">
            <label class="edit-field__label">{t('field_character_id')}</label>
            <input class="edit-field__input" type="text" data-draft-part="look" value={row.text}
              onInput={(e) => rename(i, (e.target as HTMLInputElement).value)} />
          </div>
          {LOOK_PATCH_FIELDS.map((f) => {
            const key = keyOf(row.id, f);
            return (
              <div class="edit-field" key={f}>
                <label class="edit-field__label">{fieldLabel(target, `${LOOK_PATCH_PREFIX}${NO_HERO_PREFIX}.${f}`)}</label>
                <textarea class="edit-field__input edit-field__input--area" rows={3} data-draft-key={`${target}|${key}`} value={valueOf(row.id, f)} {...issueProps(target, key)}
                  onInput={(e) => {
                    setRows(shown);
                    set(row.id, f, (e.target as HTMLTextAreaElement).value);
                  }} />
                <FieldConflict target={target} field={key} />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
