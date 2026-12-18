// «Надпись» — the text layer of a page (VBOOK_FORMAT_V5.md §6.5,
// VBOOK_V5_API.md §3). Every control sends ONLY its own field as a partial
// `text_layer` patch; reset sends `text_layer: null`; the mode sends
// `text_rendering`. The server keeps the full layer and its defaults — the
// panel shows exactly what the server returned and never computes a layer.
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { BookPage, TextLayer, TextRendering, TextLayerFont, TextLayerWeight, TextLayerZone, TextLayerAlign, TextLayerEffect } from '../../api/models';
import { patchPage } from '../../api/vbookApi';
import type { PageFields } from '../../api/vbookApi';
import { t } from '../../app/i18n';
import { pageErrorText } from './pageFields';
import {
  TEXT_ALIGNS, TEXT_EFFECTS, TEXT_FONT_IDS, TEXT_LAYER_SIZE_MAX, TEXT_LAYER_SIZE_MIN,
  TEXT_WEIGHTS, TEXT_ZONES, alignLabel, effectLabel, fontLabel, isHexColor, isTextSize,
  renderingLabel, weightLabel, zoneLabel,
} from './pageTextLayer';

const sliderSeed = 0.1;

export function PageTextLayer({ bookId, page, onChanged }: {
  bookId: string;
  page: BookPage;
  /** Re-read the book / image states after a change (new ?v= of the page picture). */
  onChanged: () => void;
}): JSX.Element | null {
  const layer = page.text_layer;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [colorText, setColorText] = useState('');
  const [colorInvalid, setColorInvalid] = useState(false);

  // The colour field is free text while it is typed; it follows the server
  // value again whenever the page or its returned colour changes.
  useEffect(() => {
    setColorText(layer && layer.color !== 'auto' ? layer.color : '');
    setColorInvalid(false);
  }, [page.page_id, layer?.color]);

  if (!layer) return null;

  const apply = async (fields: PageFields): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await patchPage(bookId, page.page_id, fields, page.rev == null ? {} : { if_rev: page.rev });
      onChanged();
    } catch (e) {
      setError(pageErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const layerPatch = (patch: Partial<TextLayer>): void => { void apply({ text_layer: patch }); };
  const rendering = page.text_rendering ?? 'profile';

  const onColorInput = (value: string): void => {
    setColorText(value);
    const v = value.trim();
    if (v === '') { setColorInvalid(false); return; }
    if (!isHexColor(v)) { setColorInvalid(true); return; }
    setColorInvalid(false);
    if (v !== (layer.color === 'auto' ? '' : layer.color)) layerPatch({ color: v });
  };

  const sizeValue = typeof layer.size === 'number' ? layer.size : sliderSeed;
  const sizeAuto = layer.size === 'auto';

  return (
    <section class="quick-field page-text-layer" data-page-text-layer={page.page_id} aria-label={t('page_text_layer')} aria-busy={busy}>
      <div class="quick-field__head quick-field__head--static">
        <span class="quick-field__label">{t('page_text_layer')}</span>
      </div>
      <div class="page-text-layer__body">
        <label class="page-text-layer__row">
          <span class="page-text-layer__label">{t('page_text_font')}</span>
          <select class="select" data-text-layer="font" disabled={busy} value={layer.font}
            onChange={(e) => layerPatch({ font: (e.currentTarget as HTMLSelectElement).value as TextLayerFont })}>
            {TEXT_FONT_IDS.map((id) => <option key={id} value={id}>{fontLabel(id)}</option>)}
          </select>
        </label>
        <div class="page-text-layer__row">
          <label class="page-text-layer__row page-text-layer__row--inline">
            <span class="page-text-layer__label">{t('page_text_weight')}</span>
            <select class="select" data-text-layer="weight" disabled={busy} value={layer.weight}
              onChange={(e) => layerPatch({ weight: (e.currentTarget as HTMLSelectElement).value as TextLayerWeight })}>
              {TEXT_WEIGHTS.map((id) => <option key={id} value={id}>{weightLabel(id)}</option>)}
            </select>
          </label>
          <label class="page-text-layer__check">
            <input type="checkbox" data-text-layer="italic" disabled={busy} checked={layer.italic}
              onChange={(e) => layerPatch({ italic: (e.currentTarget as HTMLInputElement).checked })} />
            {t('page_text_italic')}
          </label>
        </div>
        <div class="page-text-layer__row page-text-layer__row--size">
          <span class="page-text-layer__label">{t('page_text_size')}</span>
          <button type="button" class={'shot-option' + (sizeAuto ? ' shot-option--on' : '')}
            data-text-layer="size-auto" aria-pressed={sizeAuto} disabled={busy}
            onClick={() => { if (!sizeAuto) layerPatch({ size: 'auto' }); }}>{t('page_text_auto')}</button>
          <input type="range" class="page-text-layer__range" data-text-layer="size" disabled={busy}
            aria-label={t('page_text_size')} min={TEXT_LAYER_SIZE_MIN} max={TEXT_LAYER_SIZE_MAX} step="0.01"
            value={sizeValue}
            onChange={(e) => {
              const n = Number((e.currentTarget as HTMLInputElement).value);
              if (isTextSize(n) && n !== layer.size) layerPatch({ size: n });
            }} />
          <span class="page-text-layer__value" data-text-layer="size-value">
            {sizeAuto ? t('page_text_auto') : (layer.size as number).toFixed(2)}
          </span>
        </div>
        <div class="quick-field__hint">{t('page_text_size_hint')}</div>
        <label class="page-text-layer__row">
          <span class="page-text-layer__label">{t('page_text_zone')}</span>
          <select class="select" data-text-layer="zone" disabled={busy} value={layer.zone}
            onChange={(e) => layerPatch({ zone: (e.currentTarget as HTMLSelectElement).value as TextLayerZone })}>
            {TEXT_ZONES.map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
          </select>
        </label>
        <div class="quick-field__hint">{t('page_text_zone_hint')}</div>
        <label class="page-text-layer__row">
          <span class="page-text-layer__label">{t('page_text_align')}</span>
          <select class="select" data-text-layer="align" disabled={busy} value={layer.align}
            onChange={(e) => layerPatch({ align: (e.currentTarget as HTMLSelectElement).value as TextLayerAlign })}>
            {TEXT_ALIGNS.map((a) => <option key={a} value={a}>{alignLabel(a)}</option>)}
          </select>
        </label>
        <div class="page-text-layer__row page-text-layer__row--color">
          <span class="page-text-layer__label">{t('page_text_color')}</span>
          <button type="button" class={'shot-option' + (layer.color === 'auto' ? ' shot-option--on' : '')}
            data-text-layer="color-auto" aria-pressed={layer.color === 'auto'} disabled={busy}
            onClick={() => { if (layer.color !== 'auto') layerPatch({ color: 'auto' }); }}>{t('page_text_auto')}</button>
          <input type="text" class="edit-field__input page-text-layer__color" data-text-layer="color" disabled={busy}
            aria-label={t('page_text_color')} aria-invalid={colorInvalid || undefined} placeholder="#rrggbb"
            maxLength={7} value={colorText}
            onInput={(e) => onColorInput((e.currentTarget as HTMLInputElement).value)}
            onBlur={() => {
              if (colorText.trim() === '' && layer.color !== 'auto') setColorText(layer.color);
            }} />
        </div>
        {colorInvalid && <div class="page-text-layer__error" role="alert">{t('page_text_color_invalid')}</div>}
        <label class="page-text-layer__row">
          <span class="page-text-layer__label">{t('page_text_effect')}</span>
          <select class="select" data-text-layer="effect" disabled={busy} value={layer.effect}
            onChange={(e) => layerPatch({ effect: (e.currentTarget as HTMLSelectElement).value as TextLayerEffect })}>
            {TEXT_EFFECTS.map((ef) => <option key={ef} value={ef}>{effectLabel(ef)}</option>)}
          </select>
        </label>
        <div class="page-text-layer__row page-text-layer__row--reset">
          <button type="button" class="btn btn--outlined" data-text-layer="reset" disabled={busy}
            onClick={() => { void apply({ text_layer: null }); }}>{t('page_text_reset')}</button>
        </div>
        <div class="page-text-layer__separator" />
        <label class="page-text-layer__row">
          <span class="page-text-layer__label">{t('page_text_rendering')}</span>
          <select class="select" data-text-layer="rendering" disabled={busy} value={rendering}
            onChange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value;
              void apply({ text_rendering: v === 'profile' ? null : v as TextRendering });
            }}>
            {(['profile', 'overlay', 'model'] as const).map((m) => (
              <option key={m} value={m}>{renderingLabel(m === 'profile' ? null : m as TextRendering)}</option>
            ))}
          </select>
        </label>
        <div class="quick-field__hint">{t('page_text_rendering_hint')}</div>
        {error && <div class="edit-error" role="alert">{error}</div>}
      </div>
    </section>
  );
}
