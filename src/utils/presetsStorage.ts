import {
  DEFAULT_ELEVENLABS_PRESETS,
  DEFAULT_PROMPT_CONFIGURATOR_STATE,
} from '../data/catalog.ts';
import type {
  ElevenLabsModelId,
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  PromptConfiguratorState,
} from '../types/voice.ts';

export const ELEVENLABS_PRESETS_KEY = 'vozsur-elevenlabs-presets';
export const ELEVENLABS_ACTIVE_SLOT_KEY = 'vozsur-elevenlabs-active-slot';
export const PROMPT_CONFIGURATOR_KEY = 'vozsur-prompt-configurator';

const ALLOWED_MODELS: ReadonlySet<string> = new Set([
  'eleven_multilingual_v2',
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
  'eleven_v4',
]);

function normalizeModelId(value: unknown, fallback: ElevenLabsModelId): ElevenLabsModelId {
  return typeof value === 'string' && ALLOWED_MODELS.has(value)
    ? (value as ElevenLabsModelId)
    : fallback;
}

const LEGACY_PLACEHOLDER_IDS: ReadonlySet<string> = new Set([
  'EXAVITQu4vr4xnSDxMaL',
  '21m00Tcm4TlvDq8ikWAM',
  'XB0fDUnXU5powFXDhCwa',
]);

export function loadElevenLabsPresets(
  storage?: Pick<Storage, 'getItem'> | null
): ElevenLabsVoicePreset[] {
  const defaults = DEFAULT_ELEVENLABS_PRESETS.map((p) => ({ ...p }));
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(ELEVENLABS_PRESETS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaults;

    return defaults.map((def) => {
      const match = parsed.find(
        (item): item is Partial<ElevenLabsVoicePreset> =>
          typeof item === 'object' && item !== null && (item as { slot?: unknown }).slot === def.slot
      );
      if (!match) return def;

      const storedId = typeof match.voiceId === 'string' ? match.voiceId.trim().slice(0, 64) : '';
      const isUntouchedLegacySeed =
        LEGACY_PLACEHOLDER_IDS.has(storedId) && match.updatedAt === '2026-11-25T00:00:00.000Z';
      if (isUntouchedLegacySeed) {
        return def;
      }

      return {
        slot: def.slot,
        label: typeof match.label === 'string' && match.label.trim() ? match.label.trim().slice(0, 60) : def.label,
        voiceId: storedId || def.voiceId,
        modelId: normalizeModelId(match.modelId, def.modelId),
        notes: typeof match.notes === 'string' ? match.notes.slice(0, 200) : def.notes,
        updatedAt: typeof match.updatedAt === 'string' ? match.updatedAt : def.updatedAt,
      };
    });
  } catch {
    return defaults;
  }
}

export function saveElevenLabsPresets(
  presets: ElevenLabsVoicePreset[],
  storage?: Pick<Storage, 'setItem'> | null
): ElevenLabsVoicePreset[] {
  const normalized = DEFAULT_ELEVENLABS_PRESETS.map((def) => {
    const found = presets.find((p) => p.slot === def.slot);
    if (!found) return { ...def };
    return {
      slot: def.slot,
      label: found.label.trim().slice(0, 60) || def.label,
      voiceId: found.voiceId.trim().slice(0, 64),
      modelId: normalizeModelId(found.modelId, def.modelId),
      notes: (found.notes ?? '').slice(0, 200),
      updatedAt: found.updatedAt || new Date().toISOString(),
    };
  });

  if (storage) {
    try {
      storage.setItem(ELEVENLABS_PRESETS_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function loadActiveElevenLabsSlot(
  storage?: Pick<Storage, 'getItem'> | null
): ElevenLabsPresetSlot {
  if (!storage) return 1;
  try {
    const raw = storage.getItem(ELEVENLABS_ACTIVE_SLOT_KEY);
    if (raw === '2') return 2;
    if (raw === '3') return 3;
    if (raw === '4') return 4;
    if (raw === '5') return 5;
    if (raw === '6') return 6;
    return 1;
  } catch {
    return 1;
  }
}

export function saveActiveElevenLabsSlot(
  slot: ElevenLabsPresetSlot,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return;
  try {
    storage.setItem(ELEVENLABS_ACTIVE_SLOT_KEY, String(slot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPromptConfiguratorState(
  storage?: Pick<Storage, 'getItem'> | null
): PromptConfiguratorState {
  const def = { ...DEFAULT_PROMPT_CONFIGURATOR_STATE, speechRules: [...DEFAULT_PROMPT_CONFIGURATOR_STATE.speechRules] };
  if (!storage) return def;

  try {
    const raw = storage.getItem(PROMPT_CONFIGURATOR_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<PromptConfiguratorState>;
    return {
      needPreset: typeof parsed.needPreset === 'string' && parsed.needPreset ? parsed.needPreset : def.needPreset,
      goal: typeof parsed.goal === 'string' ? parsed.goal.slice(0, 500) : def.goal,
      audienceProfile:
        typeof parsed.audienceProfile === 'string'
          ? parsed.audienceProfile.slice(0, 250)
          : def.audienceProfile,
      speechRules: Array.isArray(parsed.speechRules)
        ? parsed.speechRules.filter((r): r is string => typeof r === 'string')
        : def.speechRules,
      extraNotes: typeof parsed.extraNotes === 'string' ? parsed.extraNotes.slice(0, 400) : def.extraNotes,
      customPrompt: typeof parsed.customPrompt === 'string' ? parsed.customPrompt.slice(0, 1200) : def.customPrompt,
    };
  } catch {
    return def;
  }
}

export function savePromptConfiguratorState(
  state: PromptConfiguratorState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return;
  try {
    storage.setItem(PROMPT_CONFIGURATOR_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
