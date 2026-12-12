import type { JSX } from 'preact';
import { t } from '../../../app/i18n';
import type { TapeItem } from '../editorTape';
import { CardPaper } from './CardPaper';

// What a card shows without a picture: a page and a unit with text get their
// text on paper, anything else the image-off icon. The status badge stays.
export function CardMissing({ icon, item }: { icon: JSX.Element; item: TapeItem | null }) {
  const text = item?.kind === 'page' ? item.text : item?.kind === 'unit' ? item.unit?.text : null;
  return (
    <>
      {text?.trim()
        ? <CardPaper text={text} cover={item?.kind === 'page' && item.pageKind === 'cover'} unit={item?.kind === 'unit'} />
        : icon}
      <span class="edit-unit-card__label">{t('iu_not_generated')}</span>
    </>
  );
}
