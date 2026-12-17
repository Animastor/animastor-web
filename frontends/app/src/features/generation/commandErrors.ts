// ═══════════════════════════════════════════════════════════════
//  Generation command errors (Stage 155 — generation only by command)
// ═══════════════════════════════════════════════════════════════
//  POST /book/{id}/generate answers 409 { code: 'layer_disabled',
//  disabled_layers: [...] } when every requested layer is switched off in
//  layer-config: no command is created. The user must see WHY instead
//  of a silent failure. Any other 409 (e.g. "Regeneration already in
//  progress") keeps the existing generic handling. Pure — mirrors Android
//  GenerationCommandErrors (TaskStatusHelpers.kt).
//
//  2026-11-24: 422 { code: 'book_has_no_text', message } — a book whose
//  scenes carry no material for the requested layers (blank book) is refused
//  up front instead of a task that fails on its own. The text is taken from
//  i18n by code (`generate_book_has_no_text`), never the server message;
//  unknown codes keep the server message.
// ═══════════════════════════════════════════════════════════════

export type StartErrorKind =
  | { kind: 'layer_disabled'; workerTypes: string[] }
  // VOICE_REFERENCES.md: 409 { code: 'voice_reference_required', character_ids } —
  // no work was created; the user creates / locks the voice references first
  | { kind: 'voice_reference_required'; characterIds: string[] }
  // AUTO_VOICE_REFERENCE.md (2026-12-06): 409 { code: 'auto_exhausted', character_ids } —
  // the automatic voice failed twice today; a person acts in the hero card
  | { kind: 'auto_exhausted'; characterIds: string[] }
  // IMAGE_REFERENCES.md §5.2: 409 image_reference_required (a broken pinned reference) and
  // image_reference_auto_exhausted (two failed series today) — a person acts in the hero card
  | { kind: 'image_reference_required'; characterIds: string[] }
  | { kind: 'image_reference_auto_exhausted'; characterIds: string[] }
  // 422 { error/code: 'book_has_no_text', message } — nothing to generate
  | { kind: 'book_has_no_text' }
  | { kind: 'other'; message: string };

interface ErrorLike { status?: number; message?: string; body?: unknown }

/** Classify a failed POST /generate. `requested` is the command's layers —
 *  the fallback when the server body lists none. */
export function classifyStartError(e: unknown, requested: string[]): StartErrorKind {
  const err = (e ?? {}) as ErrorLike;
  const body = (err.body ?? null) as { error?: unknown; code?: unknown; disabled_layers?: unknown; character_ids?: unknown } | null;
  if (err.status === 409 && body && (body.code === 'voice_reference_required' || body.code === 'auto_exhausted')) {
    const ids = Array.isArray(body.character_ids) ? body.character_ids.filter((x): x is string => typeof x === 'string') : [];
    return body.code === 'auto_exhausted' ? { kind: 'auto_exhausted', characterIds: ids } : { kind: 'voice_reference_required', characterIds: ids };
  }
  if (err.status === 409 && body && (body.code === 'image_reference_required' || body.code === 'image_reference_auto_exhausted')) {
    const ids = Array.isArray(body.character_ids) ? body.character_ids.filter((x): x is string => typeof x === 'string') : [];
    return { kind: body.code, characterIds: ids };
  }
  if (err.status === 422 && body && (body.code === 'book_has_no_text' || body.error === 'book_has_no_text')) {
    return { kind: 'book_has_no_text' };
  }
  // generate API v2: { code: 'layer_disabled', disabled_layers } (the former
  // /regenerate shape { error, disabled_worker_types } left with the route, 2026-11-28)
  if (err.status === 409 && body && body.code === 'layer_disabled') {
    const raw = Array.isArray(body.disabled_layers) ? body.disabled_layers : [];
    const listed = raw.filter((x): x is string => typeof x === 'string');
    return { kind: 'layer_disabled', workerTypes: listed.length > 0 ? listed : [...requested] };
  }
  return { kind: 'other', message: err.message || String(e) };
}

/** Section labels («Аудио», «Изображения», «Видео») joined for the message. */
export function layerLabels(workerTypes: string[], label: (type: string) => string): string {
  return workerTypes.map(label).join('», «');
}

/** Voice ids → «диктор, ivan» for the 409 messages (the narrator by its label). */
export function voiceIdsLabel(ids: string[], narratorLabel: string): string {
  return ids.map((id) => (id === 'narrator' ? narratorLabel : id)).join(', ');
}
