// HeroLooks — the «Looks» section of the hero sheet (HERO_CARD.md §5a), in
// the spirit of an RPG equipment screen: «Base (global)» + named looks. A
// look REPLACES passport fields; chapters and scenes reference it.
//
// Selecting a look shows the final characteristics (fields that differ from
// the base are highlighted, the base value stays visible under them), the
// slot for the look's reference image (generation is a future task — only
// the slot and image_ref exist) and where the look is in effect (a tap goes
// to that scene). Create / rename / edit / delete / assign are immediate
// actions through the look endpoints; nothing here generates anything.
import type { JSX } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, tf } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import { IconAdd, IconCheck, IconImage, IconSparkle } from '../../app/icons';
import { Modal } from '../../lib/ui';
import {
  assignLook, clearImageReference, createImageCandidates, createLook, deleteImageCandidate, deleteLook, errorText,
  imageCandidateText, imageCandidateUrl, isUnavailable, listImageCandidates, lookImageUrl, patchLook, pinImageReference, refFileName, resetImageReference,
  uploadImageCandidate, userClick,
} from './heroApi';
import {
  BASE_LOOK, LOOK_FIELDS, canDeleteImageCandidate, canOverrideImageCandidate, canPinImageCandidate, diffAssignment, diffLook,
  draftFromLook, episodicKey, findLook, imageCandidateLine, imageReferenceLocked, imageStateKey, isEmptyAssignment,
  lookFieldsFromDraft, lookPlaceKey, lookUsesBaseAppearance, lookUsage, passportChangedNote, portraitRef, previewLook, tokensToText, validateLookDraft,
  seriesExhausted, validateNewLookId, lookChapterLabel, lookSceneLabel,
} from './heroModel';
import { MarksNote, OutfitBlock, useLookImageRefs } from './HeroOutfit';
import { CreatingDots, HeroZoomDialog, useHeroImageZoom } from './HeroImageBits';
import { trackHeroSeries } from '../../state/generateStore';
import type { UserClick } from './heroApi';
import type { Act } from './HeroOutfit';
import type { Hero, HeroLook, ImageCandidate, ImageCandidatesResponse, LookChapter, LookDraft, LookField, LookPlace } from './heroModel';


/** The candidate list is re-read this often while a series runs (HERO_CARD.md §6). */
const CANDIDATES_POLL_MS = 3000;

const FIELD_LABELS: Record<LookField, StrKey> = {
  appearance: 'field_appearance',
  clothes: 'field_clothes',
  video_tokens: 'field_video_tokens',
};

export function placeLabel(p: LookPlace): string {
  return p.sceneId === null ? p.chapterLabel : `${p.chapterLabel} · ${p.sceneLabel}`;
}

export function HeroLooks({ bookId, hero, chapters, busy, act, onNavigate }: {
  bookId: string;
  hero: Hero;
  chapters: LookChapter[];
  busy: boolean;
  act: Act;
  /** Go to a chapter / scene in the editor (sceneId null — first scene of the chapter). */
  onNavigate: (chapterId: string, sceneId: string | null) => void;
}): JSX.Element {
  const looks = hero.looks ?? [];
  const [selected, setSelected] = useState<string>(BASE_LOOK);
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const usage = useMemo(() => lookUsage(chapters, hero.id), [chapters, hero.id]);

  const look = findLook(hero, selected);
  // Портреты обликов: базовый + каждый облик. Р10 — облик с базовой
  // внешностью показывает базовый портрет с подписью «как базовый».
  const baseRef = portraitRef(hero, BASE_LOOK);
  const baseState = baseRef?.state ?? null;
  const portraitItems = [
    { id: BASE_LOOK, label: t('look_base'), ref: baseRef, state: baseState, usesBase: false, asBase: false },
    ...looks.map((l) => {
      const usesBase = lookUsesBaseAppearance(hero, l.id);
      // The server shows an own portrait first, then the base one (resolveLookImageRef).
      const ref = l.image_ref ?? (usesBase ? baseRef : null);
      return { id: l.id, label: l.label || l.id, ref, state: ref?.state ?? null, usesBase, asBase: usesBase && !l.image_ref && !!ref };
    }),
  ];
  const selectedItem = portraitItems.find((p) => p.id === (look ? look.id : BASE_LOOK)) ?? portraitItems[0];
  // The selected look was deleted (here or elsewhere) → back to the base.
  useEffect(() => { if (selected !== BASE_LOOK && !look) setSelected(BASE_LOOK); }, [selected, look]);
  useEffect(() => { setSelected(BASE_LOOK); }, [hero.id]);

  const [draft, setDraft] = useState<LookDraft>(() => draftFromLook(look));
  const lookKey = look ? JSON.stringify([look.id, look.label, look.fields, look.notes ?? '']) : '';
  useEffect(() => { setDraft(draftFromLook(look)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [lookKey]);

  const resolved = previewLook(hero, look ? look.id : BASE_LOOK);
  const places = look ? usage[look.id] ?? [] : [];
  const forcedBase = usage[BASE_LOOK] ?? [];
  const changes = look ? diffLook(look, draft) : {};
  const dirty = Object.keys(changes).length > 0;
  const errors = look ? validateLookDraft(draft) : [];
  const set = <K extends keyof LookDraft>(key: K, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  if (!resolved) return <p class="hero-empty">{t('hero_passport_empty')}</p>;

  const draftValue: Record<LookField, string> = { appearance: draft.appearance, clothes: draft.clothes, video_tokens: draft.videoTokens };
  const draftKey: Record<LookField, keyof LookDraft> = { appearance: 'appearance', clothes: 'clothes', video_tokens: 'videoTokens' };
  const baseText = (f: LookField): string => (f === 'video_tokens' ? tokensToText(resolved.base.video_tokens) : resolved.base[f]);

  return (
    <div class="hero-looks">
      <div class="hero-looks__slots" role="tablist" aria-label={t('hero_section_looks')}>
        <button type="button" role="tab" aria-selected={!look}
          class={'hero-look-slot' + (!look ? ' hero-look-slot--on' : '')} onClick={() => setSelected(BASE_LOOK)}>
          <span class="hero-look-slot__name">{t('look_base')}</span>
          <span class="hero-look-slot__meta">{t('look_base_meta')}</span>
        </button>
        {looks.map((l) => (
          <button key={l.id} type="button" role="tab" aria-selected={look?.id === l.id}
            class={'hero-look-slot' + (look?.id === l.id ? ' hero-look-slot--on' : '') + (l.evidence?.status === 'suggested' ? ' hero-look-slot--suggested' : '')}
            onClick={() => setSelected(l.id)}>
            <span class="hero-look-slot__name">{l.label || l.id}</span>
            <span class="hero-look-slot__meta">
              {(usage[l.id] ?? []).length > 0 ? tf('look_slot_places', (usage[l.id] ?? []).length) : t('look_slot_unused')}
            </span>
          </button>
        ))}
        <button type="button" class="hero-look-slot hero-look-slot--add" disabled={busy} onClick={() => setCreating(true)}>
          <IconAdd width={18} height={18} />
          <span class="hero-look-slot__name">{t('look_add')}</span>
        </button>
      </div>

      <div class="hero-look-portraits" role="group" aria-label={t('hero_img_ref')} data-testid="look-portraits">
        {portraitItems.map((p) => {
          const shown = p.ref && p.state !== 'missing' && p.state !== 'mismatch';
          return (
            <button key={p.id} type="button" data-look={p.id}
              class={'hero-look-portrait' + (selectedItem?.id === p.id ? ' hero-look-portrait--on' : '')}
              aria-pressed={selectedItem?.id === p.id} onClick={() => setSelected(p.id)}>
              <span class="hero-look-portrait__frame">
                {shown
                  ? <img class={'hero-look-portrait__img' + (p.state === 'outdated' ? ' hero-ref-stale' : '')} src={lookImageUrl(bookId, hero.id, p.id, p.ref?.sha256)} alt="" loading="lazy" />
                  : <span class="hero-look-portrait__empty"><IconImage width={18} height={18} /></span>}
                {p.asBase && <span class="hero-look-portrait__as-base">{t('hero_img_as_base')}</span>}
              </span>
              <span class="hero-look-portrait__name">{p.label}</span>
              <span class={`hero-look-portrait__state hero-look-portrait__state--${p.state ?? 'none'}`}>
                {p.ref ? t(imageStateKey(p.state)) : t('hero_img_state_none')}
              </span>
            </button>
          );
        })}
      </div>

      <div class="hero-look">
        <div class="hero-look__image">
          {selectedItem?.ref && selectedItem.state !== 'missing' && selectedItem.state !== 'mismatch'
            ? <img class={'hero-look__img' + (selectedItem.state === 'outdated' ? ' hero-ref-stale' : '')} alt="" loading="lazy"
                src={lookImageUrl(bookId, hero.id, selectedItem.id, selectedItem.ref.sha256)} />
            : <span class="hero-look__image-empty"><IconImage width={22} height={22} />{t(look ? 'look_image_slot' : 'look_image_slot_base')}</span>}
        </div>

        <div class="hero-look__stats">
          {look && (
            <label class="edit-field hero-field">
              <span class="edit-field__label">{t('look_field_label')}</span>
              <input class="edit-field__input" type="text" value={draft.label} onInput={(e) => set('label', (e.target as HTMLInputElement).value)} />
            </label>
          )}
          {LOOK_FIELDS.map((f) => {
            const overridden = look ? draftValue[f].trim() !== '' : false;
            return (
              <div class={'hero-look-stat' + (overridden ? ' hero-look-stat--changed' : '')} key={f} data-field={f}>
                <div class="hero-look-stat__head">
                  <span class="edit-field__label">{t(FIELD_LABELS[f])}</span>
                  {overridden && <span class="hero-badge hero-badge--changed">{t('look_changed')}</span>}
                </div>
                {look
                  ? <textarea class="edit-field__input edit-field__input--area" rows={f === 'video_tokens' ? 1 : 2}
                      value={draftValue[f]} placeholder={baseText(f) || '—'}
                      onInput={(e) => set(draftKey[f], (e.target as HTMLTextAreaElement).value)} />
                  : <div class="hero-look-stat__value">{baseText(f) || '—'}</div>}
                {look && overridden && <div class="hero-look-stat__base">{tf('look_base_value', baseText(f) || '—')}</div>}
              </div>
            );
          })}
          {look && <p class="hero-field__hint">{t('look_fields_hint')}</p>}
          {look?.evidence?.quote && <blockquote class="hero-look__quote">«{look.evidence.quote}»</blockquote>}
          {errors.filter((e) => dirty || e !== 'look_err_empty').map((e) => <div class="hero-sheet__error" key={e}>{tf(e, 4)}</div>)}

          {look && (
            <div class="hero-ref__actions">
              <button class="btn hero-btn-sm" type="button" disabled={busy || !dirty || errors.length > 0}
                onClick={() => void act(() => patchLook(bookId, hero.id, look.id, changes))}>
                {dirty ? `${t('look_save')} *` : t('look_save')}
              </button>
              <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy || dirty} title={dirty ? t('look_save_first') : undefined}
                onClick={() => setAssigning(true)}>{t('look_assign')}</button>
              <button class="hero-link hero-link--danger" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('look_delete')}</button>
            </div>
          )}
        </div>
      </div>

      {/* The key remounts the blocks per look: a late answer of the previous look never shows (or pins) here. */}
      <LookReferences key={`${hero.id}:${selectedItem?.id ?? BASE_LOOK}`} bookId={bookId} heroId={hero.id} heroRev={hero.rev ?? null}
        lookId={selectedItem?.id ?? BASE_LOOK} usesBaseLook={selectedItem?.usesBase === true}
        hasOwnRef={!look || !!look.image_ref} unsaved={!!look && dirty} busy={busy} act={act} />

      <div class="hero-look__places">
        <span class="hero-ref__title">{t('look_places_title')}</span>
        {!look && <span class="hero-look__place-note">{t('look_places_base')}</span>}
        {look && places.length === 0 && <span class="hero-look__place-note">{t('look_places_none')}</span>}
        {(look ? places : forcedBase).map((p) => (
          <button key={lookPlaceKey(p.chapterId, p.sceneId)} type="button" class="hero-chip hero-chip--toggle hero-look__place"
            title={t('look_place_go')} onClick={() => onNavigate(p.chapterId, p.sceneId)}>
            {placeLabel(p)}
          </button>
        ))}
      </div>

      {creating && (
        <CreateLookDialog hero={hero} onClose={() => setCreating(false)}
          onCreate={async (body) => {
            let id = body.id ?? '';
            const ok = await act(async () => { const res = await createLook(bookId, hero.id, body); id = res?.look_id ?? id; });
            if (ok) { setCreating(false); if (id) setSelected(id); }
            return ok;
          }} />
      )}

      {assigning && look && (
        <AssignLookDialog hero={hero} look={look} chapters={chapters} current={places} busy={busy}
          onClose={() => setAssigning(false)}
          onApply={async (checked) => {
            const { assign, release } = diffAssignment(places, checked);
            const ok = await act(async () => {
              if (!isEmptyAssignment(release)) await assignLook(bookId, hero.id, null, release);
              if (!isEmptyAssignment(assign)) await assignLook(bookId, hero.id, look.id, assign);
            });
            if (ok) setAssigning(false);
          }} />
      )}

      {confirmDelete && look && (
        <Modal title={t('look_delete_title')} onClose={() => { if (!busy) setConfirmDelete(false); }}
          footer={[
            <button key="c" class="btn btn--outlined" type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>{t('hero_cancel')}</button>,
            <button key="d" class="btn btn--error-solid" type="button" disabled={busy}
              onClick={() => void act(() => deleteLook(bookId, hero.id, look.id)).then((ok) => { if (ok) setConfirmDelete(false); })}>
              {t('entity_delete')}
            </button>,
          ]}>
          <p class="modal__notice">{tf('look_delete_confirm', look.label || look.id, places.length)}</p>
        </Modal>
      )}
    </div>
  );
}

function CreateLookDialog({ hero, onClose, onCreate }: {
  hero: Hero;
  onClose: () => void;
  onCreate: (body: { id?: string; label: string; fields: HeroLook['fields'] }) => Promise<boolean>;
}): JSX.Element {
  const [draft, setDraft] = useState<LookDraft>(() => draftFromLook(null));
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const idError = validateNewLookId(id, hero);
  const errors = validateLookDraft(draft);
  const set = (key: keyof LookDraft, value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const base = hero.passport ?? {};
  const canSave = !busy && !idError && errors.length === 0;

  return (
    <Modal title={t('look_add_title')} onClose={() => { if (!busy) onClose(); }}
      footer={[
        <button key="c" class="btn btn--outlined" type="button" disabled={busy} onClick={onClose}>{t('hero_cancel')}</button>,
        <button key="s" class="btn" type="button" disabled={!canSave}
          onClick={() => { setBusy(true); void onCreate({ ...(id.trim() ? { id: id.trim() } : {}), label: draft.label.trim(), fields: lookFieldsFromDraft(draft) }).then((ok) => { if (!ok) setBusy(false); }); }}>
          {t('edit_save')}
        </button>,
      ]}>
      <label class="edit-field hero-field">
        <span class="edit-field__label">{t('look_field_label')}</span>
        <input class="edit-field__input" type="text" value={draft.label} autofocus onInput={(e) => set('label', (e.target as HTMLInputElement).value)} />
      </label>
      <label class="edit-field hero-field">
        <span class="edit-field__label">{t('field_appearance')}</span>
        <textarea class="edit-field__input edit-field__input--area" rows={2} value={draft.appearance} placeholder={base.appearance ?? ''}
          onInput={(e) => set('appearance', (e.target as HTMLTextAreaElement).value)} />
      </label>
      <label class="edit-field hero-field">
        <span class="edit-field__label">{t('field_clothes')}</span>
        <textarea class="edit-field__input edit-field__input--area" rows={2} value={draft.clothes} placeholder={base.clothes ?? ''}
          onInput={(e) => set('clothes', (e.target as HTMLTextAreaElement).value)} />
      </label>
      <label class="edit-field hero-field">
        <span class="edit-field__label">{t('field_video_tokens')}</span>
        <input class="edit-field__input" type="text" value={draft.videoTokens} placeholder={tokensToText(base.video_tokens)}
          onInput={(e) => set('videoTokens', (e.target as HTMLInputElement).value)} />
      </label>
      <p class="hero-field__hint">{t('look_fields_hint')}</p>
      <label class="edit-field hero-field">
        <span class="edit-field__label">{t('hero_field_id')}</span>
        <input class="edit-field__input" type="text" value={id} autocapitalize="off" spellcheck={false} onInput={(e) => setId((e.target as HTMLInputElement).value)} />
        <span class="hero-field__hint">{idError ? t(idError) : t('look_add_id_hint')}</span>
      </label>
    </Modal>
  );
}

function AssignLookDialog({ hero, look, chapters, current, busy, onClose, onApply }: {
  hero: Hero; look: HeroLook; chapters: LookChapter[]; current: LookPlace[]; busy: boolean;
  onClose: () => void; onApply: (checked: Set<string>) => Promise<void>;
}): JSX.Element {
  const [checked, setChecked] = useState<Set<string>>(() => new Set(current.map((p) => lookPlaceKey(p.chapterId, p.sceneId))));
  const toggle = (key: string) => setChecked((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const rows = chapters.filter((c) => c.chapter_id);

  return (
    <Modal title={tf('look_assign_title', look.label || look.id)} onClose={() => { if (!busy) onClose(); }}
      footer={[
        <button key="c" class="btn btn--outlined" type="button" disabled={busy} onClick={onClose}>{t('hero_cancel')}</button>,
        <button key="s" class="btn" type="button" disabled={busy} onClick={() => void onApply(checked)}>{t('look_assign_apply')}</button>,
      ]}>
      <p class="hero-field__hint">{t('look_assign_hint')}</p>
      <div class="hero-assign">
        {rows.map((ch) => {
          const chapterId = ch.chapter_id as string;
          const chKey = lookPlaceKey(chapterId, null);
          // Scenes are offered only where the hero takes part.
          const scenes = (ch.scenes ?? []).filter((s) => s.scene_id && (s.participants ?? []).includes(hero.id));
          const head = { chapterId, chapterLabel: lookChapterLabel(ch) };
          return (
            <div class="hero-assign__chapter" key={chapterId}>
              <label class="hero-assign__row">
                <input type="checkbox" checked={checked.has(chKey)} onChange={() => toggle(chKey)} />
                <span>{placeLabel({ ...head, sceneId: null, sceneLabel: '' })}</span>
              </label>
              {scenes.map((sc) => {
                const scKey = lookPlaceKey(chapterId, sc.scene_id as string);
                return (
                  <label class="hero-assign__row hero-assign__row--scene" key={scKey}>
                    <input type="checkbox" checked={checked.has(scKey)} onChange={() => toggle(scKey)} />
                    <span>{lookSceneLabel(sc)}</span>
                  </label>
                );
              })}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

// ── Portrait candidates of one look (IMAGE_REFERENCES.md §6.4) ───────────
//
// Opening the card only READS the list; «Создать портреты» is the only
// generation command and it carries the client_action of this click. While a
// series runs the list is re-read every 3 s (until it ends or the block closes).
// A portrait in state ok hides the commands (the server answers 409
// reference_locked) — «Снять» first; an outdated one does not lock them.

/** The portrait and, next to it, «Одежда» (the look reference A) with the marks to check above both. */
function LookReferences({ unsaved, ...p }: {
  bookId: string; heroId: string; heroRev: string | null; lookId: string; usesBaseLook: boolean; hasOwnRef: boolean; unsaved: boolean; busy: boolean; act: Act;
}): JSX.Element {
  const look = useLookImageRefs(p.bookId, p.heroId, p.lookId, p.heroRev);
  return (
    <>
      <MarksNote refs={look.refs} />
      <div class="hero-look-refs">
        <ImageCandidatesBlock {...p} />
        <OutfitBlock bookId={p.bookId} heroId={p.heroId} heroRev={p.heroRev} lookId={p.lookId} unsaved={unsaved} busy={p.busy} act={p.act} {...look} />
      </div>
    </>
  );
}

function ImageCandidatesBlock({ bookId, heroId, heroRev, lookId, usesBaseLook, hasOwnRef, busy, act }: {
  bookId: string; heroId: string; heroRev: string | null; lookId: string; usesBaseLook: boolean; hasOwnRef: boolean; busy: boolean; act: Act;
}): JSX.Element | null {
  const [data, setData] = useState<ImageCandidatesResponse | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  const [overrideCand, setOverrideCand] = useState<ImageCandidate | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const zoom = useHeroImageZoom();

  const load = useCallback(async () => {
    try {
      const res = await listImageCandidates(bookId, heroId, lookId);
      setData({ ...res, candidates: Array.isArray(res?.candidates) ? res.candidates : [] });
      setUnavailable(false);
      setError(null);
    } catch (e) {
      if (isUnavailable(e)) { setUnavailable(true); setData(null); } else setError(errorText(e));
    } finally {
      setReads((n) => n + 1);
    }
  }, [bookId, heroId, lookId]);

  // Also after a hero change: a new appearance makes the portrait outdated.
  useEffect(() => { void load(); }, [load, heroRev]);
  // While a portrait series runs, re-read the list every 3 s. `reads` re-arms the
  // timer after a failed read too: one network error must not stop the polling.
  useEffect(() => {
    if (data?.pending !== true) return;
    const timer = setTimeout(() => { void load(); }, CANDIDATES_POLL_MS);
    return () => clearTimeout(timer);
  }, [data?.pending, reads, load]);

  const ref = data?.reference ?? null;
  const state = data?.reference_state ?? null;
  const pending = data?.pending === true;
  const episodic = data?.episodic ?? null;
  const broken = state === 'missing' || state === 'mismatch';
  // reference_locked (409) is only for a usable portrait pinned by a person: an outdated one and
  // one pinned by code (origin auto) may be replaced at once.
  const locked = imageReferenceLocked(data);
  const auto = !!ref && data?.reference_origin === 'auto';
  // Р10: a look with the base appearance uses the base portrait — the server refuses its own series (409).
  const asBase = usesBaseLook || (lookId !== BASE_LOOK && data?.ref_look === BASE_LOOK);
  const readOnly = locked || asBase;
  // «Снять» / «Создать заново» act on the look's OWN portrait, never on the base one it borrows.
  const ownRef = !!ref && (!asBase || hasOwnRef);
  const pinnedCand = (data?.candidates ?? []).find((c) => c.pinned) ?? null;
  const others = (data?.candidates ?? []).filter((c) => !c.pinned);
  const series = data?.series ?? null;
  const exhausted = seriesExhausted(data);
  const overridden = pinnedCand?.verification_override === true;

  const after = (fn: () => Promise<unknown>) => { void act(fn).then((ok) => { if (ok) void load(); }); };
  const startSeries = (action: UserClick) => after(async () => {
    const res = await createImageCandidates(bookId, heroId, lookId, action);
    trackHeroSeries((res as { command_id?: string } | null)?.command_id);
    return res;
  });

  return (
    <div class="hero-img-cands" data-testid="image-candidates" data-look={lookId}>
      <div class="hero-ref__head">
        <span class="hero-ref__title">{t('hero_img_candidates_title')}</span>
        {ref && state && <span class={`hero-badge hero-badge--${state}`}>{t(imageStateKey(state))}</span>}
        {asBase && <span class="hero-badge hero-badge--changed">{t('hero_img_as_base')}</span>}
        {auto && <span class="hero-badge">{t('hero_ref_auto')}</span>}
        {overridden && <span class="hero-badge hero-badge--override">{t('hero_ref_override_done')}</span>}
      </div>

      {error && <p class="hero-sheet__error" role="alert">{error}</p>}
      {unavailable && <p class="hero-empty">{t('hero_img_unavailable')}</p>}
      {!unavailable && episodic && <p class="hero-field__hint">{t(episodicKey(episodic))}</p>}

      {!unavailable && !episodic && (
        <>
          {ref && (
            <div class="hero-ref__pinned">
              {broken
                ? <p class="hero-sheet__warn">{t(state === 'mismatch' ? 'hero_img_mismatch_hint' : 'hero_img_missing_hint')}</p>
                : <button type="button" class="hero-zoom-btn" aria-label={t('hero_img_ref')}
                    onClick={() => zoom.openZoom(lookImageUrl(bookId, heroId, lookId, ref.sha256), t('hero_img_ref'))}>
                    <img class={'hero-img-cands__pinned' + (state === 'outdated' ? ' hero-ref-stale' : '')} alt="" loading="lazy" src={lookImageUrl(bookId, heroId, lookId, ref.sha256)} />
                  </button>}
              {pinnedCand && (
                <span class={`hero-ref__state hero-ref__state--${pinnedCand.verdict ?? 'ready'}`} data-testid="hero-img-pinned-verdict">
                  {[pinnedCand.candidate_id, imageCandidateText(pinnedCand)].filter(Boolean).join(' · ')}
                </span>
              )}
              {pinnedCand?.source === 'uploaded' && <span class="hero-badge">{t('hero_img_uploaded')}</span>}
              <p class="hero-ref__meta">
                {[ref.source, ref.model, ref.seed != null ? `seed ${ref.seed}` : null, refFileName(ref.file)].filter(Boolean).join(' · ')}
              </p>
              {state === 'outdated' && <p class="hero-sheet__warn">{t('hero_img_outdated_hint')}</p>}
              {passportChangedNote(data?.reference_freshness, data?.reference_warning)
                && <p class="hero-sheet__warn" data-testid="hero-img-passport-changed">{t('hero_img_passport_changed')}</p>}
              {ownRef && <div class="hero-ref__actions">
                <button class="hero-link hero-link--danger" type="button" disabled={busy}
                  onClick={() => after(() => clearImageReference(bookId, heroId, lookId))}>
                  {t('hero_img_unpin')}
                </button>
                {broken && (
                  <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy}
                    onClick={() => after(() => resetImageReference(bookId, heroId, lookId))}>
                    {t('hero_img_recreate')}
                  </button>
                )}
              </div>}
            </div>
          )}
          {asBase && <p class="hero-field__hint">{t('hero_err_image_uses_base')}</p>}
          {locked && !asBase && <p class="hero-field__hint">{t('hero_img_locked_hint')}</p>}

          {others.map((c) => {
            const line = imageCandidateLine(c);
            const uploaded = c.source === 'uploaded';
            return (
              <div class="hero-img-cand" key={c.name} data-candidate={c.name}>
                {c.status === 'ready'
                  ? <button type="button" class="hero-zoom-btn" aria-label={c.candidate_id || t('hero_img_candidates_title')}
                      onClick={() => zoom.openZoom(imageCandidateUrl(bookId, heroId, c.name, c.sha256), c.candidate_id || t('hero_img_candidates_title'))}>
                      <img class="hero-img-cand__img" alt="" loading="lazy" src={imageCandidateUrl(bookId, heroId, c.name, c.sha256)} />
                    </button>
                  : c.status === 'pending'
                    ? <div class="hero-img-cand__img hero-img-cand__img--empty"><CreatingDots /></div>
                    : <div class="hero-img-cand__img hero-img-cand__img--empty">{t(line.key)}</div>}
                <div class="hero-img-cand__main">
                  <span class={`hero-ref__state hero-ref__state--${c.verdict ?? c.status ?? 'ready'}`}>
                    {[c.candidate_id, imageCandidateText(c)].filter(Boolean).join(' · ')}
                  </span>
                  {uploaded && <span class="hero-badge" data-testid="hero-img-uploaded">{t('hero_img_uploaded')}</span>}
                  <div class="hero-ref__actions">
                    {canPinImageCandidate(c) && !readOnly && (
                      <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy}
                        onClick={() => after(() => pinImageReference(bookId, heroId, lookId, c.candidate_id ?? ''))}>
                        <IconCheck width={14} height={14} /> {t('hero_img_pin')}
                      </button>
                    )}
                    {canOverrideImageCandidate(c) && !readOnly && (
                      <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy}
                        onClick={() => setOverrideCand(c)}>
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
              </div>
            );
          })}
          {data && !ref && others.length === 0 && !pending && <p class="hero-empty">{t('hero_img_no_candidates')}</p>}
          {pending && <p class="hero-empty" data-testid="hero-img-pending">{t('hero_img_pending')}</p>}

          {!readOnly && (
            <div class="hero-ref__actions">
              {/* The only generation command of the block — fired by this click. */}
              <button class="btn btn--outlined hero-btn-sm" type="button" data-testid="hero-img-create"
                disabled={busy || pending}
                onClick={(e) => {
                  const action = userClick(e, 'hero_card.image_design');
                  startSeries(action);
                }}>
                <IconSparkle width={14} height={14} /> {t(ref && !broken ? 'hero_stale_regenerate' : 'hero_img_create')}
              </button>
              {/* The day limit is spent: reset the count (a broken portrait has this button above). */}
              {exhausted && !broken && (
                <button class="btn btn--outlined hero-btn-sm" type="button" data-testid="hero-img-reset" disabled={busy || pending}
                  onClick={() => after(() => resetImageReference(bookId, heroId, lookId))}>
                  {t('hero_img_recreate')}
                </button>
              )}
              <button class="btn btn--outlined hero-btn-sm" type="button" disabled={busy || pending}
                onClick={() => fileInput.current?.click()}>
                <IconAdd width={14} height={14} /> {t('hero_img_upload_own')}
              </button>
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden
                onChange={(e) => {
                  const input = e.target as HTMLInputElement;
                  const file = input.files?.[0];
                  input.value = '';
                  if (file) after(() => uploadImageCandidate(bookId, heroId, file, lookId));
                }} />
            </div>
          )}
          {series && <p class="hero-field__hint">{tf('hero_img_series', series.in_window ?? 0, series.per_day ?? 2)}</p>}
        </>
      )}

      <HeroZoomDialog state={zoom} />

      {overrideCand && (
        <Modal title={t('hero_err_image_override')} onClose={() => { if (!busy) setOverrideCand(null); }}
          footer={[
            <button key="c" class="btn btn--outlined" type="button" disabled={busy} onClick={() => setOverrideCand(null)}>{t('hero_cancel')}</button>,
            <button key="o" class="btn" type="button" disabled={busy} data-testid="hero-img-override-confirm"
              onClick={() => {
                const c = overrideCand;
                after(() => pinImageReference(bookId, heroId, lookId, c.candidate_id ?? '', true));
                setOverrideCand(null);
              }}>
              {t('hero_ref_override')}
            </button>,
          ]}>
          <p class="modal__notice">{t('hero_err_image_override_confirm')}</p>
        </Modal>
      )}
    </div>
  );
}
