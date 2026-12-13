// ActionRail — the editor button rail of EDITOR_LAYOUT_V2.md §3: two groups
// («кадр» and «книга») with a separator; every button is an icon plus a short
// label; the active button is marked by shape as well as colour. Horizontal on
// the phone — all the buttons fit, under 420px as icons only (styles/base.css) —
// vertical on the desktop (width 4.5rem, §7.2). Arrow
// keys move with a roving tabindex, Enter/Space choose.
import { useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { t } from '../../../app/i18n';

export type ActionRailGroup = 'frame' | 'book';
export type ActionRailOrientation = 'horizontal' | 'vertical';

export interface ActionRailItem {
  id: string;
  /** Short visible label («Модуль»). */
  label: string;
  icon: JSX.Element;
  group: ActionRailGroup;
  /** The place the button shows now. `activeId` is the fallback. */
  active?: boolean;
  /** Unsaved edits inside: a dot plus a note for the screen reader (§3). */
  unsaved?: boolean;
}

export function ActionRail({ items, activeId = null, onSelect, orientation = 'horizontal', hidden = false, ariaLabel }: {
  items: ActionRailItem[];
  activeId?: string | null;
  onSelect: (id: string) => void;
  orientation?: ActionRailOrientation;
  /** The phone hides the rail while the keyboard is open. */
  hidden?: boolean;
  ariaLabel?: string;
}): JSX.Element | null {
  const [focused, setFocusIndex] = useState(0);
  // The set of buttons changes with the unit: one of them always takes Tab.
  const focusIndex = Math.min(focused, Math.max(0, items.length - 1));
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  buttons.current.length = items.length;

  if (hidden) return null;

  const isActive = (item: ActionRailItem): boolean => item.active ?? item.id === activeId;

  const moveTo = (index: number): void => {
    if (items.length === 0) return;
    const next = (index + items.length) % items.length;
    setFocusIndex(next);
    buttons.current[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent, index: number, item: ActionRailItem): void => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        moveTo(index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        moveTo(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(items.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        onSelect(item.id);
        break;
      default:
        break;
    }
  };

  const groups: Array<{ key: ActionRailGroup; label: string; items: Array<{ item: ActionRailItem; index: number }> }> = [
    { key: 'frame', label: t('rail_group_frame'), items: [] },
    { key: 'book', label: t('rail_group_book'), items: [] },
  ];
  items.forEach((item, index) => {
    groups[item.group === 'book' ? 1 : 0].items.push({ item, index });
  });

  const button = (item: ActionRailItem, index: number): JSX.Element => {
    const active = isActive(item);
    const label = item.unsaved ? `${item.label}, ${t('rail_unsaved')}` : item.label;
    return (
      <button
        key={item.id}
        ref={(el) => { buttons.current[index] = el; }}
        type="button"
        data-rail={item.id}
        class={'action-rail__btn' + (active ? ' action-rail__btn--active' : '')}
        tabIndex={index === focusIndex ? 0 : -1}
        aria-label={label}
        title={item.label}
        aria-pressed={active}
        onFocus={() => setFocusIndex(index)}
        onClick={(event) => {
          // Safari does not focus a clicked button, and the focus comes back here.
          event.currentTarget.focus();
          onSelect(item.id);
        }}
        onKeyDown={(event) => onKeyDown(event, index, item)}
      >
        <span class="action-rail__icon" aria-hidden="true">{item.icon}</span>
        <span class="action-rail__label">{item.label}</span>
        {item.unsaved && <span class="action-rail__dot" aria-hidden="true" />}
        {/* Shape, not only colour: a bar under the active button. */}
        <span class="action-rail__mark" aria-hidden="true" />
      </button>
    );
  };

  return (
    <nav
      class={`action-rail action-rail--${orientation}`}
      aria-label={ariaLabel}
      data-orientation={orientation}
    >
      {groups.filter((group) => group.items.length > 0).map((group, groupIndex) => (
        <div key={group.key} class="action-rail__part">
          {groupIndex > 0 && <span class="action-rail__separator" aria-hidden="true" />}
          <div class="action-rail__group" role="group" aria-label={group.label}>
            {group.items.map(({ item, index }) => button(item, index))}
          </div>
        </div>
      ))}
    </nav>
  );
}
