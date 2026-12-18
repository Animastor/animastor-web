// Sign-in required (backend input-guard contract, 2026-11-13): a 401 from the
// API turns into ONE login prompt instead of a bare error; /auth/* is exempt.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isLoginRequired, isBackgroundRequest, setLoginRequiredHandler, getJson, getBlob, postJson, putJson, postMultipart, sse, ApiError } from './client';
import { loginPrompt, claimLoginPrompt, requestLogin, authMe } from '../state/authStore';

const unauthorized = () => new Response(JSON.stringify({ error: 'Sign in required', code: 'login_required' }),
  { status: 401, headers: { 'Content-Type': 'application/json' } });

describe('isLoginRequired', () => {
  it('401 outside /auth/* only', () => {
    expect(isLoginRequired('/book/import', 401)).toBe(true);
    expect(isLoginRequired('/book/b1/download', 401)).toBe(true);
    expect(isLoginRequired('/auth/login', 401)).toBe(false);
    expect(isLoginRequired('/book/import', 403)).toBe(false);
    expect(isLoginRequired('/book/import', 400)).toBe(false);
  });
});

// AUTH_IMPLEMENTATION.md §4 «Приглашение ко входу»; the same cases as Android LoginRequiredInterceptorTest (0.8.12).
describe('background GETs never prompt', () => {
  const polls = [
    '/book/b1/generate/progress',
    '/book/b1/generate/stream',
    '/book/b1/progress-stream',
    '/book/b1/agent-status',
    '/book/b1/status',
    '/book/b1/assets-state',
    '/book/b1/assets-state?scope=scene&chapter_id=c1', // query ignored
    '/book/b1/layer-config',
    '/book//generate/progress', // no book open
    '/book/b1/events',
    '/book/b1/version',
    '/book/b1/image-states',
  ];
  it.each(polls)('GET %s is background', (p) => {
    expect(isBackgroundRequest('GET', p)).toBe(true);
    expect(isLoginRequired(p, 401, 'GET')).toBe(false);
    expect(isLoginRequired(p, 401)).toBe(false); // method defaults to GET
  });

  it('writes to the same paths and user-asked reads still prompt', () => {
    expect(isLoginRequired('/book/b1/generate', 401, 'POST')).toBe(true);
    expect(isLoginRequired('/book/b1/generate/stop', 401, 'POST')).toBe(true);
    expect(isLoginRequired('/book/b1/layer-config', 401, 'PUT')).toBe(true);
    expect(isLoginRequired('/book/b1/status', 401, 'POST')).toBe(true);
    expect(isLoginRequired('/book/b1/bootstrap', 401, 'POST')).toBe(true);
    expect(isLoginRequired('/book/b1', 401, 'GET')).toBe(true);
    expect(isLoginRequired('/book/b1/download', 401, 'GET')).toBe(true);
    expect(isLoginRequired('/workers', 401, 'GET')).toBe(true); // «Мои воркеры», opened by the user
    expect(isLoginRequired('/book/b1/statuses', 401, 'GET')).toBe(true); // not a poll path
  });

  it('the client passes the method: poll GET and SSE are quiet, POST/PUT prompt', async () => {
    const hook = vi.fn();
    setLoginRequiredHandler(hook);
    vi.stubGlobal('fetch', vi.fn(async () => unauthorized()));
    await getJson('/book/b1/generate/progress').catch(() => {});
    await getJson('/book/b1/agent-status').catch(() => {});
    await getJson('/book/b1/layer-config').catch(() => {});
    const stream = sse('/book/b1/generate/stream');
    await stream.next().catch(() => {});
    expect(hook).not.toHaveBeenCalled();
    await postJson('/book/b1/generate', {}).catch(() => {});
    await putJson('/book/b1/layer-config', {}).catch(() => {});
    expect(hook).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
    setLoginRequiredHandler(() => requestLogin());
  });
});

describe('client → login-required hook', () => {
  afterEach(() => { vi.unstubAllGlobals(); setLoginRequiredHandler(() => requestLogin()); });

  it('import (multipart), JSON and blob 401 call the hook; code is kept', async () => {
    const hook = vi.fn();
    setLoginRequiredHandler(hook);
    vi.stubGlobal('fetch', vi.fn(async () => unauthorized()));
    const err = (await postMultipart('/book/import', new Blob(['x'])).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.code).toBe('login_required');
    await getJson('/book/b1').catch(() => {});
    await getBlob('/book/b1/download').catch(() => {});
    expect(hook).toHaveBeenCalledTimes(3);
  });

  it('/auth/* 401 (wrong password) does not prompt', async () => {
    const hook = vi.fn();
    setLoginRequiredHandler(hook);
    vi.stubGlobal('fetch', vi.fn(async () => unauthorized()));
    await getJson('/auth/me').catch(() => {});
    expect(hook).not.toHaveBeenCalled();
  });
});

describe('authStore login prompt', () => {
  it('one claim per prompt; no prompt for a signed-in user', () => {
    authMe.value = { authenticated: false, user: null, workspace: null };
    const before = loginPrompt.value;
    requestLogin();
    expect(loginPrompt.value).toBe(before + 1);
    expect(claimLoginPrompt()).toBe(true);
    expect(claimLoginPrompt()).toBe(false); // a second mounted menu does not open another dialog
    authMe.value = { authenticated: true, user: { id: 'u', username: 'u' }, workspace: null };
    requestLogin();
    expect(loginPrompt.value).toBe(before + 1);
    authMe.value = { authenticated: false, user: null, workspace: null };
  });
});
