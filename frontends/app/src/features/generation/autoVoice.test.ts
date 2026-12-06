// AUTO_VOICE_REFERENCE.md (2026-12-06): the panel lines of an audio command that prepares voices.
import { describe, expect, it } from 'vitest';
import { voicesPreparingNames, voiceSkippedCount } from './generateApi';
import type { GenCommand } from './generateApi';
import { autoVoiceMark } from '../heroes/heroModel';

const cmd = (extra: Partial<GenCommand>): GenCommand => ({
  command_id: 'c1', kind: 'generate', status: 'active', mode: 'missing', scope: { level: 'book' }, layers: ['audio'],
  totals: {} as GenCommand['totals'], by_layer: {}, scenes: [], ...extra,
});

describe('voices preparing', () => {
  it('names the narrator by label, heroes by name', () => {
    const c = cmd({ voices_preparing: [{ hero_id: 'narrator', name: null, status: 'running' }, { hero_id: 'ivan', name: 'Иван', status: 'queued' }] });
    expect(voicesPreparingNames(c, 'диктор')).toBe('диктор, Иван');
  });
  it('a hero without a name → its id; none → null', () => {
    expect(voicesPreparingNames(cmd({ voices_preparing: [{ hero_id: 'ivan', name: null, status: 'queued' }] }), 'диктор')).toBe('ivan');
    expect(voicesPreparingNames(cmd({}), 'диктор')).toBeNull();
    expect(voicesPreparingNames(null, 'диктор')).toBeNull();
  });
  it('counts scenes skipped for a voice (unique across both reasons)', () => {
    const c = cmd({ skipped: { skipped_voice_auto_failed: ['s1', 's2'], skipped_voice_reference_broken: ['s2', 's3'], skipped_needs_audio: ['s9'] } });
    expect(voiceSkippedCount(c)).toBe(3);
    expect(voiceSkippedCount(cmd({}))).toBe(0);
  });
});

describe('grid mark of an automatic voice (В10)', () => {
  it('auto / review / none', () => {
    const ref = { file: 'voices/ivan/auto-1-1.wav', sha256: 'a'.repeat(64), locked: true };
    expect(autoVoiceMark({ reference: { ...ref, origin: 'auto', verdict: 'approved' } })).toBe('auto');
    expect(autoVoiceMark({ reference: { ...ref, origin: 'auto', verdict: 'review' } })).toBe('review');
    expect(autoVoiceMark({ reference: ref })).toBeNull();
    expect(autoVoiceMark(null)).toBeNull();
  });
});
