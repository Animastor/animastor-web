// Full-size image zoom dialog (backdrop click / Escape / X closes; Escape and
// the scroll lock live in useImageZoom).
import { IconClose, IconImageOff } from '../../../app/icons';
import { t } from '../../../app/i18n';

export function ZoomDialog({ zoom, failed, onClose, onFail }: {
  zoom: { url: string; label: string } | null;
  failed: boolean;
  onClose: () => void;
  onFail: () => void;
}) {
  if (!zoom) return null;
  return (
    <div class="zoom-backdrop" role="presentation" onClick={onClose}>
      <div class="zoom" role="dialog" aria-modal="true" aria-label={zoom.label} onClick={(e) => e.stopPropagation()}>
        {failed ? (
          <span class="zoom__fallback"><IconImageOff width={40} height={40} /> {t('iu_not_generated')}</span>
        ) : (
          <img class="zoom__img" src={zoom.url} alt={zoom.label} onError={onFail} />
        )}
        <span class="zoom__label">{zoom.label}</span>
      </div>
      <button class="zoom__close" type="button" aria-label={t('edit_close')} onClick={onClose}>
        <IconClose width={20} height={20} />
      </button>
    </div>
  );
}
