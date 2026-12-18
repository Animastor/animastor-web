// «Картинки этой книги» in the layer settings (IMAGE_REFERENCES.md §2.3): the choice is
// saved only after the dialog told how many ready images go out of date. Nothing is generated.
import type { JSX } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { t, tf } from '../../app/i18n';
import type { StrKey } from '../../app/i18n';
import { Modal } from '../../lib/ui';
import type { ImagesAffected } from '../heroes/heroModel';
import { imageProfileAffected, imageProfileErrorText, saveImageProfile } from './imageProfileApi';
import type { ImageProfile } from './imageProfileApi';

const PROFILES: [ImageProfile['image_profile'], StrKey][] = [['passport', 'image_profile_passport'], ['reference', 'image_profile_reference']];
const MODES: [ImageProfile['image_reference_mode'], StrKey][] = [['quality', 'image_mode_quality'], ['draft', 'image_mode_draft']];

function Choice<V extends string>({ label, value, options, disabled, onPick }: {
  label: string; value: V; options: [V, StrKey][]; disabled: boolean; onPick: (v: V) => void;
}): JSX.Element {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([v, key]) => (
        <button key={v} type="button" data-value={v} aria-pressed={value === v} disabled={disabled}
          class={'seg__btn' + (value === v ? ' seg__btn--active' : '')} onClick={() => { if (v !== value) onPick(v); }}>{t(key)}</button>
      ))}
    </div>
  );
}

export function ImageProfileCard({ bookId, profile, onSaved, onOpenGenerator }: {
  bookId: string;
  profile: ImageProfile;
  onSaved: (p: ImageProfile) => void;
  onOpenGenerator: () => void;
}): JSX.Element {
  const [ask, setAsk] = useState<ImageProfile | null>(null);
  const [affected, setAffected] = useState<ImagesAffected | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Images out of date after the last save; null — nothing was saved here. */
  const [saved, setSaved] = useState<number | null>(null);
  // The count of a choice that was cancelled or replaced is ignored.
  const request = useRef(0);

  const pick = (next: ImageProfile): void => {
    const n = ++request.current;
    setAsk(next); setAffected(null); setError(null); setSaved(null);
    imageProfileAffected(bookId, next)
      .then((a) => { if (n === request.current) setAffected(a); })
      .catch((e) => { if (n === request.current) setError(imageProfileErrorText(e)); });
  };
  const close = (): void => { if (!saving) { request.current += 1; setAsk(null); } };
  const apply = async (): Promise<void> => {
    if (!ask || !affected || saving) return;
    const n = request.current;
    setSaving(true); setError(null);
    try {
      await saveImageProfile(bookId, ask);
      if (n !== request.current) return;
      setSaved(affected.frames);
      setAsk(null);
      onSaved(ask);
    } catch (e) {
      if (n === request.current) setError(imageProfileErrorText(e));
    } finally {
      setSaving(false);
    }
  };

  const reference = profile.image_profile === 'reference';
  return (
    <div class="card" data-testid="image-profile">
      <h3 class="card__title">{t('image_profile_title')}</h3>
      <div class="card__row">
        <Choice label={t('image_profile_title')} value={profile.image_profile} options={PROFILES} disabled={saving}
          onPick={(v) => pick({ ...profile, image_profile: v })} />
      </div>
      <p class="card__hint">{t(reference ? 'image_profile_reference_hint' : 'image_profile_passport_hint')}</p>
      {reference && (
        <>
          <p class="card__label">{t('image_mode_label')}</p>
          <div class="card__row">
            <Choice label={t('image_mode_label')} value={profile.image_reference_mode} options={MODES} disabled={saving}
              onPick={(v) => pick({ ...profile, image_reference_mode: v })} />
          </div>
          <p class="card__hint">{t('image_mode_hint')}</p>
        </>
      )}
      {saved !== null && (
        <div role="status" data-testid="image-profile-saved">
          <p class="card__hint">{saved > 0 ? tf('image_profile_saved_stale', saved) : t('image_profile_saved')}</p>
          {saved > 0 && <button class="btn btn--outlined" type="button" onClick={onOpenGenerator}>{t('image_profile_open_generator')}</button>}
        </div>
      )}

      {ask && (
        <Modal title={t('image_profile_confirm_title')} onClose={close}
          footer={[
            <button key="c" class="btn btn--outlined" type="button" disabled={saving} onClick={close}>{t('hero_cancel')}</button>,
            <button key="a" class="btn" type="button" disabled={saving || !affected} data-testid="image-profile-apply" onClick={() => void apply()}>{t('image_profile_apply')}</button>,
          ]}>
          <p class="modal__notice">
            <strong>{t(ask.image_profile === 'reference' ? 'image_profile_reference' : 'image_profile_passport')}</strong>
            {ask.image_profile === 'reference' && ` · ${t(ask.image_reference_mode === 'draft' ? 'image_mode_draft' : 'image_mode_quality')}`}
          </p>
          {!affected && !error ? <p class="modal__notice">{t('image_profile_counting')}</p> : <span />}
          {affected ? (
            <p class="modal__notice" data-testid="image-profile-affected">
              {affected.frames > 0 ? tf('image_profile_will_stale', affected.frames) : t('image_profile_none_stale')}
              {(affected.video_scenes ?? 0) > 0 && <><br />{tf('image_profile_will_stale_video', affected.video_scenes ?? 0)}</>}
              <br />{t('image_profile_no_start')}
            </p>
          ) : <span />}
          {error ? <p class="modal__notice hero-sheet__error" role="alert">{error}</p> : <span />}
        </Modal>
      )}
    </div>
  );
}
