// Чипы кадра (EDITOR_LAYOUT_V2.md §4.2): the heroes of the frame and the
// location of the scene, one line under the carousel. They only open cards; the frame itself is not edited
// here. A hero / location that is not in the book is a warning chip.
import type { JSX } from 'preact';
import type { BookData, BookScene, BookUnit } from '../../../api/models';
import { t, tf } from '../../../app/i18n';
import { Portrait } from '../../heroes/HeroCard';
import { findHero } from '../../heroes/heroModel';
import type { Hero } from '../../heroes/heroModel';
import { bookLocations } from '../draftFields';
import { chipHeroIds } from './quickModel';

const monogram = (id: string): string => id.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';

export function FrameChips({ bookId, book, scene, unit, onOpenHero, onOpenLocation, onOpenProblem }: {
  bookId: string;
  book: BookData | null;
  scene: BookScene | null;
  unit?: BookUnit | null;
  onOpenHero: (id: string) => void;
  onOpenLocation: (id: string) => void;
  /** A chip of something that is not in the book: the scene with «Проблемы книги». */
  onOpenProblem?: () => void;
}): JSX.Element | null {
  const heroes = (book?.heroes ?? []) as Hero[];
  const locations = bookLocations(book);
  const heroIds = chipHeroIds(unit, scene, heroes);
  const locationId = scene?.location?.id ?? '';
  if (!heroIds.length && !locationId) return null;
  return (
    <div class="frame-chips">
      {heroIds.length > 0 && (
        <div class="frame-chips__group" role="group" aria-label={t('quick_heroes')}>
          {heroIds.map((id) => {
            const hero = findHero(heroes, id);
            const warning = !hero;
            return (
              <button
                key={id}
                type="button"
                class={'frame-chip' + (warning ? ' frame-chip--warn' : '')}
                data-hero={id}
                title={warning ? tf('quick_missing_hero', id) : undefined}
                onClick={(e) => { e.currentTarget.focus(); if (warning && onOpenProblem) onOpenProblem(); else onOpenHero(id); }}
              >
                {hero
                  ? <Portrait bookId={bookId} hero={hero} size="grid" />
                  : <span class="frame-chip__mono" aria-hidden="true">{monogram(id)}</span>}
                <span class="frame-chip__name">{hero?.name?.trim() || id}</span>
              </button>
            );
          })}
        </div>
      )}
      {locationId && (() => {
        const location = locations[locationId];
        const warning = !location;
        return (
          <button
            type="button"
            class={'frame-chip frame-chip--place' + (warning ? ' frame-chip--warn' : '')}
            data-location={locationId}
            title={warning ? tf('quick_missing_location', locationId) : undefined}
            onClick={(e) => { e.currentTarget.focus(); if (warning && onOpenProblem) onOpenProblem(); else onOpenLocation(locationId); }}
          >
            <span class="frame-chip__icon" aria-hidden="true">◎</span>
            <span class="frame-chip__name">{location?.name?.trim() || locationId}</span>
          </button>
        );
      })()}
    </div>
  );
}
