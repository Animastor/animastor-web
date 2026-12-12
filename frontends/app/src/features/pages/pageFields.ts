// The form of a VBook 5 page and what its PATCH carries (VBOOK_V5_API.md §3).
import type { BookPage } from '../../api/models';
import type { PageFields } from '../../api/vbookApi';
import { tf } from '../../app/i18n';

export interface PageDraft {
  text: string;
  audioText: string;
  voice: string;
  style: string;
  prompt: string;
  hold: string;
  noAudio: boolean;
}

export function pageDraftOf(p: BookPage): PageDraft {
  return {
    text: p.text ?? '',
    audioText: p.audio?.text ?? '',
    voice: p.audio?.voice ?? '',
    style: p.style ?? '',
    prompt: p.image?.prompt ?? '',
    hold: p.hold_seconds == null ? '' : String(p.hold_seconds),
    noAudio: p.audio == null,
  };
}

/** Only the changed fields (the server re-derives what it must). */
export function pageFieldsDiff(before: BookPage, d: PageDraft): PageFields | { error: 'hold' } {
  const was = pageDraftOf(before);
  const f: PageFields = {};
  if (d.text !== was.text) f.text = d.text;
  if (d.style !== was.style) f.style = d.style;
  if (d.prompt !== was.prompt) f['image.prompt'] = d.prompt;
  if (d.hold !== was.hold) {
    const v = d.hold.trim();
    if (v === '') f.hold_seconds = null;
    else {
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n <= 0 || n > 600) return { error: 'hold' };
      f.hold_seconds = n;
    }
  }
  if (d.noAudio && !was.noAudio) {
    f.audio = null;
  } else if (!d.noAudio) {
    // «без озвучки» switched off: the narration text brings the audio back
    if (was.noAudio || d.audioText !== was.audioText) f['audio.text'] = d.audioText;
    // A cleared voice is sent too: the server answers why it is not accepted.
    if (d.voice !== was.voice) f['audio.voice'] = d.voice;
  }
  return f;
}

/** The human text of a failed page request: the server's `message`, else the code. */
export function pageErrorText(e: unknown): string {
  const err = e as { code?: string; message?: string; body?: { message?: string; field?: string } };
  if (err?.code === 'invalid_page_field') return tf('page_invalid_field', err.body?.field ?? '', err.body?.message ?? err.message ?? '');
  return err?.body?.message || err?.message || String(e);
}
