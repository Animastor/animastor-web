// «⋮» of the current card (EDITOR_LAYOUT_V2.md §5): add and delete a unit or a
// scene. A menu button: the arrows walk, Escape and a click outside close.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../../app/i18n';
import { IconMore } from '../../../app/icons';

export interface CardMenuItem {
  id: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export function CardMenu({ items }: { items: CardMenuItem[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const entries = (): HTMLButtonElement[] => [...root.current!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];

  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus();
    const outside = (e: Event): void => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!open) return;
    const list = entries();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (move !== undefined) list[(move + list.length) % list.length]?.focus();
    else if (e.key === 'Escape') { setOpen(false); button.current?.focus(); }
    else if (e.key === 'Tab') { setOpen(false); return; }
    else if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); // the arrows do not move the unit meanwhile
  };

  return (
    <div class="card-menu" ref={root} onKeyDown={onKeyDown}>
      <button type="button" class="card-menu__button" ref={button} aria-label={t('card_menu')} title={t('card_menu')}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <IconMore width={20} height={20} />
      </button>
      {open && (
        <div class="card-menu__list" role="menu" aria-label={t('card_menu')}>
          {items.map((item) => (
            <button key={item.id} type="button" role="menuitem" tabIndex={-1} data-action={item.id} disabled={item.disabled}
              class={'card-menu__item' + (item.danger ? ' card-menu__item--danger' : '')}
              onClick={() => {
                // The dialog gives the focus back to the menu button.
                button.current?.focus();
                setOpen(false);
                item.onSelect();
              }}>{item.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
