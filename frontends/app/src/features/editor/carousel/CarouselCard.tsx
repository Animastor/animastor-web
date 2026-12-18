import type { JSX } from 'preact';
import { t } from '../../../app/i18n';
import { IconImageOff } from '../../../app/icons';
import type { TapeItem } from '../editorTape';
import type { TapeImageState } from '../hooks/useImageStates';
import { CardMissing } from './CardMissing';
import { TapeImage } from './TapeImage';
import { pageKindLabel, tapeImageUrl, tapeItemLabel } from './tapeItem';

// ── Carousel card — preview image + missing overlay. The card takes the
// proportions of its picture (`--card-ar`, width / height) inside its slot; a
// card without a picture is 3:4 and never wider than the slot. The sizes are
// counted in base.css (.edit-carousel), nothing is measured here. An outdated
// picture is dimmed and says so on the plate at the bottom. ──
export function CarouselCard({ kind, bid, bld, item, image, ratio = null, onClick, onRatio }: {
  kind: 'prev' | 'current' | 'next';
  bid: string;
  bld: string;
  item: TapeItem | null;
  image: TapeImageState;
  /** width / height of the picture; null — not known yet, or there is none. */
  ratio?: number | null;
  onClick: () => void;
  onRatio?: (ratio: number | null) => void;
}) {
  const icon = <span class="edit-unit-card__icon"><IconImageOff width={28} height={28} /></span>;
  return (
    <div
      class={`edit-unit-card edit-unit-card--${kind}${!item ? ' edit-unit-card--hidden' : ''}${ratio ? ' edit-unit-card--aspect' : ''}`}
      data-tape-key={item?.key}
      style={ratio ? ({ '--card-ar': String(ratio) } as JSX.CSSProperties) : undefined}
      role={item ? 'button' : undefined}
      tabIndex={item ? 0 : -1}
      onClick={onClick}
      onKeyDown={item ? (e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); } : undefined}
    >
      {item ? (
        <>
          <TapeImage
            src={tapeImageUrl(bid, bld, item, 'preview', image.version)}
            imgClass="edit-unit-card__img"
            stale={image.stale}
            noReference={image.noReference}
            missing={<CardMissing icon={icon} item={item} />}
            onRatio={onRatio}
          >
            {(kind === 'current' || image.stale || image.noReference) && (
              <span class={'edit-unit-card__label' + (image.stale ? ' edit-unit-card__label--stale' : '')}>
                {kind === 'current'
                  ? tapeItemLabel(item, image.stale, image.noReference)
                  : image.stale ? t('image_stale') : t('image_no_reference')}
              </span>
            )}
          </TapeImage>
          {item.kind === 'page' && (
            <span class="edit-unit-card__kind" data-page-kind={item.pageKind ?? 'unknown'}>{pageKindLabel(item.pageKind)}</span>
          )}
        </>
      ) : kind === 'current' ? icon : null}
    </div>
  );
}
