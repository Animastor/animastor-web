// The property tabs of the editor (propertyTabs) — Global is the first level
// (mirrors the top-level book metadata in the JSON), then Chapter → Scene →
// Audio → Unit («Модуль») → Heroes/Locations. The default is the unit, like
// EditFragment (DEFAULT_TAB of editorPlace). Task 7 of EDITOR_LAYOUT_V2.md §12
// removes the tabs together with this module.
export const TABS = ['edit_global_tab', 'edit_chapter_tab', 'edit_scene', 'edit_audio', 'edit_units_tab', 'edit_heroes_tab', 'edit_locations_tab'] as const;
export const GLOBAL_TAB = 0;
export const CHAPTER_TAB = 1;
export const SCENE_TAB = 2;
export const AUDIO_TAB = 3;
export const UNITS_TAB = 4;
export const HEROES_TAB = 5;
export const LOCATIONS_TAB = 6;
