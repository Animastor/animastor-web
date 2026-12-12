// A VBook 5 book for the editor tape tests — the shape of VBOOK_V5_API.md §2:
// a cover, a prologue, a part (title + epigraph) opening with chapter one, and
// chapter two without a title page. Android twin: VBookV5Fixtures.kt.
import type { BookData, BookPage, PlaybackOrderItem } from '../../api/models';

const page = (page_id: string, kind: BookPage['kind'], display_label: string, audio: BookPage['audio'] = { voice: 'narrator', text: display_label }): BookPage =>
  ({ page_id, kind, text: display_label, audio, style: 's', image: { prompt: 'p' }, hold_seconds: null, display_label });
const orderPage = (id: string, kind: BookPage['kind'], chapter: string | null, label: string): PlaybackOrderItem =>
  ({ kind: 'page', page_id: id, page_kind: kind, chapter_id: chapter, gen_chapter_id: '_pages', gen_scene_id: id, label });
const orderScene = (ch: string, sc: string, label: string): PlaybackOrderItem =>
  ({ kind: 'scene', scene_id: sc, chapter_id: ch, gen_chapter_id: ch, gen_scene_id: sc, label });
const units = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `iu000${i}`, type: 'narration', text: `text ${i}` }));

export function tapeBook(o: { cover?: boolean } = {}): BookData {
  const cover = o.cover !== false;
  return {
    book: {
      book_id: 'b1', title: 'Повесть', author: 'Иван Петров', language: 'ru',
      cover: cover ? page('pg-cover', 'cover', 'Обложка') : null,
      structure: {
        parts: [{
          part_id: 'pt-1',
          title_page: page('pg-part', 'part_title', 'Титул: ЧАСТЬ ПЕРВАЯ'),
          epigraph_page: page('pg-epi', 'epigraph', 'Эпиграф: ЧАСТЬ ПЕРВАЯ', null),
        }],
      },
    },
    // The array order is deliberately NOT the reading order: only
    // playback_order may decide what stands next to what.
    chapters: [
      { chapter_id: 'ch-2', display_label: 'Глава вторая', scenes: [{ scene_id: 'sc-4', display_label: 'Сцена 1', units: units(1) }] },
      { chapter_id: 'ch-1', display_label: 'Глава первая', title_page: page('pg-ch1', 'chapter_title', 'Титул: Глава первая'),
        scenes: [{ scene_id: 'sc-2', display_label: 'Сцена 1', units: units(2) }, { scene_id: 'sc-3', display_label: 'Сцена 2', units: [] }] },
      { chapter_id: 'ch-0', display_label: 'Пролог', title_page: page('pg-pro', 'chapter_title', 'Титул: Пролог'),
        scenes: [{ scene_id: 'sc-1', display_label: 'Сцена 1', units: units(2) }] },
    ],
    playback_order: [
      ...(cover ? [orderPage('pg-cover', 'cover', null, 'Обложка')] : []),
      orderPage('pg-pro', 'chapter_title', 'ch-0', 'Титул: Пролог'),
      orderScene('ch-0', 'sc-1', 'Сцена 1'),
      orderPage('pg-part', 'part_title', 'ch-1', 'Титул: ЧАСТЬ ПЕРВАЯ'),
      orderPage('pg-epi', 'epigraph', 'ch-1', 'Эпиграф: ЧАСТЬ ПЕРВАЯ'),
      orderPage('pg-ch1', 'chapter_title', 'ch-1', 'Титул: Глава первая'),
      orderScene('ch-1', 'sc-2', 'Сцена 1'),
      orderScene('ch-1', 'sc-3', 'Сцена 2'),
      orderScene('ch-2', 'sc-4', 'Сцена 1'),
    ],
  } as unknown as BookData;
}
