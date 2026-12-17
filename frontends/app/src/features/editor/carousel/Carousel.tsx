// The carousel below the desktop width (EDITOR_LAYOUT_V2.md §2, §7.1): three
// slots of fixed width, the current one in the middle and larger. A card takes
// the proportions of its picture inside its slot (base.css), so a picture that
// is missing, tall or late never moves the neighbours.
import type { ComponentChildren, JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { TapeItem } from '../editorTape';
import { useCarouselSwipe } from '../hooks/useCarouselSwipe';
import type { ImageStateOf } from '../hooks/useImageStates';
import { CarouselCard } from './CarouselCard';
import { tapeImageUrl } from './tapeItem';

export function Carousel({ bid, bld, imageOf, prev, current, next, onStep, onZoom, children }: {
  bid: string;
  bld: string;
  imageOf: ImageStateOf;
  prev: TapeItem | null;
  current: TapeItem | null;
  next: TapeItem | null;
  onStep: (delta: -1 | 1) => void;
  onZoom: () => void;
  /** «⋮» of the current card: it opens over the card, not inside it. */
  children?: ComponentChildren;
}): JSX.Element {
  const swipe = useCarouselSwipe({ hasPrev: !!prev, hasNext: !!next, onStep });
  // By picture, not by unit id (ids repeat from scene to scene): a neighbour that
  // becomes the current card already has its proportions. Without the version: a
  // regenerated picture keeps the card as it is until it is loaded.
  const [ratios, setRatios] = useState<Record<string, number | null>>({});
  const srcOf = (item: TapeItem | null): string | null => item && tapeImageUrl(bid, bld, item, 'preview');
  const card = (item: TapeItem | null) => {
    const src = srcOf(item);
    return {
      bid, bld, item, image: imageOf(item), ratio: src === null ? null : ratios[src] ?? null,
      onRatio: (ratio: number | null): void => {
        if (src !== null) setRatios((was) => ((was[src] ?? null) === ratio ? was : { ...was, [src]: ratio }));
      },
    };
  };
  const currentCard = card(current);
  return (
    <div
      class="edit-carousel" {...swipe}
      style={currentCard.ratio ? ({ '--current-ar': String(currentCard.ratio) } as JSX.CSSProperties) : undefined}
    >
      <CarouselCard kind="prev" {...card(prev)} onClick={() => prev && onStep(-1)} />
      <div class="edit-carousel__current">
        <CarouselCard kind="current" {...currentCard} onClick={onZoom} />
        {children}
      </div>
      <CarouselCard kind="next" {...card(next)} onClick={() => next && onStep(1)} />
    </div>
  );
}
