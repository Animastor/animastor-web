// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFakeHistory } from './fakeHistory';

const tick = () => new Promise((r) => setTimeout(r, 5));
const load = async () => { vi.resetModules(); return import('./historyLayers'); };
afterEach(() => { vi.unstubAllGlobals(); });

describe('historyLayers', () => {
  it('a reload opens the page without the layer and steps down to its own entry', async () => {
    const hist = installFakeHistory();
    const before = await load();
    before.pushLayer('list'); before.pushLayer('card');
    expect([hist.index, before.historyLayer.value]).toEqual([3, { view: 'card', depth: 2 }]);
    const after = await load();
    await tick();
    expect([hist.index, after.historyLayer.value]).toEqual([1, null]);
    // «Вперёд» onto an entry of the former load: the page, its state is dropped
    history.go(1); await tick();
    expect([after.historyLayer.value, hist.entries[2].state]).toEqual([null, null]);
  });

  it('leaveLayers goes on at once without a layer, after the step with one', async () => {
    installFakeHistory();
    const m = await load();
    const then = vi.fn();
    m.leaveLayers(then);
    expect(then).toHaveBeenCalledTimes(1);
    m.pushLayer('a'); m.pushLayer('b');
    m.leaveLayers(then);
    expect(then).toHaveBeenCalledTimes(1);
    await tick();
    expect([then.mock.calls.length, m.historyLayer.value]).toEqual([2, null]);
  });

  it('what is asked during a step waits for it', async () => {
    const hist = installFakeHistory();
    const m = await load();
    m.pushLayer('a');
    m.popLayer();
    m.pushLayer('b');
    await tick();
    expect([m.historyLayer.value, hist.entries.length]).toEqual([{ view: 'b', depth: 1 }, 3]);
  });
});
