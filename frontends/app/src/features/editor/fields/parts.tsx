// Small pieces of the field lists.
import type { JSX } from 'preact';

export const sectionLabel = (text: string): JSX.Element => <div class="edit-section">{text}</div>;

export const readonlyField = (label: string, value: string): JSX.Element => (
  <div class="edit-field">
    <label class="edit-field__label">{label}</label>
    <input class="edit-field__input" type="text" value={value} readOnly />
  </div>
);
