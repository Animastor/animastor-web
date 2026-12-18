// Page text layer (VBOOK_FORMAT_V5.md §6.5, VBOOK_V5_API.md §3):
//  - the eight fonts and their human names;
//  - the allowed values of every text_layer field;
//  - the #rrggbb check of a custom colour.
// The server owns defaults and normalisation: nothing here computes a layer.
import type {
  TextLayerAlign, TextLayerEffect, TextLayerFont, TextLayerWeight, TextLayerZone, TextRendering,
} from '../../api/models';
import { t } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';

/** The eight font ids in the documented order. */
export const TEXT_FONT_IDS: readonly TextLayerFont[] = [
  'pt-serif', 'pt-sans', 'old-standard', 'cormorant-garamond',
  'playfair', 'lora', 'alegreya', 'ruslan',
];

export const TEXT_WEIGHTS: readonly TextLayerWeight[] = ['regular', 'bold'];
export const TEXT_ZONES: readonly TextLayerZone[] = ['top', 'center', 'bottom'];
export const TEXT_ALIGNS: readonly TextLayerAlign[] = ['left', 'center', 'right'];
export const TEXT_EFFECTS: readonly TextLayerEffect[] = ['auto', 'none', 'shadow', 'plate'];
export const TEXT_LAYER_SIZE_MIN = 0.02;
export const TEXT_LAYER_SIZE_MAX = 0.2;

const FONT_KEYS: Record<TextLayerFont, StrKey> = {
  'pt-serif': 'page_text_font_pt_serif',
  'pt-sans': 'page_text_font_pt_sans',
  'old-standard': 'page_text_font_old_standard',
  'cormorant-garamond': 'page_text_font_cormorant_garamond',
  'playfair': 'page_text_font_playfair',
  'lora': 'page_text_font_lora',
  'alegreya': 'page_text_font_alegreya',
  'ruslan': 'page_text_font_ruslan',
};

const WEIGHT_KEYS: Record<TextLayerWeight, StrKey> = {
  regular: 'page_text_weight_regular',
  bold: 'page_text_weight_bold',
};

const ZONE_KEYS: Record<TextLayerZone, StrKey> = {
  top: 'page_text_zone_top',
  center: 'page_text_zone_center',
  bottom: 'page_text_zone_bottom',
};

const ALIGN_KEYS: Record<TextLayerAlign, StrKey> = {
  left: 'page_text_align_left',
  center: 'page_text_align_center',
  right: 'page_text_align_right',
};

const EFFECT_KEYS: Record<TextLayerEffect, StrKey> = {
  auto: 'page_text_auto',
  none: 'page_text_effect_none',
  shadow: 'page_text_effect_shadow',
  plate: 'page_text_effect_plate',
};

const RENDERING_KEYS: Record<'profile' | TextRendering, StrKey> = {
  profile: 'page_text_rendering_profile',
  overlay: 'page_text_rendering_overlay',
  model: 'page_text_rendering_model',
};

export const fontLabel = (font: TextLayerFont): string => t(FONT_KEYS[font] ?? 'page_text_font');
export const weightLabel = (weight: TextLayerWeight): string => t(WEIGHT_KEYS[weight]);
export const zoneLabel = (zone: TextLayerZone): string => t(ZONE_KEYS[zone]);
export const alignLabel = (align: TextLayerAlign): string => t(ALIGN_KEYS[align]);
export const effectLabel = (effect: TextLayerEffect): string => t(EFFECT_KEYS[effect]);
export const renderingLabel = (rendering: TextRendering | null): string => t(RENDERING_KEYS[rendering ?? 'profile']);

/** A custom colour of the contract: `#rrggbb` (the server lower-cases it). */
export const isHexColor = (value: string): boolean => /^#[0-9a-f]{6}$/i.test(value);

/** A numeric size of the contract: a share of the page height in [0.02, 0.2]. */
export const isTextSize = (value: number): boolean =>
  Number.isFinite(value) && value >= TEXT_LAYER_SIZE_MIN && value <= TEXT_LAYER_SIZE_MAX;
