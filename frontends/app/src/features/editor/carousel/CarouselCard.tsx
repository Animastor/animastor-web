import { IconImageOff } from '../../../app/icons';
import type { TapeItem } from '../editorTape';
import { CardMissing } from './CardMissing';
import { TapeImage } from './TapeImage';
import { pageKindLabel, tapeImageUrl, tapeItemLabel } from './tapeItem';

// ── Carousel card — preview image + missing overlay. The card's height is
// driven by the <img> itself (block, width:100%, height:auto): the browser
// preserves the image's own aspect ratio natively, so portrait images always
// get portrait cards — exactly like Android loadPreviewImage (hDp = cardWDp
// × h/w), but with zero JS measurement/races. Missing images fall back to the
// card's 140dp min-height. ──
export function CarouselCard({ kind, bid, bld, item, onClick }: {
  kind: 'prev' | 'current' | 'next';
  bid: string;
  bld: string;
  item: TapeItem | null;
  onClick: () => void;
}) {
  const icon = <span class="edit-unit-card__icon"><IconImageOff width={28} height={28} /></span>;
  return (
    <div
      class={`edit-unit-card edit-unit-card--${kind}${!item ? ' edit-unit-card--hidden' : ''}`}
      data-tape-key={item?.key}
      role={item ? 'button' : undefined}
      tabIndex={item ? 0 : -1}
      onClick={onClick}
      onKeyDown={item ? (e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); } : undefined}
    >
      {item ? (
        <>
          <TapeImage
            src={tapeImageUrl(bid, bld, item, 'preview')}
            imgClass="edit-unit-card__img"
            missing={<CardMissing icon={icon} item={item} />}
          >
            {kind === 'current' && <span class="edit-unit-card__label">{tapeItemLabel(item)}</span>}
          </TapeImage>
          {item.kind === 'page' && (
            <span class="edit-unit-card__kind" data-page-kind={item.pageKind ?? 'unknown'}>{pageKindLabel(item.pageKind)}</span>
          )}
        </>
      ) : kind === 'current' ? icon : null}
    </div>
  );
}
