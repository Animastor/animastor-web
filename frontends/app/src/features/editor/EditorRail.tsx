// The buttons of the editor (EDITOR_LAYOUT_V2.md §3): «кадр» opens a sheet or
// the inspector, «книга» — a full-screen view. A page has no «кадр» group, a
// scene without units has no «Модуль».
import type { JSX } from 'preact';
import { t } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import { IconChapter, IconImage, IconLibrary, IconPeople, IconPlace, IconScene, IconVolumeUp } from '../../app/icons';
import type { IconProps } from '../../app/icons';
import { openBookScreen } from './bookScreen';
import { draftEntries } from './draftStore';
import { openFrame } from './editorPlace';
import { unsavedButtons } from './frames';
import type { BookButtonId, FrameId } from './frames';
import { ActionRail } from './ui/ActionRail';
import type { ActionRailItem } from './ui/ActionRail';

export const FRAME_LABELS: Record<FrameId, StrKey> = {
  unit: 'edit_units_tab', scene: 'edit_scene', audio: 'edit_audio', chapter: 'edit_chapter_tab',
};
const FRAME_ICONS: Record<FrameId, (p: IconProps) => JSX.Element> = {
  unit: IconImage, scene: IconScene, audio: IconVolumeUp, chapter: IconChapter,
};
const BOOK_BUTTONS: ReadonlyArray<[BookButtonId, StrKey, (p: IconProps) => JSX.Element]> = [
  ['heroes', 'edit_heroes_tab', IconPeople], ['locations', 'edit_locations_tab', IconPlace], ['book', 'edit_tabs_global_book', IconLibrary],
];

/** The buttons of «кадр» for the current unit; none on a page. */
export function framesOf(item: { kind: 'page' } | { kind: 'unit'; unit: unknown } | null): readonly FrameId[] {
  if (item?.kind !== 'unit') return [];
  return item.unit ? ['unit', 'scene', 'audio', 'chapter'] : ['scene', 'audio', 'chapter'];
}

export function EditorRail({ frames, active, at, orientation, hidden }: {
  frames: readonly FrameId[];
  /** The frame button whose place is open. */
  active: FrameId | null;
  at: { chapterId: string; sceneId: string; unitId: string } | null;
  orientation: 'horizontal' | 'vertical';
  hidden?: boolean;
}): JSX.Element {
  const unsaved = unsavedButtons(draftEntries.value, at);
  const items: ActionRailItem[] = [
    ...frames.map((id): ActionRailItem => {
      const Icon = FRAME_ICONS[id];
      return { id, label: t(FRAME_LABELS[id]), icon: <Icon />, group: 'frame', active: id === active, unsaved: unsaved.has(id) };
    }),
    ...BOOK_BUTTONS.map(([id, label, Icon]): ActionRailItem => ({ id, label: t(label), icon: <Icon />, group: 'book', unsaved: unsaved.has(id) })),
  ];
  const onSelect = (id: string): void => {
    const button = BOOK_BUTTONS.find(([kind]) => kind === id);
    if (button) openBookScreen({ kind: button[0] });
    else openFrame.value = id as FrameId;
  };
  return <ActionRail items={items} onSelect={onSelect} orientation={orientation} hidden={hidden} ariaLabel={t('rail_label')} />;
}
