import { describe, expect, it } from 'vitest';
import { buildEditorTape, tapeIndexOf, tapeSection } from './editorTape';
import { tapeBook } from './tapeFixture';

const keys = (items: { key: string }[]) => items.map((i) => i.key);
const FULL = [
  '_pages:pg-cover',
  '_pages:pg-pro', 'ch-0:sc-1:0', 'ch-0:sc-1:1',
  '_pages:pg-part', '_pages:pg-epi', '_pages:pg-ch1',
  'ch-1:sc-2:0', 'ch-1:sc-2:1', 'ch-1:sc-3:0', 'ch-2:sc-4:0',
];

describe('buildEditorTape', () => {
  it('cover first; part pages before the part\'s first chapter; chapter title before its scenes', () => {
    expect(keys(buildEditorTape(tapeBook()))).toEqual(FULL);
  });

  it('a book without a cover starts with the next element of playback_order', () => {
    expect(keys(buildEditorTape(tapeBook({ cover: false })))).toEqual(FULL.slice(1));
  });

  it('a page is one element with the server label, its media pair and its chapter', () => {
    const tape = buildEditorTape(tapeBook());
    expect(tape[0]).toMatchObject({ kind: 'page', chapterId: '_pages', sceneId: 'pg-cover', pageId: 'pg-cover', ownerChapterId: null, label: 'Обложка' });
    expect(tape[6]).toMatchObject({ kind: 'page', ownerChapterId: 'ch-1', label: 'Титул: Глава первая' });
  });

  it('a scene without units keeps one empty element', () => {
    expect(buildEditorTape(tapeBook())[9]).toMatchObject({ kind: 'unit', sceneId: 'sc-3', unit: null, unitIndex: 0 });
  });

  it('no book / no playback_order → an empty tape, nothing is guessed from chapters', () => {
    expect(buildEditorTape(null)).toEqual([]);
    expect(buildEditorTape({ ...tapeBook(), playback_order: null })).toEqual([]);
  });
});

describe('tapeIndexOf', () => {
  const tape = buildEditorTape(tapeBook());
  const at = (chapterId: string | null, sceneId: string | null, unitIndex = 0) => tapeIndexOf(tape, { chapterId, sceneId, unitIndex });

  it('crosses page ↔ scene in both directions', () => {
    const title = at('_pages', 'pg-pro');
    const first = at('ch-0', 'sc-1', 0);
    expect(tape[title + 1].key).toBe('ch-0:sc-1:0');
    expect(tape[first - 1].key).toBe('_pages:pg-pro');
    const last = at('ch-0', 'sc-1', 1);
    expect(tape[last + 1].key).toBe('_pages:pg-part');
    expect(tape[at('_pages', 'pg-part') - 1].key).toBe('ch-0:sc-1:1');
  });

  it('a unit past the end is the last unit; an unknown element is -1', () => {
    expect(tape[at('ch-1', 'sc-2', 9)].key).toBe('ch-1:sc-2:1');
    expect(at('_pages', 'pg-gone')).toBe(-1);
    expect(at(null, null)).toBe(-1);
  });
});

describe('tapeSection', () => {
  it('a scene with the pages before it; the sections cover the tape without gaps', () => {
    const tape = buildEditorTape(tapeBook());
    const seen: string[] = [];
    for (let i = 0; i < tape.length;) {
      const section = tapeSection(tape, i);
      expect(section[0].key).toBe(tape[i].key);
      // every element of a section gives the same section
      section.forEach((_, n) => expect(keys(tapeSection(tape, i + n))).toEqual(keys(section)));
      seen.push(...keys(section));
      i += section.length;
    }
    expect(seen).toEqual(FULL);
    expect(keys(tapeSection(tape, 5))).toEqual(FULL.slice(4, 9));
    expect(tapeSection(tape, -1)).toEqual([]);
  });
});
