import {
  CHATTERBOX_CONTEXT_SCENARIOS,
  CHATTERBOX_EMOTIONS,
  CHATTERBOX_MOODS,
  CHATTERBOX_PERSONALITY_ARCHETYPES,
  DEFAULT_ELEVENLABS_PRESETS,
  PROMPT_SPEECH_RULES,
  VOICE_INTENTIONS,
} from '../data/catalog.ts';
import type {
  AcousticEnv,
  ArgentineRegion,
  CallCenterDepartment,
  ChatterboxEmotionId,
  ChatterboxLanguage,
  ChatterboxMoodId,
  ChatterboxSettings,
  ContextScenarioId,
  DialogueLine,
  ElevenLabsModelId,
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeminiVoiceName,
  PacePreset,
  PersonalityArchetypeId,
  ProsodyOverrides,
  TtsEngine,
  VoiceIntentionId,
  VoiceIntentionOption,
  VoiceProfile,
  WarmthPreset,
} from '../types/voice.ts';

const ALLOWED_GEMINI_VOICES: ReadonlySet<string> = new Set([
  'Kore',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
]);

const PACE_MAP: Record<PacePreset, string> = {
  pausado: 'calm, measured speaking pace with clear pauses between clauses',
  natural: 'natural conversational Argentine rhythm, smooth and unhurried',
  agil: 'energetic, crisp, and agile call-center pacing without rushing words',
};

const WARMTH_MAP: Record<WarmthPreset, string> = {
  formal: 'composed, respectful, institutional courtesy',
  equilibrada: 'balanced empathetic professionalism, attentive and reassuring',
  calida: 'warm, smiling, approachable Rioplatense friendliness',
};

const ENV_MAP: Record<AcousticEnv, string> = {
  estudio: 'clean close-mic studio headset clarity, zero room echo',
  telefonia_sip: 'clean call-center headset microphone tone optimized for VoIP telephony',
  oficina: 'soft natural acoustic presence like a quiet customer care booth',
};

const REGION_DIRECTIVE: Record<ArgentineRegion, string> = {
  'Buenos Aires (Rioplatense)':
    'Authentic female Argentine Rioplatense Spanish (Buenos Aires porteño accent, natural sheísmo/zheísmo on ll/y, warm voseo intonation)',
  Córdoba:
    'Authentic female Argentine Cordobés Spanish accent with characteristic melodic tonada and natural voseo',
  Rosario:
    'Authentic female Argentine Litoral/Rosarino Spanish accent, soft Rioplatense cadence and natural voseo',
  Mendoza:
    'Authentic female Argentine Cuyano (Mendoza) Spanish accent, clear articulation and gentle cadence',
  'Posadas (Misiones)':
    'Authentic female Argentine Misionero (Posadas, Misiones NEA) Spanish accent, soft melodic Litoral cadence with warm open vowels, gentle s-aspiration balance, natural voseo, and unhurried friendly inflection',
};

export function isValidGeminiVoice(value: string): value is GeminiVoiceName {
  return ALLOWED_GEMINI_VOICES.has(value);
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getIntentionById(id?: VoiceIntentionId): VoiceIntentionOption {
  return VOICE_INTENTIONS.find((item) => item.id === id) ?? VOICE_INTENTIONS[0];
}

export function buildStyleDirective(
  voice: Pick<VoiceProfile, 'stylePrompt' | 'region' | 'department'>,
  overrides: ProsodyOverrides
): string {
  const regionNote = REGION_DIRECTIVE[voice.region] ?? REGION_DIRECTIVE['Buenos Aires (Rioplatense)'];
  const intention = overrides.intentionId ? getIntentionById(overrides.intentionId) : null;
  const parts = [
    regionNote,
    `Role: ${voice.department} specialist`,
    voice.stylePrompt.trim(),
    intention ? intention.promptFragment : '',
    PACE_MAP[overrides.pace],
    WARMTH_MAP[overrides.warmth],
    ENV_MAP[overrides.environment],
  ];

  if (overrides.configuredPrompt && overrides.configuredPrompt.trim().length > 0) {
    parts.push(overrides.configuredPrompt.trim());
  }

  if (overrides.customDirection && overrides.customDirection.trim().length > 0) {
    parts.push(overrides.customDirection.trim());
  }

  return (
    parts
      .map((p) => p.trim().replace(/\.+$/, ''))
      .filter(Boolean)
      .join('. ') + '.'
  );
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateSingleTtsInput(text: string, voiceId: string): ValidationResult {
  const trimmed = text.trim();
  if (!voiceId.trim()) {
    return { valid: false, error: 'Seleccioná una voz de agente antes de generar el audio.' };
  }
  if (!trimmed) {
    return { valid: false, error: 'Escribí un guion o texto para convertir a voz.' };
  }
  if (trimmed.length > 4000) {
    return {
      valid: false,
      error: 'El guion supera el límite de 4.000 caracteres por clip.',
    };
  }
  return { valid: true };
}

export function validateDialogueInput(lines: DialogueLine[], voiceId: string): ValidationResult {
  if (!voiceId.trim()) {
    return { valid: false, error: 'Seleccioná una voz argentina para el agente.' };
  }
  const activeLines = lines.filter((l) => l.text.trim().length > 0);
  if (activeLines.length < 2) {
    return {
      valid: false,
      error: 'Agregá al menos dos intervenciones con texto para simular la llamada.',
    };
  }
  const hasAgent = activeLines.some((l) => l.speaker === 'Agente');
  const hasClient = activeLines.some((l) => l.speaker === 'Cliente');
  if (!hasAgent || !hasClient) {
    return {
      valid: false,
      error: 'La simulación dual requiere al menos una línea de Agente y una de Cliente.',
    };
  }
  const totalLen = activeLines.reduce((sum, l) => sum + l.text.trim().length, 0);
  if (totalLen > 5000) {
    return {
      valid: false,
      error: 'El diálogo completo supera los 5.000 caracteres permitidos.',
    };
  }
  return { valid: true };
}

export function validateCloneProfileInput(input: {
  name: string;
  department: CallCenterDepartment | string;
  styleDescription: string;
  hasAudioSample: boolean;
}): ValidationResult {
  if (!input.name.trim() || input.name.trim().length < 2) {
    return {
      valid: false,
      error: 'Ingresá un nombre identificatorio de al menos 2 caracteres para la voz clonada.',
    };
  }
  if (!input.department.trim()) {
    return { valid: false, error: 'Seleccioná el área de call center.' };
  }
  if (!input.hasAudioSample && input.styleDescription.trim().length < 10) {
    return {
      valid: false,
      error:
        'Subí o grabá una muestra de audio, o describí el timbre y estilo de la voz (mínimo 10 caracteres).',
    };
  }
  return { valid: true };
}

export const WAV_MIME_TYPES: ReadonlySet<string> = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
]);

export function isWavAudioFile(filename?: string, mimeType?: string): boolean {
  const cleanName = (filename ?? '').trim();
  const baseMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();

  const hasWavExt = cleanName.length > 0 && /\.wav$/i.test(cleanName);
  const hasOtherExt = cleanName.length > 0 && !hasWavExt;
  if (hasOtherExt) {
    return false;
  }

  if (baseMime) {
    if (WAV_MIME_TYPES.has(baseMime)) {
      return true;
    }
    if (baseMime === 'application/octet-stream' && hasWavExt) {
      return true;
    }
    return false;
  }

  return hasWavExt;
}

export function deriveProfileNameFromWavFilename(filename: string): string {
  const leaf = filename.split(/[/\\]/).pop() ?? filename;
  const withoutExt = leaf.replace(/\.wav$/i, '');
  const words = withoutExt
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return 'Perfil Audio (WAV)';
  }

  const titled = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 52)
    .trim();

  if (titled.length < 2) {
    return 'Perfil Audio (WAV)';
  }

  return /\bwav\b/i.test(titled) ? titled : `${titled} (WAV)`;
}

export function validateWavOnlyCloneInput(input: {
  name?: string;
  filename?: string;
  mimeType?: string;
  hasAudioSample: boolean;
}): ValidationResult {
  if (!input.hasAudioSample) {
    return {
      valid: false,
      error: 'Seleccioná un archivo audio.wav para generar el perfil.',
    };
  }
  if (!isWavAudioFile(input.filename, input.mimeType)) {
    return {
      valid: false,
      error: 'Solo se admiten archivos con formato .wav válido en este perfil.',
    };
  }
  const resolvedName =
    (input.name ?? '').trim() || deriveProfileNameFromWavFilename(input.filename || 'audio.wav');
  if (resolvedName.length < 2) {
    return {
      valid: false,
      error: 'El nombre del perfil debe tener al menos 2 caracteres.',
    };
  }
  return { valid: true };
}

/**
 * Gemini 3.8 TTS unary generateContent returns 24kHz, 16-bit mono PCM inside a 44-byte WAV RIFF container.
 * 24,000 samples/sec * 2 bytes/sample = 48,000 bytes/sec.
 */
export function estimateWavDurationSec(byteLength: number): number {
  if (byteLength <= 44) return 0;
  const pcmBytes = byteLength - 44;
  return Math.round((pcmBytes / 48000) * 10) / 10;
}

/**
 * ElevenLabs mp3_44100_128 outputs CBR 128 kbps = 16,000 bytes/sec.
 */
export function estimateMp3DurationSec(byteLength: number): number {
  if (byteLength <= 0) return 0;
  return Math.round((byteLength / 16000) * 10) / 10;
}

export function isValidElevenLabsVoiceId(voiceId: string): boolean {
  return /^[a-zA-Z0-9_-]{8,64}$/.test(voiceId.trim());
}

export function validateElevenLabsTtsInput(text: string, voiceId: string): ValidationResult {
  const trimmedVoiceId = voiceId.trim();
  if (!trimmedVoiceId) {
    return {
      valid: false,
      error: 'Configurá un Voice ID válido de ElevenLabs en alguno de los 3 presets.',
    };
  }
  if (!isValidElevenLabsVoiceId(trimmedVoiceId)) {
    return {
      valid: false,
      error: 'El Voice ID de ElevenLabs debe tener entre 8 y 64 caracteres alfanuméricos.',
    };
  }
  const trimmedText = text.trim();
  if (!trimmedText) {
    return { valid: false, error: 'Escribí un guion o texto para sintetizar con ElevenLabs.' };
  }
  if (trimmedText.length > 4000) {
    return {
      valid: false,
      error: 'El texto supera el límite de 4.000 caracteres por solicitud.',
    };
  }
  return { valid: true };
}

export function buildConfiguredPrompt(params: {
  voiceName: string;
  region: ArgentineRegion;
  department: CallCenterDepartment;
  intentionId: VoiceIntentionId;
  needPreset: string;
  goal: string;
  audienceProfile: string;
  speechRules: string[];
  extraNotes?: string;
}): string {
  const intention = getIntentionById(params.intentionId);
  const selectedRules = PROMPT_SPEECH_RULES.filter((r) => params.speechRules.includes(r.id)).map(
    (r) => r.directive
  );

  const segments = [
    `Voice persona: ${params.voiceName} (${params.region}, ${params.department})`,
    `Intention (${intention.label}): ${intention.promptFragment}`,
    params.goal.trim() ? `Call objective (${params.needPreset}): ${params.goal.trim()}` : '',
    params.audienceProfile.trim() ? `Caller context: ${params.audienceProfile.trim()}` : '',
    ...selectedRules,
    params.extraNotes?.trim() ? `Additional direction: ${params.extraNotes.trim()}` : '',
  ];

  return (
    segments
      .map((s) => s.trim().replace(/\.+$/, ''))
      .filter(Boolean)
      .join('. ') + '.'
  );
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0.0 s';
  return `${seconds.toFixed(1)} s`;
}

export function buildCurlSnippet(params: {
  origin: string;
  voiceId: string;
  text: string;
  pace: PacePreset;
  warmth: WarmthPreset;
  environment: AcousticEnv;
}): string {
  const safeOrigin = params.origin || 'http://localhost:3000';
  const escapedText = params.text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
  return `curl -X POST "${safeOrigin}/api/tts/single" \\
  -H "Content-Type: application/json" \\
  -d '{
    "voiceId": "${params.voiceId}",
    "text": "${escapedText.slice(0, 180)}",
    "overrides": {
      "pace": "${params.pace}",
      "warmth": "${params.warmth}",
      "environment": "${params.environment}"
    }
  }'`;
}

export function buildNodeSnippet(params: {
  origin: string;
  voiceId: string;
  text: string;
  pace: PacePreset;
  warmth: WarmthPreset;
  environment: AcousticEnv;
}): string {
  const safeOrigin = params.origin || 'http://localhost:3000';
  const safeText = JSON.stringify(params.text.slice(0, 180));
  return `const response = await fetch("${safeOrigin}/api/tts/single", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    voiceId: "${params.voiceId}",
    text: ${safeText},
    overrides: {
      pace: "${params.pace}",
      warmth: "${warmthOrDefault(params.warmth)}",
      environment: "${params.environment}"
    }
  })
});

const { audioUrl, durationSec, latencyMs } = await response.json();
console.log("Audio listo:", audioUrl, durationSec, latencyMs);`;
}

function warmthOrDefault(w: WarmthPreset): WarmthPreset {
  return w || 'equilibrada';
}

export interface ExportedVoiceConfig {
  schemaVersion: '1.0';
  exportedAt: string;
  engine: TtsEngine;
  endpoint: string;
  voice: {
    id: string;
    name: string;
    roleTitle: string;
    department: CallCenterDepartment;
    region: ArgentineRegion;
    category: VoiceProfile['category'];
    baseVoice: GeminiVoiceName;
    cloningEngine?: VoiceProfile['cloningEngine'];
    personalityArchetype?: PersonalityArchetypeId;
    contextScenario?: ContextScenarioId;
    emotion?: ChatterboxEmotionId;
    mood?: ChatterboxMoodId;
    stylePrompt: string;
    traits: string[];
  };
  intention?: {
    id: VoiceIntentionId;
    label: string;
    promptFragment: string;
  };
  configuredPrompt?: string;
  elevenLabs?: {
    presetSlot: ElevenLabsPresetSlot;
    presetLabel: string;
    voiceId: string;
    modelId: ElevenLabsModelId;
    voiceSettings: ElevenLabsVoiceSettings;
  };
  chatterbox?: ChatterboxSettings;
  script: {
    text: string;
    characterCount: number;
  };
  prosody: {
    pace: PacePreset;
    warmth: WarmthPreset;
    environment: AcousticEnv;
    customDirection: string;
    intentionId?: VoiceIntentionId;
    configuredPrompt?: string;
  };
  resolvedStyleDirective: string;
  requestPayload: {
    voiceId: string;
    text: string;
    modelId?: ElevenLabsModelId;
    voiceSettings?: ElevenLabsVoiceSettings;
    chatterboxSettings?: ChatterboxSettings;
    emotion?: ChatterboxEmotionId;
    mood?: ChatterboxMoodId;
    personalityArchetype?: PersonalityArchetypeId;
    contextScenario?: ContextScenarioId;
    overrides: ProsodyOverrides;
  };
}

export function buildExportConfigPayload(params: {
  voice: VoiceProfile;
  scriptText: string;
  overrides: ProsodyOverrides;
  endpointOrigin?: string;
  exportedAt?: string;
  engine?: TtsEngine;
  elevenLabsPreset?: ElevenLabsVoicePreset;
  elevenLabsSettings?: ElevenLabsVoiceSettings;
}): ExportedVoiceConfig {
  const engine: TtsEngine = params.engine ?? 'gemini';
  const cleanOrigin = (params.endpointOrigin || 'http://localhost:3000').replace(/\/+$/, '');
  const cleanScript = params.scriptText.trim();
  const normalizedOverrides = {
    pace: params.overrides.pace,
    warmth: warmthOrDefault(params.overrides.warmth),
    environment: params.overrides.environment,
    customDirection: params.overrides.customDirection?.trim() ?? '',
    ...(params.overrides.intentionId ? { intentionId: params.overrides.intentionId } : {}),
    ...(params.overrides.configuredPrompt?.trim()
      ? { configuredPrompt: params.overrides.configuredPrompt.trim() }
      : {}),
  };

  const intentionOpt = params.overrides.intentionId
    ? getIntentionById(params.overrides.intentionId)
    : undefined;

  const isEleven = engine === 'elevenlabs' && Boolean(params.elevenLabsPreset);
  const isChatterbox = engine === 'chatterbox';
  const resolvedChatterbox = isChatterbox
    ? params.voice.chatterboxSettings ??
      computeChatterboxSettingsFromProfile({
        personalityArchetype: params.voice.personalityArchetype,
        contextScenario: params.voice.contextScenario,
        emotion: params.voice.emotion,
        mood: params.voice.mood,
        language: 'es',
      })
    : undefined;

  const endpoint = isEleven
    ? `${cleanOrigin}/api/tts/elevenlabs`
    : isChatterbox
      ? `${cleanOrigin}/api/tts/chatterbox`
      : `${cleanOrigin}/api/tts/single`;

  return {
    schemaVersion: '1.0',
    exportedAt: params.exportedAt ?? new Date().toISOString(),
    engine,
    endpoint,
    voice: {
      id: params.voice.id,
      name: params.voice.name,
      roleTitle: params.voice.roleTitle,
      department: params.voice.department,
      region: params.voice.region,
      category: params.voice.category,
      baseVoice: params.voice.baseVoice,
      ...(params.voice.cloningEngine ? { cloningEngine: params.voice.cloningEngine } : {}),
      ...(params.voice.personalityArchetype
        ? { personalityArchetype: params.voice.personalityArchetype }
        : {}),
      ...(params.voice.contextScenario ? { contextScenario: params.voice.contextScenario } : {}),
      ...(params.voice.emotion ? { emotion: params.voice.emotion } : {}),
      ...(params.voice.mood ? { mood: params.voice.mood } : {}),
      stylePrompt: params.voice.stylePrompt,
      traits: [...params.voice.traits],
    },
    ...(intentionOpt
      ? {
          intention: {
            id: intentionOpt.id,
            label: intentionOpt.label,
            promptFragment: intentionOpt.promptFragment,
          },
        }
      : {}),
    ...(normalizedOverrides.configuredPrompt
      ? { configuredPrompt: normalizedOverrides.configuredPrompt }
      : {}),
    ...(isEleven && params.elevenLabsPreset && params.elevenLabsSettings
      ? {
          elevenLabs: {
            presetSlot: params.elevenLabsPreset.slot,
            presetLabel: params.elevenLabsPreset.label,
            voiceId: params.elevenLabsPreset.voiceId,
            modelId: params.elevenLabsPreset.modelId,
            voiceSettings: { ...params.elevenLabsSettings },
          },
        }
      : {}),
    ...(resolvedChatterbox ? { chatterbox: resolvedChatterbox } : {}),
    script: {
      text: cleanScript,
      characterCount: cleanScript.length,
    },
    prosody: normalizedOverrides,
    resolvedStyleDirective: buildStyleDirective(params.voice, normalizedOverrides),
    requestPayload:
      isEleven && params.elevenLabsPreset
        ? {
            voiceId: params.elevenLabsPreset.voiceId,
            text: cleanScript,
            modelId: params.elevenLabsPreset.modelId,
            voiceSettings: params.elevenLabsSettings,
            overrides: normalizedOverrides,
          }
        : isChatterbox && resolvedChatterbox
          ? {
              voiceId: params.voice.id,
              text: cleanScript,
              chatterboxSettings: resolvedChatterbox,
              ...(params.voice.emotion ? { emotion: params.voice.emotion } : {}),
              ...(params.voice.mood ? { mood: params.voice.mood } : {}),
              ...(params.voice.personalityArchetype
                ? { personalityArchetype: params.voice.personalityArchetype }
                : {}),
              ...(params.voice.contextScenario
                ? { contextScenario: params.voice.contextScenario }
                : {}),
              overrides: normalizedOverrides,
            }
          : {
              voiceId: params.voice.id,
              text: cleanScript,
              overrides: normalizedOverrides,
            },
  };
}

export function buildExportConfigFilename(voiceId: string, exportedAt?: string): string {
  const safeVoiceId = sanitizeId(voiceId) || 'voice';
  const datePart = (exportedAt || new Date().toISOString()).slice(0, 10).replace(/[^0-9-]/g, '');
  return `vozsur-config-${safeVoiceId}-${datePart}.json`;
}

export type ResolvedSillyTavernTarget =
  | {
      engine: 'elevenlabs';
      voiceId: string;
      modelId: ElevenLabsModelId;
      label: string;
      presetSlot?: number;
      invalidVoiceId?: boolean;
    }
  | {
      engine: 'gemini';
      voiceId: string;
    };

const GEMINI_SHORT_ALIASES: Record<string, string> = {
  valentina: 'valentina-ar',
  'valentina-ar': 'valentina-ar',
  camila: 'camila-ar',
  'camila-ar': 'camila-ar',
  lucia: 'lucia-cba',
  'lucia-cba': 'lucia-cba',
  sofia: 'sofia-ros',
  'sofia-ros': 'sofia-ros',
  julieta: 'julieta-misiones',
  'julieta-misiones': 'julieta-misiones',
  agustina: 'clone-qa-palermo',
  'clone-qa-palermo': 'clone-qa-palermo',
  micaela: 'clone-qa-ivr',
  'clone-qa-ivr': 'clone-qa-ivr',
};

const OPENAI_BUILTIN_VOICES: ReadonlySet<string> = new Set([
  'alloy',
  'ash',
  'ballad',
  'coral',
  'echo',
  'fable',
  'nova',
  'onyx',
  'sage',
  'shimmer',
  'verse',
]);

const PRESET_ALIAS_BY_SLOT: Record<number, string[]> = {
  1: ['valeria', 'preset-1', 'preset1'],
  2: ['barbie', 'preset-2', 'preset2'],
  3: ['navy', 'preset-3', 'preset3'],
  4: ['melisa', 'preset-4', 'preset4'],
  5: ['cami', 'preset-5', 'preset5'],
  6: ['carol', 'preset-6', 'preset6'],
};

export function resolveSillyTavernVoice(
  voiceParam?: string,
  modelParam?: string,
  presets: ElevenLabsVoicePreset[] = DEFAULT_ELEVENLABS_PRESETS
): ResolvedSillyTavernTarget {
  const v = (voiceParam ?? '').trim();
  const vLower = v.toLowerCase();
  const mLower = (modelParam ?? '').trim().toLowerCase();

  const resolvedElModel: ElevenLabsModelId =
    mLower === 'eleven_flash_v2_5'
      ? 'eleven_flash_v2_5'
      : mLower === 'eleven_turbo_v2_5'
        ? 'eleven_turbo_v2_5'
        : mLower === 'eleven_v4'
          ? 'eleven_v4'
          : 'eleven_multilingual_v2';

  const activePresets = presets.length > 0 ? presets : DEFAULT_ELEVENLABS_PRESETS;
  const slot1 = activePresets.find((p) => p.slot === 1) ?? activePresets[0] ?? DEFAULT_ELEVENLABS_PRESETS[0];

  for (const preset of activePresets) {
    const slotAliases = PRESET_ALIAS_BY_SLOT[preset.slot] ?? [];
    const labelBase = preset.label.split('·')[0]?.trim().toLowerCase();
    const matchesSlot =
      slotAliases.includes(vLower) ||
      vLower === preset.label.trim().toLowerCase() ||
      (Boolean(labelBase) && vLower === labelBase) ||
      (Boolean(preset.voiceId) && v === preset.voiceId);

    if (matchesSlot) {
      return {
        engine: 'elevenlabs',
        voiceId: preset.voiceId,
        modelId: mLower.startsWith('eleven_') ? resolvedElModel : preset.modelId,
        label: preset.label,
        presetSlot: preset.slot,
      };
    }
  }

  if (GEMINI_SHORT_ALIASES[vLower]) {
    return { engine: 'gemini', voiceId: GEMINI_SHORT_ALIASES[vLower] };
  }

  if (vLower.startsWith('clone-')) {
    return { engine: 'gemini', voiceId: sanitizeId(v) };
  }

  const wantsElevenLabs = mLower === 'elevenlabs' || mLower.startsWith('eleven_');
  if (wantsElevenLabs) {
    if (!v || OPENAI_BUILTIN_VOICES.has(vLower)) {
      return {
        engine: 'elevenlabs',
        voiceId: slot1.voiceId,
        modelId: resolvedElModel,
        label: slot1.label,
        presetSlot: slot1.slot,
      };
    }
    if (isValidElevenLabsVoiceId(v)) {
      return {
        engine: 'elevenlabs',
        voiceId: v,
        modelId: resolvedElModel,
        label: `ElevenLabs · ${v.slice(0, 10)}`,
      };
    }
    return {
      engine: 'elevenlabs',
      voiceId: v,
      modelId: resolvedElModel,
      label: `ElevenLabs · ${v.slice(0, 20)}`,
      invalidVoiceId: true,
    };
  }

  if (v && !v.includes('-') && !OPENAI_BUILTIN_VOICES.has(vLower) && v.length >= 15 && isValidElevenLabsVoiceId(v)) {
    return {
      engine: 'elevenlabs',
      voiceId: v,
      modelId: resolvedElModel,
      label: `ElevenLabs · ${v.slice(0, 10)}`,
    };
  }

  return { engine: 'gemini', voiceId: 'valentina-ar' };
}

export function buildSillyTavernVoiceMap(presets: ElevenLabsVoicePreset[]): string {
  const getBySlot = (slot: number, fallback: string) =>
    presets.find((p) => p.slot === slot)?.voiceId || fallback;
  const lines = [
    `Valeria: ${getBySlot(1, 'valeria')}`,
    `Barbie: ${getBySlot(2, 'barbie')}`,
    `Navy: ${getBySlot(3, 'navy')}`,
    `Melisa: ${getBySlot(4, 'melisa')}`,
    `Cami: ${getBySlot(5, 'cami')}`,
    `Carol: ${getBySlot(6, 'carol')}`,
    'Julieta: julieta-misiones',
    'Valentina: valentina-ar',
    'Default: valeria',
  ];
  return lines.join('\n');
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function computeChatterboxSettingsFromProfile(params: {
  personalityArchetype?: PersonalityArchetypeId;
  contextScenario?: ContextScenarioId;
  emotion?: ChatterboxEmotionId;
  mood?: ChatterboxMoodId;
  language?: ChatterboxLanguage;
  seed?: number;
}): ChatterboxSettings {
  const personality =
    CHATTERBOX_PERSONALITY_ARCHETYPES.find((p) => p.id === params.personalityArchetype) ??
    CHATTERBOX_PERSONALITY_ARCHETYPES[0];
  const context =
    CHATTERBOX_CONTEXT_SCENARIOS.find((c) => c.id === params.contextScenario) ??
    CHATTERBOX_CONTEXT_SCENARIOS[0];
  const emotion =
    CHATTERBOX_EMOTIONS.find((e) => e.id === params.emotion) ?? CHATTERBOX_EMOTIONS[2];
  const mood = CHATTERBOX_MOODS.find((m) => m.id === params.mood) ?? CHATTERBOX_MOODS[0];

  const exaggeration = clamp(emotion.exaggeration + mood.exaggerationDelta, 0.25, 2.0);
  const cfgWeight = clamp(context.baseCfgWeight + emotion.cfgDelta + mood.cfgDelta, 0.0, 1.0);
  const temperature = clamp(personality.baseTemperature + mood.temperatureDelta, 0.1, 1.5);
  const language: ChatterboxLanguage =
    params.language === 'en' || params.language === 'pt' ? params.language : 'es';

  return {
    exaggeration,
    cfgWeight,
    temperature,
    language,
    ...(typeof params.seed === 'number' && Number.isFinite(params.seed) && params.seed >= 0
      ? { seed: Math.round(params.seed) }
      : {}),
  };
}

export function normalizeChatterboxSettings(raw: unknown): ChatterboxSettings {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const language: ChatterboxLanguage =
    obj.language === 'en' || obj.language === 'pt' ? obj.language : 'es';
  const exaggeration = clamp(
    typeof obj.exaggeration === 'number' ? obj.exaggeration : 0.62,
    0.25,
    2.0
  );
  const cfgWeight = clamp(typeof obj.cfgWeight === 'number' ? obj.cfgWeight : 0.5, 0.0, 1.0);
  const temperature = clamp(
    typeof obj.temperature === 'number' ? obj.temperature : 0.72,
    0.1,
    1.5
  );
  const seed =
    typeof obj.seed === 'number' && Number.isFinite(obj.seed) && obj.seed >= 0
      ? Math.round(obj.seed)
      : undefined;

  return {
    exaggeration,
    cfgWeight,
    temperature,
    language,
    ...(seed !== undefined ? { seed } : {}),
  };
}

export function buildChatterboxProfileSummary(params: {
  name: string;
  department: CallCenterDepartment;
  region: ArgentineRegion;
  personalityArchetype?: PersonalityArchetypeId;
  personalityNotes?: string;
  contextScenario?: ContextScenarioId;
  contextNotes?: string;
  emotion?: ChatterboxEmotionId;
  mood?: ChatterboxMoodId;
}): { stylePrompt: string; traits: string[] } {
  const personality =
    CHATTERBOX_PERSONALITY_ARCHETYPES.find((p) => p.id === params.personalityArchetype) ??
    CHATTERBOX_PERSONALITY_ARCHETYPES[0];
  const context =
    CHATTERBOX_CONTEXT_SCENARIOS.find((c) => c.id === params.contextScenario) ??
    CHATTERBOX_CONTEXT_SCENARIOS[0];
  const emotion =
    CHATTERBOX_EMOTIONS.find((e) => e.id === params.emotion) ?? CHATTERBOX_EMOTIONS[2];
  const mood = CHATTERBOX_MOODS.find((m) => m.id === params.mood) ?? CHATTERBOX_MOODS[0];

  const segments = [
    `Chatterbox zero-shot voice clone "${params.name}" (${params.region}, ${params.department})`,
    personality.promptHint,
    context.promptHint,
    `Emotion: ${emotion.label}, Mood: ${mood.label}`,
    params.personalityNotes?.trim() ? `Personality: ${params.personalityNotes.trim()}` : '',
    params.contextNotes?.trim() ? `Context: ${params.contextNotes.trim()}` : '',
  ];

  const stylePrompt =
    segments
      .map((s) => s.trim().replace(/\.+$/, ''))
      .filter(Boolean)
      .join('. ') + '.';

  const traits = [
    'Chatterbox Zero-Shot',
    personality.label.split(' ')[0],
    `${emotion.label.split('/')[0].trim()} · ${mood.label.split(' ')[0]}`,
  ];

  return { stylePrompt, traits };
}

export function validateChatterboxTtsInput(text: string, voiceId: string): ValidationResult {
  if (!voiceId.trim()) {
    return {
      valid: false,
      error: 'Seleccioná un perfil clonado con muestra de audio para sintetizar con Chatterbox.',
    };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Escribí un texto o guion para sintetizar con Chatterbox.',
    };
  }
  if (trimmed.length > 4000) {
    return {
      valid: false,
      error: 'El texto supera el límite de 4.000 caracteres para Chatterbox.',
    };
  }
  return { valid: true };
}

