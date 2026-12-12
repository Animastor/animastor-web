// The full-screen layer over the editor (EDITOR_LAYOUT_V2.md §3, §8): one header
// («‹ Назад», the title, the state of the draft, the one «Сохранить») over
// «Книга», «Герои», «Локации» or the card of one of them. The editor stays
// mounted below: its sound, pictures and place are kept.
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { BookData } from '../../api/models';
import { t } from '../../app/i18n';
import { IconAdd, IconChevronLeft, IconSave } from '../../app/icons';
import { HeroesPanel } from '../heroes/HeroesPanel';
import { findHero, isNarrator, orderHeroes } from '../heroes/heroModel';
import { backFromBookScreen, openBookScreen, openHero, openLocation } from './bookScreen';
import type { BookScreen } from './bookScreen';
import { DraftStatus } from './DraftControls';
import type { OpenPlace } from './DraftControls';
import { bookLocations, targets } from './draftFields';
import { saving } from './draftSave';
import { draftCount, fieldValue } from './draftStore';
import { GlobalFields } from './fields/GlobalFields';
import type { FieldForm } from './fields/InputCard';
import { LocationCard, LocationsList, locationTitle } from './fields/LocationsFields';

function screenTitle(screen: BookScreen, bookData: BookData | null): string {
  if (screen.kind === 'book') return t('edit_tabs_global_book');
  if (screen.kind === 'heroes') return t('edit_heroes_tab');
  if (screen.kind === 'locations') return t('edit_locations_tab');
  if (screen.kind === 'location') return locationTitle(bookData, screen.id);
  const hero = findHero(orderHeroes(bookData?.heroes), screen.id);
  if (!hero) return screen.id;
  return fieldValue(targets.hero(hero.id), 'name', hero.name ?? '').trim() || (isNarrator(hero) ? t('hero_kind_narrator') : hero.id);
}

/** «Книга», «Герои», «Локации» — the buttons of the whole book. */
export function BookScreenButtons(): JSX.Element {
  return (
    <div class="book-buttons">
      {([['book', 'edit_tabs_global_book'], ['heroes', 'edit_heroes_tab'], ['locations', 'edit_locations_tab']] as const).map(([kind, label]) => (
        <button key={kind} type="button" class="btn btn--outlined" onClick={(e) => openBookScreen({ kind }, e.currentTarget)}>{t(label)}</button>
      ))}
    </div>
  );
}

export function BookScreenLayer({ screen, form, bookId, bookData, loading, empty, messages, isPlacePending, onSave, onOpenPlace, onBookChanged, onPagesChanged, onOpenCover, onOpenScene, onAddLocation, onDeleteLocation }: {
  screen: BookScreen;
  form: FieldForm;
  bookId: string;
  bookData: BookData | null;
  loading: boolean;
  /** Instead of the content when there is no book to show. */
  empty: ComponentChildren;
  /** Results and errors of the editor, shown here while the layer covers it. */
  messages: ComponentChildren;
  /** A jump to a draft field is on its way: it puts the focus itself. */
  isPlacePending: () => boolean;
  onSave: () => void;
  onOpenPlace: OpenPlace;
  /** Read the book again after a hero action. */
  onBookChanged: () => Promise<void>;
  /** … and after the cover was added or deleted. */
  onPagesChanged: () => void;
  onOpenCover: (pageId: string) => void;
  onOpenScene: (chapterId: string, sceneId: string | null) => void;
  onAddLocation: () => void;
  onDeleteLocation: (locationId: string) => void;
}): JSX.Element {
  const id = 'id' in screen ? screen.id : null;
  const place = `${screen.kind}:${id ?? ''}`;
  const title = screenTitle(screen, bookData);

  // The location was deleted here or elsewhere → back (a hero — HeroesPanel).
  const gone = screen.kind === 'location' && bookData !== null && !bookLocations(bookData)[screen.id];
  useEffect(() => { if (gone) backFromBookScreen(); }, [gone]);

  // Back from a card: the list where it was, the focus on the opened element.
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const scrolls = useRef(new Map<string, number>());
  const lastId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = scrolls.current.get(place) ?? 0;
  }, [place]);
  useEffect(() => {
    const from = lastId.current;
    lastId.current = id;
    if (isPlacePending()) return;
    const item = id === null && from !== null
      ? [...root.current!.querySelectorAll<HTMLElement>('[data-entity-id]')].find((el) => el.dataset.entityId === from) : undefined;
    (item ?? root.current!.querySelector<HTMLElement>('.book-screen__title'))?.focus({ preventScroll: true });
  }, [place]);

  const content = (): JSX.Element => {
    if (screen.kind === 'book') return (
      <GlobalFields form={form} bookId={bookId} bookData={bookData} onChanged={onPagesChanged} onOpenCover={onOpenCover} />
    );
    if (screen.kind === 'locations') return <LocationsList bookData={bookData} onOpen={openLocation} />;
    if (screen.kind === 'location') return gone ? <></> : (
      <LocationCard key={screen.id} form={form} bookData={bookData} id={screen.id} onDelete={onDeleteLocation} />
    );
    return (
      <HeroesPanel bookId={bookId} heroes={bookData?.heroes} globals={bookData?.behaviour ?? null} issues={bookData?.hero_issues}
        chapters={bookData?.chapters} openId={id} onOpen={openHero} onClose={backFromBookScreen}
        onNavigate={onOpenScene} onChanged={onBookChanged} />
    );
  };

  return (
    <div class="book-screen" role="region" aria-label={title} data-screen={screen.kind} ref={root}>
      <header class="book-screen__head">
        <button type="button" class="book-screen__back" onClick={backFromBookScreen}>
          <IconChevronLeft width={20} height={20} /> <span>{t('back')}</span>
        </button>
        <h2 class="book-screen__title" tabIndex={-1}>{title}</h2>
        {screen.kind === 'locations' && bookData && (
          <button type="button" class="book-screen__add" aria-label={t('entity_add_location')} title={t('entity_add_location')} onClick={onAddLocation}>
            <IconAdd width={20} height={20} />
          </button>
        )}
        <div class="book-screen__draft">
          <DraftStatus onOpen={onOpenPlace} />
          <button type="button" class="edit-save book-screen__save" disabled={saving.value || draftCount.value === 0} onClick={onSave}>
            <IconSave width={18} height={18} />
            {t('edit_save')}
          </button>
        </div>
      </header>
      <div class="book-screen__body" ref={body} onScroll={(e) => scrolls.current.set(place, e.currentTarget.scrollTop)}>
        {bookData ? content() : loading ? <div class="progress"><div class="progress__bar" /></div> : empty}
      </div>
      {messages}
    </div>
  );
}
