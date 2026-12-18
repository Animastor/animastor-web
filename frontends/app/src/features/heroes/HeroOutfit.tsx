// HeroOutfit — «Одежда»: the look reference A, the hero from head to toe in the
// clothes of the look (IMAGE_REFERENCES.md §3.5, HERO_CARD.md §6 «Реф облика A»).
// It stands next to the portrait block and follows its rules:
//   - opening only READS (GET …/looks/:id/image-refs); a series starts only by a click;
//   - a reference pinned by a PERSON locks the commands (409 reference_locked),
//     one pinned by code or an outdated one does not;
//   - replacing the reference starts nothing: the block says how many ready images
//     are out of date and offers the ordinary images command.
// A server before stage 2 has no such route: the block and the marks are absent.
import type { JSX } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { t, tf } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import { ApiError } from '../../api/client';
import { IconCheck, IconSparkle } from '../../app/icons';
import { Modal } from '../../lib/ui';
import { newClientActionId } from '../generation/generateApi';
import { CreatingDots, HeroZoomDialog, useHeroImageZoom } from './HeroImageBits';
import { trackHeroSeries } from '../../state/generateStore';
import {
  clearImageReference, createImageCandidates, deleteImageCandidate, errorText, generateAffectedImages, getLookImageRefs, imageCandidateText,
  imageCandidateUrl, imageRefsAffected, isUnavailable, outfitUrl, pinImageReference, refFileName, resetImageReference, userClick,
} from './heroApi';
import type { RefAbout, UserClick } from './heroApi';
import {
  canDeleteImageCandidate, canOverrideImageCandidate, canPinImageCandidate, episodicKey, hasWaist, imageCandidateLine, imageReferenceLocked,
  marksText, seriesExhausted, similarityPercent,
} from './heroModel';
import type { ImageCandidate, ImagesAffected, LookImageRefs } from './heroModel';

export type Act = (fn: () => Promise<unknown>, about?: RefAbout) => Promise<boolean>;

const POLL_MS = 3000;
const KIND = 'full_body' as const;

const STATE_KEYS: Record<string, StrKey> = {
  ok: 'hero_outfit_state_ok',
  missing: 'hero_img_state_missing',
  mismatch: 'hero_img_state_mismatch',
  outdated: 'hero_outfit_state_outdated',
};

/** Not deployed (404 …) or not configured on this server: there is nothing to show. */
function isAbsent(e: unknown): boolean {
  return isUnavailable(e) || (e instanceof ApiError && e.code === 'image_refs_unavailable');
}

/** Both references of a look; `refs` null — not read yet or the server has no such route. */
export function useLookImageRefs(bookId: string, heroId: string, lookId: string, heroRev: string | null): {
  refs: LookImageRefs | null; error: string | null; reload: () => Promise<void>;
} {
  const [refs, setRefs] = useState<LookImageRefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  const reload = useCallback(async () => {
    try {
      setRefs(await getLookImageRefs(bookId, heroId, lookId));
      setError(null);
    } catch (e) {
      if (isAbsent(e)) { setRefs(null); setError(null); } else setError(errorText(e, 'outfit'));
    } finally {
      setReads((n) => n + 1);
    }
  }, [bookId, heroId, lookId]);
  // Also after a hero change: new clothes or a new portrait make A outdated.
  useEffect(() => { void reload(); }, [reload, heroRev]);
  // The portrait counts too: an image command makes it first and A right after it.
  const pending = refs?.outfit?.pending === true || refs?.portrait?.pending === true;
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => { void reload(); }, POLL_MS);
    return () => clearTimeout(timer);
  }, [pending, reads, reload]);
  return { refs, error, reload };
}

/** «Проверьте приметы» (Р25): the model mixes up the sides — a person compares. */
export function MarksNote({ refs }: { refs: LookImageRefs | null }): JSX.Element | null {
  const marks = marksText(refs);
  if (!marks) return null;
  return (
    <div class="hero-sheet__warn hero-marks" data-testid="hero-marks">
      <strong>{t('hero_marks_title')}</strong>
      <span>{tf('hero_marks_text', marks.all)}</span>
      {marks.unclear !== '' && <span data-testid="hero-marks-unclear">{tf('hero_marks_unclear', marks.unclear)}</span>}
    </div>
  );
}

export function OutfitBlock({ bookId, heroId, heroRev, lookId, refs, error, reload, unsaved, busy, act }: {
  bookId: string; heroId: string; heroRev: string | null; lookId: string;
  refs: LookImageRefs | null; error: string | null; reload: () => Promise<void>;
  /** The look has unsaved changes: the server would draw the saved clothes. */
  unsaved: boolean;
  busy: boolean; act: Act;
}): JSX.Element | null {
  const [overrideCand, setOverrideCand] = useState<ImageCandidate | null>(null);
  const [askClothes, setAskClothes] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [affected, setAffected] = useState<ImagesAffected | null>(null);
  const [started, setStarted] = useState(false);
  const zoom = useHeroImageZoom();

  const data = refs?.outfit ?? null;
  const ref = data?.reference ?? null;
  const state = data?.reference_state ?? null;
  const usableSha = ref && state === 'ok' ? ref.sha256 : null;

  // READ: ready images drawn without this reference. Nothing is started from here.
  useEffect(() => {
    setAffected(null);
    if (!usableSha) return;
    let live = true;
    imageRefsAffected(bookId, heroId, lookId)
      .then((a) => { if (live && a && a.frames > 0) setAffected(a); })
      .catch(() => { /* the count is extra: without it the block works */ });
    return () => { live = false; };
  }, [bookId, heroId, lookId, usableSha, heroRev]);
  useEffect(() => { setStarted(false); }, [usableSha]);

  if (!data) return error ? <div class="hero-img-cands" data-testid="outfit-block"><p class="hero-sheet__error" role="alert">{error}</p></div> : null;

  const episodic = data.episodic ?? null;
  const pending = data.pending === true;
  const broken = state === 'missing' || state === 'mismatch';
  const stale = state === 'outdated';
  const locked = imageReferenceLocked(data);
  const auto = !!ref && data.reference_origin === 'auto';
  const others = data.candidates?.filter((c) => !c.pinned) ?? [];
  const pinnedCand = data.candidates?.find((c) => c.pinned) ?? null;
  const noPortrait = data.portrait_ready === false;
  const noClothes = data.clothes_empty === true;
  const exhausted = seriesExhausted(data);
  const series = data.series ?? null;

  const after = (fn: () => Promise<unknown>) => { void act(fn, 'outfit').then((ok) => { if (ok) void reload(); }); };
  const create = (action: UserClick) => {
    setResetDone(false);
    after(async () => {
      const res = await createImageCandidates(bookId, heroId, lookId, action, KIND);
      trackHeroSeries((res as { command_id?: string } | null)?.command_id);
      return res;
    });
  };
  const line = (c: ImageCandidate): string => {
    const similarity = c.status === 'ready' ? similarityPercent(c) : null;
    return [c.candidate_id, imageCandidateText(c), similarity !== null ? tf('hero_outfit_similarity', similarity) : null].filter(Boolean).join(' · ');
  };

  return (
    <div class="hero-img-cands hero-outfit" data-testid="outfit-block" data-look={lookId}>
      <div class="hero-ref__head">
        <span class="hero-ref__title">{t('hero_outfit_title')}</span>
        <span class={`hero-badge${ref ? ` hero-badge--${state ?? 'ok'}` : ''}`} data-testid="outfit-state">
          {t(ref ? STATE_KEYS[state ?? 'ok'] ?? 'hero_outfit_state_ok' : 'hero_outfit_state_none')}
        </span>
        {auto && <span class="hero-badge">{t('hero_ref_auto')}</span>}
        {pinnedCand?.verification_override === true && <span class="hero-badge hero-badge--override">{t('hero_ref_override_done')}</span>}
      </div>
      <p class="hero-field__hint">{t('hero_outfit_intro')}</p>
      {error && <p class="hero-sheet__error" role="alert">{error}</p>}

      {episodic ? <p class="hero-field__hint">{t(episodicKey(episodic))}</p> : (
        <>
          {noClothes
            ? <p class="hero-sheet__warn" data-testid="outfit-clothes-empty">{t('hero_outfit_clothes_empty')}</p>
            : data.clothes && <p class="hero-field__hint">{tf('hero_outfit_clothes', data.clothes)}</p>}

          {ref && (
            <div class="hero-ref__pinned">
              {broken
                ? <p class="hero-sheet__warn">{t(state === 'mismatch' ? 'hero_outfit_mismatch_hint' : 'hero_outfit_missing_hint')}</p>
                : <button type="button" class="hero-zoom-btn" aria-label={t('hero_outfit_title')}
                    onClick={() => zoom.openZoom(outfitUrl(bookId, heroId, lookId, ref.sha256), t('hero_outfit_title'))}>
                    <img class={'hero-outfit__pinned' + (stale ? ' hero-ref-stale' : '')} alt={t('hero_outfit_title')} loading="lazy" src={outfitUrl(bookId, heroId, lookId, ref.sha256)} />
                  </button>}
              {pinnedCand && <span class={`hero-ref__state hero-ref__state--${pinnedCand.verdict ?? 'ready'}`}>{line(pinnedCand)}</span>}
              {data.check_feet === true && (
                <div class="hero-sheet__warn hero-feet" data-testid="outfit-feet">
                  <span>{t('hero_feet_note')}</span>
                  <span>{t('hero_outfit_feet_hint')}</span>
                </div>
              )}
              <p class="hero-ref__meta">{[ref.model, refFileName(ref.file)].filter(Boolean).join(' · ')}</p>
              {stale && (
                <p class="hero-sheet__warn" data-testid="outfit-stale">
                  {t((data.stale_reasons ?? []).includes('outfit_changed') || !(data.stale_reasons ?? []).includes('portrait_changed')
                    ? 'hero_outfit_stale_outfit' : 'hero_outfit_stale_portrait')}
                </p>
              )}
              {auto && state === 'ok' && data.reference_auto_verdict === 'review' && <p class="hero-sheet__warn">{t('hero_outfit_auto_review')}</p>}
              <div class="hero-ref__actions">
                <button class="hero-link hero-link--danger" type="button" disabled={busy}
                  onClick={() => after(() => clearImageReference(bookId, heroId, lookId, KIND))}>
                  {t('hero_img_unpin')}
                </button>
              </div>
            </div>
          )}

          {affected && !started && (
            <div class="hero-ref__affected" data-testid="outfit-affected">
              <span>{tf('hero_img_affected', affected.frames)}</span>
              {(affected.video_scenes ?? 0) > 0 && <span class="hero-field__hint">{tf('hero_img_affected_video', affected.video_scenes ?? 0)}</span>}
              <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy} data-testid="outfit-affected-go"
                onClick={() => {
                  const a = affected;
                  const id = newClientActionId();
                  void act(() => generateAffectedImages(bookId, a, id), 'outfit').then((ok) => { if (ok) setStarted(true); });
                }}>
                {t('hero_img_affected_go')}
              </button>
            </div>
          )}
          {started && <p class="hero-field__hint" role="status" data-testid="outfit-affected-started">{t('hero_img_affected_started')}</p>}

          {others.length > 0 && (
            <div class="hero-outfit__options">
              {others.map((c) => (
                <div class="hero-outfit__option" key={c.name} data-candidate={c.name}>
                  {c.status === 'ready'
                    ? <button type="button" class="hero-zoom-btn" aria-label={c.candidate_id || t('hero_outfit_title')}
                        onClick={() => zoom.openZoom(imageCandidateUrl(bookId, heroId, c.name, c.sha256), c.candidate_id || t('hero_outfit_title'))}>
                        <img class="hero-outfit__img" alt="" loading="lazy" src={imageCandidateUrl(bookId, heroId, c.name, c.sha256)} />
                      </button>
                    : c.status === 'pending'
                      ? <div class="hero-outfit__img hero-img-cand__img--empty"><CreatingDots /></div>
                      : <div class="hero-outfit__img hero-img-cand__img--empty">{t(imageCandidateLine(c).key)}</div>}
                  <span class={`hero-ref__state hero-ref__state--${c.check_feet === true ? 'review' : (c.verdict ?? c.status ?? 'ready')}`}>{line(c)}</span>
                  {c.status === 'ready' && !hasWaist(c) && <span class="hero-field__hint">{t('hero_outfit_no_waist')}</span>}
                  <div class="hero-ref__actions">
                    {canPinImageCandidate(c) && hasWaist(c) && !locked && (
                      <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy}
                        onClick={() => after(() => pinImageReference(bookId, heroId, lookId, c.candidate_id ?? ''))}>
                        <IconCheck width={14} height={14} /> {t('hero_img_pin')}
                      </button>
                    )}
                    {canOverrideImageCandidate(c) && hasWaist(c) && !locked && (
                      <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy} onClick={() => setOverrideCand(c)}>
                        {t('hero_ref_override')}
                      </button>
                    )}
                    {canDeleteImageCandidate(c) && (
                      <button class="hero-link hero-link--danger" type="button" disabled={busy}
                        onClick={() => after(() => deleteImageCandidate(bookId, heroId, c.name))}>
                        {t('hero_img_delete_candidate')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {!ref && others.length === 0 && !pending && <p class="hero-empty">{t('hero_outfit_empty')}</p>}
          {pending && <p class="hero-empty" data-testid="outfit-pending">{t('hero_outfit_pending')}</p>}

          {locked && <p class="hero-field__hint">{t('hero_outfit_locked_hint')}</p>}
          {!locked && noPortrait && <p class="hero-field__hint" data-testid="outfit-no-portrait">{t('hero_outfit_need_portrait')}</p>}
          {!locked && unsaved && <p class="hero-field__hint">{t('look_save_first')}</p>}
          <div class="hero-ref__actions">
            {/* The only series command of the block — fired by this click (or by the click of the dialog below). */}
            {!locked && (
              <button class="btn btn--outlined hero-btn-sm" type="button" data-testid="outfit-create" disabled={busy || pending || noPortrait || unsaved}
                onClick={(e) => { if (noClothes) setAskClothes(true); else create(userClick(e, 'hero_card.outfit_design')); }}>
                <IconSparkle width={14} height={14} /> {t(ref && !broken ? 'hero_stale_regenerate' : 'hero_outfit_create')}
              </button>
            )}
            {(broken || (exhausted && !locked)) && (
              <button class="btn btn--outlined hero-btn-sm" type="button" data-testid="outfit-recreate" disabled={busy || pending}
                onClick={() => {
                  void act(() => resetImageReference(bookId, heroId, lookId, KIND), 'outfit').then((ok) => { if (ok) { setResetDone(true); void reload(); } });
                }}>
                {t('hero_img_recreate')}
              </button>
            )}
          </div>
          {resetDone && <p class="hero-field__hint" role="status">{t('hero_img_reset_done')}</p>}
          {series && <p class="hero-field__hint">{tf('hero_img_series', series.in_window ?? 0, series.per_day ?? 2)}</p>}
        </>
      )}

      <HeroZoomDialog state={zoom} />

      {askClothes && (
        <Modal title={t('hero_outfit_clothes_confirm_title')} onClose={() => setAskClothes(false)}
          footer={[
            <button key="c" class="btn btn--outlined" type="button" onClick={() => setAskClothes(false)}>{t('hero_cancel')}</button>,
            <button key="g" class="btn" type="button" disabled={busy} data-testid="outfit-clothes-go"
              onClick={(e) => { setAskClothes(false); create(userClick(e, 'hero_card.outfit_design')); }}>
              {t('hero_outfit_clothes_confirm_go')}
            </button>,
          ]}>
          <p class="modal__notice">{t('hero_outfit_clothes_confirm')}</p>
        </Modal>
      )}
      {overrideCand && (
        <Modal title={t('hero_outfit_override_title')} onClose={() => setOverrideCand(null)}
          footer={[
            <button key="c" class="btn btn--outlined" type="button" onClick={() => setOverrideCand(null)}>{t('hero_cancel')}</button>,
            <button key="o" class="btn" type="button" disabled={busy} data-testid="outfit-override-confirm"
              onClick={() => {
                const id = overrideCand.candidate_id ?? '';
                setOverrideCand(null);
                after(() => pinImageReference(bookId, heroId, lookId, id, true));
              }}>
              {t('hero_ref_override')}
            </button>,
          ]}>
          <p class="modal__notice">{t('hero_outfit_override_confirm')}</p>
        </Modal>
      )}
    </div>
  );
}
