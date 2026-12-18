import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../../app/i18n';
import { IconFullscreen, IconImageOff } from '../../../app/icons';
import type { TapeItem } from '../editorTape';
import type { ImageStateOf } from '../hooks/useImageStates';
import { CardMissing } from './CardMissing';
import { TapeImage } from './TapeImage';
import { tapeImageUrl, tapeItemLabel } from './tapeItem';

// ── Desktop preview stage + rail (plan §5.3) ──
// Large bounded canvas for the current tape element (click → full-size zoom)
// above a horizontally scrollable rail of its tape section. Clicking a rail
// thumb jumps through the shared position; the active thumb
// is highlighted with the existing accent/container language.
export function DesktopStage({ bid, bld, imageOf, items, current, onZoom, onJump }: {
  bid: string;
  bld: string;
  imageOf: ImageStateOf;
  items: TapeItem[];
  current: TapeItem | null;
  onZoom: () => void;
  onJump: (item: TapeItem) => void;
}) {
  // Keep the active thumb in view as the element changes via keyboard/header
  // arrows (plan §5.3: "keep the active item in view without stealing focus").
  const railRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const active = railRef.current?.querySelector('[data-active="true"]');
    active?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, [current?.key]);

  const image = imageOf(current);
  return (
    <div class="edit-stage">
      <div class="edit-stage__canvas" data-tape-key={current?.key}>
        {current ? (
          <button type="button" class="edit-stage__zoom" aria-label={t('edit_zoom_preview')}
            title={t(image.stale ? 'image_stale_hint' : image.noReference ? 'image_no_reference_hint' : 'edit_zoom_preview')} onClick={onZoom}>
            <TapeImage
              src={tapeImageUrl(bid, bld, current, 'preview', image.version)}
              alt={tapeItemLabel(current, image.stale, image.noReference)}
              imgClass="edit-stage__img"
              stale={image.stale}
              noReference={image.noReference}
              missing={
                <div class="edit-stage__paper">
                  <CardMissing icon={<span class="edit-stage__missing"><IconImageOff width={32} height={32} /></span>} item={current} />
                </div>
              }
            >
              {image.stale && <span class="edit-stage__stale">{tapeItemLabel(current, true)}</span>}
              {image.noReference && <span class="edit-stage__no-ref">{tapeItemLabel(current, false, true)}</span>}
            </TapeImage>
            <span class="edit-stage__zoom-hint" aria-hidden="true"><IconFullscreen width={18} height={18} /></span>
          </button>
        ) : (
          <div class="edit-stage__missing"><IconImageOff width={32} height={32} /></div>
        )}
      </div>
      <div class="edit-stage__rail" ref={railRef} role="group" aria-label={t('edit_rail_title')}>
        {items.length === 0 ? (
          <span class="edit-stage__empty">{t('edit_rail_empty')}</span>
        ) : items.map((item) => {
          const active = item.key === current?.key;
          const { stale, noReference, version } = imageOf(item);
          const label = tapeItemLabel(item, stale, noReference);
          const hint = stale ? t('image_stale_hint') : noReference ? t('image_no_reference_hint') : null;
          return (
            <button
              type="button"
              key={item.key}
              class={'edit-stage__thumb' + (active ? ' edit-stage__thumb--active' : '')}
              data-active={active ? 'true' : undefined}
              aria-current={active ? 'true' : undefined}
              aria-label={label}
              title={hint ? `${label}. ${hint}` : label}
              onClick={() => onJump(item)}
            >
              <TapeImage
                src={tapeImageUrl(bid, bld, item, 'preview', version)}
                imgClass="edit-stage__thumb-img"
                stale={stale}
                noReference={noReference}
                missing={<span class="edit-stage__thumb-missing"><IconImageOff width={16} height={16} /></span>}
              >
                {stale && <span class="edit-stage__thumb-stale">{t('image_stale')}</span>}
                {noReference && <span class="edit-stage__thumb-no-ref">{t('image_no_reference')}</span>}
              </TapeImage>
              <span class="edit-stage__thumb-label">{item.kind === 'page' ? item.label : item.unitIndex + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
