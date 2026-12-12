// The «paper» of a card without a picture: the page / unit text itself, serif,
// line breaks as typed, cut with an ellipsis. The cover's first line is larger.
export function CardPaper({ text, cover, unit = false }: { text: string; cover: boolean; unit?: boolean }) {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const nl = clean.indexOf('\n');
  const head = cover ? (nl >= 0 ? clean.slice(0, nl) : clean) : null;
  const rest = head !== null ? clean.slice(head.length).replace(/^\n/, '') : clean;
  return (
    <div class={[`edit-unit-card__paper`, cover ? 'edit-unit-card__paper--cover' : '', unit ? 'edit-unit-card__paper--unit' : ''].filter(Boolean).join(' ')} aria-hidden="true">
      {head !== null && <span class="edit-unit-card__paper-first">{head}</span>}
      {rest && <span class="edit-unit-card__paper-text">{rest}</span>}
    </div>
  );
}
