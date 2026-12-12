import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadActiveElevenLabsSlot,
  loadElevenLabsPresets,
  loadPromptConfiguratorState,
  saveActiveElevenLabsSlot,
  saveElevenLabsPresets,
  savePromptConfiguratorState,
} from './presetsStorage.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('ElevenLabs 6 presets persist across saves and always return 6 slots including Cami and Carol', () => {
  const storage = createMemoryStorage();
  const initial = loadElevenLabsPresets(storage);
  assert.equal(initial.length, 6);
  assert.deepEqual(
    initial.map((p) => p.slot),
    [1, 2, 3, 4, 5, 6]
  );
  assert.deepEqual(
    initial.map((p) => p.voiceId),
    [
      '9oPKasc15pfAbMr7N6Gs',
      'mPteaOsPT4FrQ0lJIVEm',
      '6IZ0Ae2RE8wd443OMsV2',
      '4wDRKlxcHNOFO5kBvE81',
      'IJwM6jaXXaJ834MtUle6',
      'GKTNWksJIXAi8F1P2Wfo',
    ]
  );
  assert.equal(initial[5].modelId, 'eleven_v4');

  const updated = initial.map((p) =>
    p.slot === 2
      ? {
          ...p,
          label: 'Preset 2 · Misiones QA',
          voiceId: 'customVoiceId12345',
          modelId: 'eleven_flash_v2_5' as const,
          updatedAt: '2026-11-26T01:00:00.000Z',
        }
      : p
  );
  saveElevenLabsPresets(updated, storage);

  const reloaded = loadElevenLabsPresets(storage);
  assert.equal(reloaded.length, 6);
  assert.equal(reloaded[1].label, 'Preset 2 · Misiones QA');
  assert.equal(reloaded[1].voiceId, 'customVoiceId12345');
  assert.equal(reloaded[1].modelId, 'eleven_flash_v2_5');
  assert.equal(reloaded[3].voiceId, '4wDRKlxcHNOFO5kBvE81');
  assert.equal(reloaded[4].voiceId, 'IJwM6jaXXaJ834MtUle6');
  assert.equal(reloaded[5].voiceId, 'GKTNWksJIXAi8F1P2Wfo');
  assert.equal(reloaded[5].modelId, 'eleven_v4');
});

test('Untouched legacy placeholder defaults migrate to Valeria, Barbie, and Navy', () => {
  const storage = createMemoryStorage();
  storage.setItem(
    'vozsur-elevenlabs-presets',
    JSON.stringify([
      {
        slot: 1,
        label: 'Preset 1 · Atención Empática',
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        modelId: 'eleven_multilingual_v2',
        notes: 'Old',
        updatedAt: '2026-11-25T00:00:00.000Z',
      },
      {
        slot: 2,
        label: 'Custom Slot 2',
        voiceId: 'userCustomVoice1234',
        modelId: 'eleven_flash_v2_5',
        notes: 'Keep me',
        updatedAt: '2026-11-25T12:00:00.000Z',
      },
    ])
  );
  const migrated = loadElevenLabsPresets(storage);
  assert.equal(migrated[0].voiceId, '9oPKasc15pfAbMr7N6Gs');
  assert.equal(migrated[0].label, 'Valeria · ElevenLabs');
  assert.equal(migrated[1].voiceId, 'userCustomVoice1234');
  assert.equal(migrated[2].voiceId, '6IZ0Ae2RE8wd443OMsV2');
  assert.equal(migrated[4].voiceId, 'IJwM6jaXXaJ834MtUle6');
});

test('Active ElevenLabs preset slot persists properly', () => {
  const storage = createMemoryStorage();
  assert.equal(loadActiveElevenLabsSlot(storage), 1);
  saveActiveElevenLabsSlot(4, storage);
  assert.equal(loadActiveElevenLabsSlot(storage), 4);
  saveActiveElevenLabsSlot(6, storage);
  assert.equal(loadActiveElevenLabsSlot(storage), 6);
});

test('PromptConfiguratorState persists goal, rules, and customPrompt', () => {
  const storage = createMemoryStorage();
  const state = loadPromptConfiguratorState(storage);
  assert.equal(state.needPreset, 'reclamo_facturacion');

  savePromptConfiguratorState(
    {
      ...state,
      needPreset: 'cobranza_preventiva',
      goal: 'Acordar pago en 2 cuotas',
      customPrompt: 'Tono firme y respetuoso.',
    },
    storage
  );

  const reloaded = loadPromptConfiguratorState(storage);
  assert.equal(reloaded.needPreset, 'cobranza_preventiva');
  assert.equal(reloaded.goal, 'Acordar pago en 2 cuotas');
  assert.equal(reloaded.customPrompt, 'Tono firme y respetuoso.');
});
