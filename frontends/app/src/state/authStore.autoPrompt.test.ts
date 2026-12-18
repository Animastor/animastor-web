// «Отмена» = «не сейчас» (AUTH_IMPLEMENTATION.md §4; Android AuthStoreAutoPromptTest, 0.8.12).
import { describe, it, expect, beforeEach } from 'vitest';
import { authMe, loginPrompt, claimLoginPrompt, requestLogin, dismissedWithoutLogin, noteUserAction, autoPromptSuppressed } from './authStore';
import { notePollFailure, pollsNeedLogin, resumePolls, isLoginRequiredError, waitForPollResume } from './pollLoginPause';
import { ApiError } from '../api/client';

const anonymous = () => { authMe.value = { authenticated: false, user: null, workspace: null }; };

describe('authStore: «не сейчас»', () => {
  beforeEach(() => {
    anonymous();
    noteUserAction();
    while (claimLoginPrompt()) { /* drain */ }
  });

  it('closing the form without signing in silences automatic prompts', () => {
    requestLogin();
    expect(claimLoginPrompt()).toBe(true);
    dismissedWithoutLogin();
    expect(autoPromptSuppressed()).toBe(true);
    const before = loginPrompt.value;
    for (let i = 0; i < 20; i++) requestLogin(); // a burst of 401
    expect(loginPrompt.value).toBe(before);
    expect(claimLoginPrompt()).toBe(false);
  });

  it('an explicit action ends it: the next 401 prompts once', () => {
    dismissedWithoutLogin();
    noteUserAction(); // generation / import / export / account button / mode change
    expect(autoPromptSuppressed()).toBe(false);
    const before = loginPrompt.value;
    requestLogin();
    expect(loginPrompt.value).toBe(before + 1);
    expect(claimLoginPrompt()).toBe(true);
  });

  it('closing after a successful sign-in is not «не сейчас»', () => {
    authMe.value = { authenticated: true, user: { id: 'u1', username: 'u1' }, workspace: null };
    dismissedWithoutLogin();
    expect(autoPromptSuppressed()).toBe(false);
    anonymous();
  });
});

describe('pollLoginPause', () => {
  beforeEach(() => { anonymous(); resumePolls(); });

  it('only a 401 pauses the polls', () => {
    expect(notePollFailure(new Error('timeout'))).toBe(false);
    expect(notePollFailure(new ApiError('x', 500))).toBe(false);
    expect(notePollFailure(new ApiError('x', 404))).toBe(false);
    expect(pollsNeedLogin.value).toBe(false);
    expect(isLoginRequiredError(new ApiError('Sign in required', 401, 'login_required'))).toBe(true);
    expect(notePollFailure(new ApiError('Sign in required', 401, 'login_required'))).toBe(true);
    expect(pollsNeedLogin.value).toBe(true);
  });

  it('another user resumes the paused polls', async () => {
    notePollFailure(new ApiError('Sign in required', 401));
    const resumed = waitForPollResume();
    authMe.value = { authenticated: true, user: { id: 'u2', username: 'u2' }, workspace: null };
    await resumed;
    expect(pollsNeedLogin.value).toBe(false);
    anonymous();
  });

  it('waiting ends on abort (the page closes)', async () => {
    notePollFailure(new ApiError('Sign in required', 401));
    const ac = new AbortController();
    const w = waitForPollResume(ac.signal);
    ac.abort();
    await w;
    expect(pollsNeedLogin.value).toBe(true);
  });
});
