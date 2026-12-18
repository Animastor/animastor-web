// The Generator's own polls against a server that answers 401 (Android
// PollLoginPause, 0.8.12): a 401 is not a network error, so the loop does not
// re-ask every 1.5 s — it pauses until the user changes (authStore) and the
// screen says «sign in» where the summary would be (gen_login_required).
import { signal } from '@preact/signals';

export const pollsNeedLogin = signal(false);

/** Pure: is this failure a 401 (ApiError.status)? */
export function isLoginRequiredError(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { status?: unknown }).status === 401;
}

/** Records a failed poll; true when it was a 401 and the polls are now paused. */
export function notePollFailure(e: unknown): boolean {
  if (!isLoginRequiredError(e)) return false;
  pollsNeedLogin.value = true;
  return true;
}

export function resumePolls(): void {
  pollsNeedLogin.value = false;
}

/** Resolves when the polls may run again (or [abort] fires). No timer, no request. */
export function waitForPollResume(abort?: AbortSignal): Promise<void> {
  if (!pollsNeedLogin.value || abort?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let unsubscribe: () => void = () => {};
    const done = () => { unsubscribe(); abort?.removeEventListener('abort', done); resolve(); };
    unsubscribe = pollsNeedLogin.subscribe((v) => { if (!v) queueMicrotask(done); });
    abort?.addEventListener('abort', done);
  });
}
