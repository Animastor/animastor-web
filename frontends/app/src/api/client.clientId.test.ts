// X-Client-Id (EDITOR_ENTITY_CRUD.md «События книги»): every write names this
// tab; reads do not. A background request never opens the sign-in window.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CLIENT_ID, deleteJson, deleteJsonBody, getJson, patchJson, postChatStream, postForm, postJson, postMultipart, postRaw, putJson, setLoginRequiredHandler, sse,
} from './client';

const sent: Array<Record<string, string>> = [];
let status = 200;
beforeEach(() => {
  sent.length = 0; status = 200;
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(init.headers as Record<string, string>);
    return new Response('{}', { status });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); setLoginRequiredHandler(null); });

it('the id has the form the server accepts', () => { expect(CLIENT_ID).toMatch(/^[A-Za-z0-9_-]{8,64}$/); });

it('every kind of write carries it', async () => {
  const blob = new Blob(['x']);
  await postJson('/a'); await putJson('/a', {}); await patchJson('/a', {}); await deleteJson('/a'); await deleteJsonBody('/a', {});
  await postRaw('/a', blob, 'audio/wav'); await postMultipart('/a', blob); await postForm('/a', new FormData());
  await postChatStream('/ai/chat/stream', {}, { onDelta: () => {}, onDone: () => {}, onError: () => {} });
  expect(sent.map((h) => h['X-Client-Id'])).toEqual(Array(9).fill(CLIENT_ID));
});

it('a read does not', async () => {
  await getJson('/a');
  expect(sent[0]).not.toHaveProperty('X-Client-Id');
});

it('401 of a quiet request: no sign-in window', async () => {
  status = 401;
  const login = vi.fn();
  setLoginRequiredHandler(login);
  await getJson('/book/b1/version', { quiet: true }).catch(() => {});
  await sse('/book/b1/events', undefined, true).next().catch(() => {});
  expect(login).not.toHaveBeenCalled();
  await getJson('/book/b1').catch(() => {});
  expect(login).toHaveBeenCalledTimes(1);
});
