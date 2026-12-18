// Hero API — the write side of the hero card (animastor-docs
// architecture/VBOOK_FORMAT_V4.md §8.2, 05-frontend/HERO_CARD.md §6).
//
// One hero = one resource. After every successful mutation the caller re-reads
// GET /book (the backend is the single source of truth — parity rule 2); this
// module never patches local state.
//
// Generation endpoints (designVoiceCandidates) carry `client_action` exactly
// like POST /generate: they may be called from a click handler only.
import { ApiError, deleteJson, getJson, mediaUrl, patchJson, postForm, postJson } from '../../api/client';
import { t, tf } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import { dirtySummary, episodicKey, imageCandidateLine, imageProblemKey } from './heroModel';
import type {
  DirtyScene, Hero, HeroRule, ImageCandidate, ImageCandidatesResponse, ImagesAffected, LookAssignment, LookFields, LookImageRefs, RefFreshness, VoiceReference,
} from './heroModel';
import { startRefusalText } from '../generation/startRefusal';

const book = (bookId: string): string => `/book/${encodeURIComponent(bookId)}`;
const hero = (bookId: string, heroId: string): string => `${book(bookId)}/heroes/${encodeURIComponent(heroId)}`;

// ── Shared degradation / error text of the card blocks ──────────────────

/** Endpoints that are not deployed yet answer 404/405/501 — the block degrades, the card keeps working. */
export function isUnavailable(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false;
  if (e.status === 404 || e.status === 405 || e.status === 501) return true;
  const code = (e.body as { error?: string } | undefined)?.error ?? e.code;
  return code === 'book_without_build' || code === 'book_not_v2' || code === 'orch_v2_disabled';
}

/** What the failed action was about: the server uses the same codes for all three references of a hero. */
export type RefAbout = 'portrait' | 'outfit' | 'voice';

/** 409 codes whose text depends on the reference (HERO_CARD.md §6); null — the common text of errorText. */
function refCodeKey(e: ApiError, about: RefAbout): StrKey | null {
  if (e.status !== 409) return null;
  const body = e.body as { error?: string; code?: string } | undefined;
  const code = body?.error ?? body?.code ?? e.code;
  if (code === 'no_reference_worker') return 'hero_err_no_reference_worker';
  if (code === 'image_reference_portrait_required') return 'hero_err_outfit_portrait_required';
  if (code === 'candidate_without_waist') return 'hero_err_outfit_without_waist';
  if (about === 'outfit') {
    if (code === 'reference_locked') return 'hero_err_outfit_locked';
    if (code === 'image_reference_pending') return 'hero_err_outfit_pending';
    if (code === 'candidate_not_verified') return 'hero_err_outfit_not_verified';
  }
  if (about === 'voice') {
    if (code === 'reference_locked') return 'hero_err_voice_locked';
    if (code === 'candidate_locked') return 'hero_err_voice_candidate_locked';
    if (code === 'candidate_not_verified') return 'hero_err_voice_not_verified';
    if (code === 'candidate_not_overridable') return 'hero_err_voice_not_overridable';
  }
  return null;
}

/**
 * The text of a failed action. VBook 4 errors are `{error: <code>, message}`:
 * the message is shown (ApiError.message), the code only picks a clearer text
 * where the card knows one (HERO_CARD.md §7, §10 п.5).
 */
export function errorText(e: unknown, about: RefAbout = 'portrait'): string {
  if (e instanceof ApiError) {
    const own = refCodeKey(e, about);
    if (own) return t(own);
    const refused = startRefusalText(e, ['image']);
    if (refused) return refused;
    const body = e.body as { error?: string; code?: string; reason?: string; series_per_day?: number } | undefined;
    const code = body?.error ?? body?.code ?? e.code;
    if (e.status === 409 && code === 'rev_conflict') return t('hero_rev_conflict');
    if (e.status === 400 && code === 'invalid_character' && /look/i.test(e.message)) return t('hero_err_passport_has_looks');
    // Portrait references (IMAGE_REFERENCES.md §6.4): machine 409 codes become human lines.
    if (e.status === 409 && code === 'image_reference_episodic') return t(episodicKey(body?.reason));
    if (e.status === 409 && code === 'image_reference_uses_base') return t('hero_err_image_uses_base');
    if (e.status === 409 && code === 'reference_locked') return t('hero_err_image_locked');
    if (e.status === 409 && code === 'image_reference_pending') return t('hero_err_image_pending');
    if (e.status === 409 && code === 'image_reference_series_exhausted') return tf('hero_err_image_series_exhausted', body?.series_per_day ?? 2);
    if (e.status === 409 && code === 'candidate_not_verified') return t('hero_err_image_not_verified');
    // The app-wide hook already opens the sign-in window on 401 (api/client.ts).
    if (e.status === 401 && code === 'login_required') return t('auth_login_required_write');
    return e.message || `${e.status}`;
  }
  return (e as Error)?.message || 'unknown';
}

/** «N scenes will be redrawn (image, video)» after a mutation — or null. */
export function dirtyNotice(result: unknown): string | null {
  const sum = dirtySummary((result as { dirty_scenes?: unknown } | null)?.dirty_scenes);
  if (sum.scenes === 0) return null;
  return tf('hero_dirty_scenes', sum.scenes, sum.layers.join(', ') || '—');
}

export interface CreateHeroBody {
  id?: string;
  name?: string;
  role?: string;
  passport?: Record<string, unknown>;
  voice?: Record<string, unknown>;
}

/** 201 `{hero_id, hero, rev}` (VBOOK_FORMAT_V4.md §12е). */
export interface CreateHeroResult {
  hero_id: string;
  hero?: Hero;
  rev?: string;
}

export function createHero(bookId: string, body: CreateHeroBody): Promise<CreateHeroResult> {
  return postJson(`${book(bookId)}/heroes`, body);
}

/** 200 of a hero / look mutation — the scenes whose image / video became stale. */
export interface HeroMutationResult {
  hero?: Hero;
  rev?: string;
  dirty_scenes?: DirtyScene[];
  [key: string]: unknown;
}

/** `ifRev` — optimistic lock: 409 rev_conflict when the hero changed elsewhere. */
export function patchHero(bookId: string, heroId: string, fields: Record<string, unknown>, ifRev?: string | null): Promise<HeroMutationResult> {
  return patchJson(hero(bookId, heroId), ifRev ? { fields, if_rev: ifRev } : { fields });
}

export function deleteHero(bookId: string, heroId: string, opts: { broken?: boolean } = {}): Promise<HeroMutationResult> {
  return deleteJson(hero(bookId, heroId) + (opts.broken ? '?broken=1' : ''));
}

/**
 * A broken file of characters/ whose name is not a hero id (`Юра.json`,
 * `notes.txt`) — only a name listed in the current hero_issues (решение В14).
 * `file` is the plain name, without "characters/".
 */
export function deleteBrokenHeroFile(bookId: string, file: string): Promise<{ deleted: boolean; file: string }> {
  return deleteJson(`${book(bookId)}/hero-files?file=${encodeURIComponent(file)}`);
}

// ── Rules ────────────────────────────────────────────────────────────────

export function createRule(bookId: string, heroId: string, rule: HeroRule): Promise<unknown> {
  return postJson(`${hero(bookId, heroId)}/rules`, rule);
}

export function patchRule(bookId: string, heroId: string, ruleId: string, fields: Partial<HeroRule>): Promise<unknown> {
  return patchJson(`${hero(bookId, heroId)}/rules/${encodeURIComponent(ruleId)}`, { fields });
}

export function deleteRule(bookId: string, heroId: string, ruleId: string): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/rules/${encodeURIComponent(ruleId)}`);
}

// ── Looks (passport overrides) ───────────────────────────────────────────

export function createLook(bookId: string, heroId: string, body: { id?: string; label: string; fields: LookFields; notes?: string }): Promise<{ look_id: string; dirty_scenes?: DirtyScene[] }> {
  return postJson(`${hero(bookId, heroId)}/looks`, body);
}

export function patchLook(bookId: string, heroId: string, lookId: string, fields: Record<string, unknown>): Promise<HeroMutationResult> {
  return patchJson(`${hero(bookId, heroId)}/looks/${encodeURIComponent(lookId)}`, { fields });
}

/** Deleting a look releases every chapter / scene that referenced it. */
export function deleteLook(bookId: string, heroId: string, lookId: string): Promise<HeroMutationResult> {
  return deleteJson(`${hero(bookId, heroId)}/looks/${encodeURIComponent(lookId)}`);
}

/** lookId: a look id, "base" (scenes only — base passport against the chapter) or null (release). */
export function assignLook(bookId: string, heroId: string, lookId: string | null, places: LookAssignment): Promise<HeroMutationResult> {
  return postJson(`${book(bookId)}/looks/assign`, { hero_id: heroId, look_id: lookId, chapters: places.chapters, scenes: places.scenes });
}

/** Reference image of a look (the slot exists; generation is a future task). */
export function lookImageUrl(bookId: string, heroId: string, lookId: string, sha?: string | null): string {
  return mediaUrl(`${hero(bookId, heroId)}/looks/${encodeURIComponent(lookId)}/image${sha ? `?v=${sha.slice(0, 12)}` : ''}`);
}

// ── Voice reference (endpoints owned by the reference-voices task) ────────

export type CandidateStatus = 'pending' | 'ready' | 'failed';

/** One candidate of GET …/voice/candidates (VBOOK_FORMAT_V4.md §12е). */
export interface VoiceCandidate extends Partial<Omit<VoiceReference, 'verification' | 'model' | 'seed'>> {
  model?: string | null;
  seed?: number | null;
  /** File name `<candidate_id>.wav` inside build_<book>/voices/<hero>/ — the candidate's address. */
  name: string;
  /** an automatic candidate (AUTO_VOICE_REFERENCE.md): series S, candidate N */
  auto?: { series: number; n: number } | null;
  candidate_id?: string;
  status?: CandidateStatus;
  verification?: 'passed' | 'failed' | string | null;
  verification_problems?: string[];
  ref_text_source?: 'user' | 'asr' | string | null;
  duration_ms?: number | null;
  pinned?: boolean;
  error?: string;
  /** What Whisper heard (VOICE_REFERENCES.md §5.2). */
  asr_transcript?: string | null;
  /** Character error rate after normalisation and the threshold of the policy. */
  transcript_cer?: number | null;
  transcript_cer_max?: number | null;
  comparison_policy_version?: number | null;
  /** Word diff of the recognised text against the phrase: [{op: equal|insert|delete, text}]. */
  transcript_diff?: { op: string; text: string }[] | null;
  /** The server accepts POST /reference {override: true} for it («Использовать всё равно»). */
  overridable?: boolean;
  /** Pinned by a person past a failed check. */
  verification_override?: boolean;
  /**
   * Verdict of policy 3 (VOICE_REFERENCES.md §5.6): approved = passed;
   * review = may be pinned, shown «проверьте: …» (`verdict_warnings`);
   * retry_needed = failed. Absent on older servers and uploaded samples.
   */
  verdict?: 'approved' | 'review' | 'retry_needed' | string | null;
  /** Review reasons: transcript_review | head_review | tail_review | timing_unavailable. */
  verdict_warnings?: string[];
  /** CER up to which a candidate is «review» rather than «retry_needed». */
  transcript_cer_review_max?: number | null;
  /** Sound before the first / after the last word of the phrase (Whisper word timestamps). */
  head_check?: VoiceEdgeCheck | null;
  tail_check?: VoiceEdgeCheck | null;
}

/** One edge of a candidate: seconds of sound outside the phrase and the words heard there. */
export interface VoiceEdgeCheck {
  status?: 'ok' | 'review' | 'retry_needed' | 'unavailable' | string | null;
  raw_sec?: number | null;
  excess_sec?: number | null;
  extra_words?: string[];
}

export interface VoiceCandidatesResponse {
  candidates: VoiceCandidate[];
  /** A design / upload command is running — the card re-reads the list every 3 s. */
  pending?: boolean;
  reference_status?: string;
  /** The pinned reference was made from another timbre (designed only). */
  reference_outdated?: boolean;
  reference_freshness?: RefFreshness | null;
  reference_warning?: string | null;
  /** The pinned reference was accepted by a person past a failed check. */
  reference_verification_override?: boolean;
  /** AUTO_VOICE_REFERENCE.md (2026-12-06) */
  reference_origin?: 'auto' | null;
  reference_verdict?: 'approved' | 'review' | null;
  reference_broken?: boolean;
  design_description?: string;
  phrase?: { id: string; version: number; style: string; text: string; language: string } | null;
  duration_bounds_sec?: [number, number];
}

export function listVoiceCandidates(bookId: string, heroId: string): Promise<VoiceCandidatesResponse> {
  return getJson(`${hero(bookId, heroId)}/voice/candidates`, { cache: 'no-store' });
}

export interface UserClick {
  kind: 'user_click';
  source: string;
  action_id: string;
  trusted: boolean;
}

/** Build the click proof from a real DOM event — never synthesize one. */
export function userClick(event: Event, source: string): UserClick {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return { kind: 'user_click', source, action_id: id, trusted: event.isTrusted === true };
}

/** EXPLICIT generation command: design `count` reference candidates from voice.timbre. */
export function designVoiceCandidates(bookId: string, heroId: string, action: UserClick, count = 3): Promise<unknown> {
  return postJson(`${hero(bookId, heroId)}/voice/candidates/design`, { count, client_action: action });
}

/**
 * EXPLICIT command too (the transcription runs on a GPU worker): the form
 * carries `client_action` as a JSON string — without it 400 no_user_action.
 */
export function uploadVoiceCandidate(bookId: string, heroId: string, file: File, refText: string, action: UserClick): Promise<{ name: string }> {
  const form = new FormData();
  form.append('file', file, file.name);
  if (refText.trim() !== '') form.append('ref_text', refText.trim());
  form.append('client_action', JSON.stringify(action));
  return postForm(`${hero(bookId, heroId)}/voice/candidates/upload`, form);
}

/** Delete a candidate (the pinned one — 409 candidate_locked, a pending one — 409 candidate_pending). */
export function deleteVoiceCandidate(bookId: string, heroId: string, name: string): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/voice/candidates/${encodeURIComponent(name)}`);
}

/** Pin a candidate as voice.reference with locked: true; `refText` — a corrected text of an uploaded sample. */
/**
 * Pin a candidate. `override` — «Использовать всё равно» for a candidate that
 * failed the transcript check (sent only when true; without it the server
 * answers 409 candidate_not_verified).
 */
export function pinVoiceReference(bookId: string, heroId: string, name: string, refText?: string, override?: boolean): Promise<unknown> {
  return postJson(`${hero(bookId, heroId)}/voice/reference`, {
    name, locked: true,
    ...(refText !== undefined ? { ref_text: refText } : {}),
    ...(override === true ? { override: true } : {}),
  });
}

export function clearVoiceReference(bookId: string, heroId: string): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/voice/reference`);
}

/** «Создать заново» (AUTO_VOICE_REFERENCE.md В6/В8): unpin a broken reference, reset the auto-series count. */
export function resetAutoVoice(bookId: string, heroId: string): Promise<{ saved?: boolean; unpinned?: boolean; reset_at?: string }> {
  return postJson(`${hero(bookId, heroId)}/voice/auto-reset`, {});
}

export interface VoiceAffected {
  count: number;
  scenes: { chapter_id: string; scene_id: string; video_ready: boolean }[];
  layers: string[];
}

/** Scenes voiced with a previous reference of this voice (computed on read, В9). */
export function voiceAffected(bookId: string, heroId: string): Promise<VoiceAffected> {
  return getJson(`${hero(bookId, heroId)}/voice/affected`, { cache: 'no-store' });
}

/** «Перегенерировать N сцен» — an ordinary generation command over the affected scenes. */
export function regenerateAffected(bookId: string, a: VoiceAffected, clientActionId: string): Promise<{ command_id: string }> {
  return postJson(`/book/${encodeURIComponent(bookId)}/generate`, {
    scope: { level: 'scenes', scene_ids: a.scenes.map((x) => x.scene_id) },
    layers: a.layers,
    mode: 'missing',
    client_action_id: clientActionId,
  });
}

export function voiceFileUrl(bookId: string, heroId: string, name: string): string {
  return mediaUrl(`${hero(bookId, heroId)}/voice/file/${encodeURIComponent(name)}`);
}

// ── Image references (backend step 7 — until then 404: the card degrades) ─

export function uploadImageRef(bookId: string, heroId: string, file: File, kind: string): Promise<unknown> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('kind', kind);
  return postForm(`${hero(bookId, heroId)}/image-refs`, form);
}

export function patchImageRef(bookId: string, heroId: string, index: number, fields: Record<string, unknown>): Promise<unknown> {
  return patchJson(`${hero(bookId, heroId)}/image-refs/${index}`, { fields });
}

export function deleteImageRef(bookId: string, heroId: string, index: number): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/image-refs/${index}`);
}

/** `sha` busts the browser cache when the file behind the same index changes. */
export function imageRefUrl(bookId: string, heroId: string, index: number, sha?: string | null): string {
  return mediaUrl(`${hero(bookId, heroId)}/image-refs/${index}/file${sha ? `?v=${sha.slice(0, 12)}` : ''}`);
}

// ── Portrait candidates of a look (IMAGE_REFERENCES.md §6.4) ────────────

/** READ — opening the card never starts a command. */
export function listImageCandidates(bookId: string, heroId: string, look: string): Promise<ImageCandidatesResponse> {
  return getJson(`${hero(bookId, heroId)}/image-refs/candidates?look=${encodeURIComponent(look)}`, { cache: 'no-store' });
}

/** `full_body` — the look reference A; without a kind the routes work with the portrait, as before. */
export type ImageRefKind = 'portrait' | 'full_body';

/** EXPLICIT command: one manual series of candidates (m-<series>-1, then -2; A — m-a<series>-…). */
export function createImageCandidates(bookId: string, heroId: string, look: string, action: UserClick, kind: ImageRefKind = 'portrait'): Promise<unknown> {
  return postJson(`${hero(bookId, heroId)}/image-refs/candidates`, { look, ...(kind === 'portrait' ? {} : { kind }), client_action: action });
}

/** READ: both references of a look — portrait and A, the marks. 404 on a server before stage 2. */
export function getLookImageRefs(bookId: string, heroId: string, look: string): Promise<LookImageRefs> {
  return getJson(`${hero(bookId, heroId)}/looks/${encodeURIComponent(look)}/image-refs`, { cache: 'no-store' });
}

/** The pinned A of a look. */
export function outfitUrl(bookId: string, heroId: string, look: string, sha?: string | null): string {
  return mediaUrl(`${hero(bookId, heroId)}/looks/${encodeURIComponent(look)}/outfit?variant=full${sha ? `&v=${sha.slice(0, 12)}` : ''}`);
}

/** READ: ready frames of this hero look that are out of date with the current references. */
export function imageRefsAffected(bookId: string, heroId: string, look: string): Promise<ImagesAffected> {
  return getJson(`${hero(bookId, heroId)}/image-refs/affected?look=${encodeURIComponent(look)}`, { cache: 'no-store' });
}

/** EXPLICIT command: the images (only them) of the scenes with out-of-date frames. */
export function generateAffectedImages(bookId: string, a: ImagesAffected, clientActionId: string): Promise<{ command_id: string }> {
  return postJson(`${book(bookId)}/generate`, {
    scope: { level: 'scenes', scene_ids: [...new Set(a.scenes.map((x) => x.scene_id))] },
    layers: ['image'],
    mode: 'missing',
    client_action_id: clientActionId,
  });
}

/** An own portrait — the backend stores it without a face check (`verdict: review`). */
export function uploadImageCandidate(bookId: string, heroId: string, file: File, look: string): Promise<unknown> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('look', look);
  return postForm(`${hero(bookId, heroId)}/image-refs/candidates/upload`, form);
}

export function deleteImageCandidate(bookId: string, heroId: string, name: string): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/image-refs/candidates/${encodeURIComponent(name)}`);
}

/** Pin a candidate (`retry_needed` only with `override: true` — «Использовать всё равно»). */
export function pinImageReference(bookId: string, heroId: string, look: string, candidateId: string, override?: boolean): Promise<unknown> {
  return postJson(`${hero(bookId, heroId)}/image-refs/reference`, {
    look,
    candidate_id: candidateId,
    ...(override === true ? { override: true } : {}),
  });
}

export function clearImageReference(bookId: string, heroId: string, look: string, kind: ImageRefKind = 'portrait'): Promise<unknown> {
  return deleteJson(`${hero(bookId, heroId)}/image-refs/reference?look=${encodeURIComponent(look)}${kind === 'portrait' ? '' : `&kind=${kind}`}`);
}

/** «Создать заново»: unpin a missing / mismatch reference and reset the series count. Starts nothing. */
export function resetImageReference(bookId: string, heroId: string, look: string, kind: ImageRefKind = 'portrait'): Promise<{ saved?: boolean; unpinned?: boolean; reset_at?: string }> {
  return postJson(`${hero(bookId, heroId)}/image-refs/auto-reset`, { look, ...(kind === 'portrait' ? {} : { kind }) });
}

/** A candidate file (square face crop is done in CSS: object-position). */
export function imageCandidateUrl(bookId: string, heroId: string, name: string, sha?: string | null): string {
  return mediaUrl(`${hero(bookId, heroId)}/image-refs/file/${encodeURIComponent(name)}${sha ? `?v=${sha.slice(0, 12)}` : ''}`);
}

/** The verdict in words: «не прошёл: лицо слишком мелкое» (no machine codes). */
export function imageCandidateText(c: ImageCandidate): string {
  // A with the soles at the bottom edge (feet_near_edge): review, not a failure.
  if (c.check_feet === true) return t('hero_feet_note');
  const line = imageCandidateLine(c);
  const words = line.detail.map(imageProblemKey).filter((k): k is NonNullable<typeof k> => k !== null).map((k) => t(k));
  return words.length > 0 ? `${t(line.key)}: ${words.join('; ')}` : t(line.key);
}

/** File name of a reference path ("voices/yura/ref_02.wav" → "ref_02.wav"). */
export function refFileName(file: string): string {
  return file.split('/').pop() ?? file;
}
