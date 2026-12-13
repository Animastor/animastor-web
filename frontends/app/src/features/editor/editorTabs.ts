// The property tabs of the editor (propertyTabs) — Global is the first level
// (mirrors the top-level book metadata in the JSON), then Chapter → Scene →
// Audio → Unit («Модуль») → Heroes/Locations. The default is the unit, like
// EditFragment (DEFAULT_TAB of editorPlace). Global, Heroes and Locations have
// no content here: their tabs open the full-screen views (bookScreen). Task 7 of EDITOR_LAYOUT_V2.md §12
// removes the tabs together with this module.
import type { FrameId } from './frames';

export const TABS = ['edit_global_tab', 'edit_chapter_tab', 'edit_scene', 'edit_audio', 'edit_units_tab', 'edit_heroes_tab', 'edit_locations_tab'] as const;
export const GLOBAL_TAB = 0;
export const CHAPTER_TAB = 1;
export const SCENE_TAB = 2;
export const AUDIO_TAB = 3;
export const UNITS_TAB = 4;
export const HEROES_TAB = 5;
export const LOCATIONS_TAB = 6;
export const SCREEN_OF_TAB: Partial<Record<number, 'book' | 'heroes' | 'locations'>> = {
  [GLOBAL_TAB]: 'book', [HEROES_TAB]: 'heroes', [LOCATIONS_TAB]: 'locations',
};
export const FRAME_OF_TAB: ReadonlyArray<FrameId | null> = [null, 'chapter', 'scene', 'audio', 'unit', null, null];
