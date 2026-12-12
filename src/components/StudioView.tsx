import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  CALL_CENTER_TEMPLATES,
  CHATTERBOX_CONTEXT_SCENARIOS,
  CHATTERBOX_EMOTIONS,
  CHATTERBOX_MOODS,
  CHATTERBOX_PERSONALITY_ARCHETYPES,
  VOICE_INTENTIONS,
} from '../data/catalog';
import type {
  AcousticEnv,
  ChatterboxEmotionId,
  ChatterboxLanguage,
  ChatterboxMoodId,
  ChatterboxSettings,
  ContextScenarioId,
  DialogueLine,
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeminiVoiceName,
  GeneratedClip,
  PacePreset,
  PersonalityArchetypeId,
  ProsodyOverrides,
  TtsEngine,
  VoiceIntentionId,
  VoiceProfile,
  WarmthPreset,
} from '../types/voice';
import {
  computeChatterboxSettingsFromProfile,
  getIntentionById,
  validateChatterboxTtsInput,
  validateDialogueInput,
  validateElevenLabsTtsInput,
  validateSingleTtsInput,
} from '../utils/voiceLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { AudioPlayerBar } from './AudioPlayerBar';
import { VoiceAvatar } from './VoiceAvatar';

interface StudioViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  onSelectVoice: (id: string) => void;
  scriptText: string;
  onChangeScriptText: (text: string) => void;
  overrides: ProsodyOverrides;
  onChangeOverrides: (next: ProsodyOverrides) => void;
  onClipGenerated: (clip: GeneratedClip) => void;
  onOpenCloningTab: () => void;
  engine: TtsEngine;
  onChangeEngine: (next: TtsEngine) => void;
  elevenLabsPresets: ElevenLabsVoicePreset[];
  activeElevenLabsSlot: ElevenLabsPresetSlot;
  onSelectElevenLabsSlot: (slot: ElevenLabsPresetSlot) => void;
  elevenLabsSettings: ElevenLabsVoiceSettings;
  onChangeElevenLabsSettings: (next: ElevenLabsVoiceSettings) => void;
  elevenlabsConfigured: boolean;
  chatterboxConfigured: boolean;
  chatterboxBackend: 'self_hosted' | 'replicate' | 'unconfigured';
  onSelectIntention: (id: VoiceIntentionId) => void;
  onOpenPromptsTab: () => void;
}

export function StudioView({
  voices,
  selectedVoiceId,
  onSelectVoice,
  scriptText,
  onChangeScriptText,
  overrides,
  onChangeOverrides,
  onClipGenerated,
  onOpenCloningTab,
  engine,
  onChangeEngine,
  elevenLabsPresets,
  activeElevenLabsSlot,
  onSelectElevenLabsSlot,
  elevenLabsSettings,
  onChangeElevenLabsSettings,
  elevenlabsConfigured,
  chatterboxConfigured,
  chatterboxBackend,
  onSelectIntention,
  onOpenPromptsTab,
}: StudioViewProps) {
  const [voiceFilter, setVoiceFilter] = useState<'all' | 'base_ar' | 'cloned_test'>('all');
  const [mode, setMode] = useState<'single' | 'dialogue'>('single');
  const [clipTitle, setClipTitle] = useState('Bienvenida IVR y Validación DNI');
  const [dialogueLines, setDialogueLines] = useState<DialogueLine[]>(
    CALL_CENTER_TEMPLATES.find((t) => t.mode === 'dialogue')?.dialogueLines ?? [
      {
        speaker: 'Agente',
        text: 'Buenas tardes, gracias por comunicarte. Soy Valentina, ¿en qué te puedo ayudar hoy?',
      },
      {
        speaker: 'Cliente',
        text: 'Hola, mirá, quería consultar por el estado de mi última factura.',
      },
    ]
  );
  const [clientVoiceName, setClientVoiceName] = useState<GeminiVoiceName>('Puck');
  const [includeMarkers, setIncludeMarkers] = useState(true);
  const [isAdapting, setIsAdapting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);
  const [latestClip, setLatestClip] = useState<GeneratedClip | null>(null);

  const [cbPersonality, setCbPersonality] =
    useState<PersonalityArchetypeId>('empatica_contenedora');
  const [cbContext, setCbContext] = useState<ContextScenarioId>('atencion_reclamos');
  const [cbEmotion, setCbEmotion] = useState<ChatterboxEmotionId>('empatica');
  const [cbMood, setCbMood] = useState<ChatterboxMoodId>('equilibrado');
  const [cbSettings, setCbSettings] = useState<ChatterboxSettings>(() =>
    computeChatterboxSettingsFromProfile({
      personalityArchetype: 'empatica_contenedora',
      contextScenario: 'atencion_reclamos',
      emotion: 'empatica',
      mood: 'equilibrado',
      language: 'es',
    })
  );

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const clonedChatterboxVoices = voices.filter(
    (v) => v.category === 'cloned_test' && Boolean(v.sampleAudioUrl)
  );
  const activeClonedVoice =
    selectedVoice?.category === 'cloned_test' && selectedVoice.sampleAudioUrl
      ? selectedVoice
      : clonedChatterboxVoices[0] ?? selectedVoice;

  useEffect(() => {
    if (!selectedVoice) return;
    const nextPersonality = selectedVoice.personalityArchetype ?? 'empatica_contenedora';
    const nextContext = selectedVoice.contextScenario ?? 'atencion_reclamos';
    const nextEmotion = selectedVoice.emotion ?? 'empatica';
    const nextMood = selectedVoice.mood ?? 'equilibrado';
    setCbPersonality(nextPersonality);
    setCbContext(nextContext);
    setCbEmotion(nextEmotion);
    setCbMood(nextMood);
    setCbSettings(
      selectedVoice.chatterboxSettings ??
        computeChatterboxSettingsFromProfile({
          personalityArchetype: nextPersonality,
          contextScenario: nextContext,
          emotion: nextEmotion,
          mood: nextMood,
          language: 'es',
        })
    );
  }, [selectedVoice]);

  const activePreset =
    elevenLabsPresets.find((p) => p.slot === activeElevenLabsSlot) ?? elevenLabsPresets[0];
  const activeIntention = getIntentionById(overrides.intentionId);
  const filteredVoices = voices.filter((v) =>
    voiceFilter === 'all' ? true : v.category === voiceFilter
  );

  function updateChatterboxCalibration(patch: {
    personalityArchetype?: PersonalityArchetypeId;
    contextScenario?: ContextScenarioId;
    emotion?: ChatterboxEmotionId;
    mood?: ChatterboxMoodId;
    language?: ChatterboxLanguage;
  }) {
    const nextP = patch.personalityArchetype ?? cbPersonality;
    const nextC = patch.contextScenario ?? cbContext;
    const nextE = patch.emotion ?? cbEmotion;
    const nextM = patch.mood ?? cbMood;
    const nextL = patch.language ?? cbSettings.language;
    setCbPersonality(nextP);
    setCbContext(nextC);
    setCbEmotion(nextE);
    setCbMood(nextM);
    setCbSettings(
      computeChatterboxSettingsFromProfile({
        personalityArchetype: nextP,
        contextScenario: nextC,
        emotion: nextE,
        mood: nextM,
        language: nextL,
      })
    );
  }

  function applyTemplate(templateId: string) {
    const tpl = CALL_CENTER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setErrorMsg(null);
    setClipTitle(tpl.title);
    if (tpl.mode === 'dialogue' && tpl.dialogueLines) {
      setMode('dialogue');
      setDialogueLines(tpl.dialogueLines.map((l) => ({ ...l })));
    } else {
      setMode('single');
      onChangeScriptText(tpl.text);
    }
  }

  function insertTag(tag: string) {
    onChangeScriptText(scriptText ? `${scriptText.trimEnd()} ${tag} ` : `${tag} `);
  }

  async function handleAdaptRioplatense() {
    if (!scriptText.trim()) {
      setErrorMsg('Escribí primero un texto base para adaptarlo al español rioplatense.');
      return;
    }
    setErrorMsg(null);
    setIsAdapting(true);
    try {
      const result = await fetchApiJson<{ adaptedText?: string; error?: string }>(
        '/api/scripts/adapt',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: scriptText,
            department: selectedVoice?.department ?? 'Atención al Cliente',
            includeMarkers,
          }),
        }
      );
      if (!result.ok || !result.data?.adaptedText) {
        throw new Error(result.error || 'No se pudo adaptar el guion.');
      }
      onChangeScriptText(result.data.adaptedText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al adaptar el guion.');
    } finally {
      setIsAdapting(false);
    }
  }

  async function handleGenerateAudio() {
    setErrorMsg(null);
    setQuotaExhausted(false);

    if (engine === 'elevenlabs') {
      const check = validateElevenLabsTtsInput(scriptText, activePreset?.voiceId ?? '');
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá el Preset y el texto antes de sintetizar.');
        return;
      }

      setIsGenerating(true);
      try {
        const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string }>(
          '/api/tts/elevenlabs',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              voiceId: activePreset.voiceId,
              voiceLabel: activePreset.label,
              text: scriptText,
              title: clipTitle || `${activePreset.label}`,
              modelId: activePreset.modelId,
              voiceSettings: elevenLabsSettings,
            }),
          }
        );
        if (!result.ok || !result.data?.clip) {
          throw new Error(result.error || 'No se pudo sintetizar el audio con ElevenLabs.');
        }
        setLatestClip(result.data.clip);
        onClipGenerated(result.data.clip);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Error al generar el audio con ElevenLabs.'
        );
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    if (engine === 'chatterbox') {
      const targetVoiceId = activeClonedVoice?.id ?? '';
      const check = validateChatterboxTtsInput(scriptText, targetVoiceId);
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá el perfil clonado y el texto antes de sintetizar.');
        return;
      }

      setIsGenerating(true);
      try {
        const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string }>(
          '/api/tts/chatterbox',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              voiceId: targetVoiceId,
              text: scriptText,
              title: clipTitle || `${activeClonedVoice?.name ?? 'Clon'} · Chatterbox`,
              personalityArchetype: cbPersonality,
              contextScenario: cbContext,
              emotion: cbEmotion,
              mood: cbMood,
              chatterboxSettings: cbSettings,
            }),
          }
        );
        if (!result.ok || !result.data?.clip) {
          throw new Error(result.error || 'No se pudo sintetizar el audio con Chatterbox.');
        }
        setLatestClip(result.data.clip);
        onClipGenerated(result.data.clip);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Error al sintetizar con Chatterbox.'
        );
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    if (mode === 'single') {
      const check = validateSingleTtsInput(scriptText, selectedVoice?.id ?? '');
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá los campos del guion.');
        return;
      }
    } else {
      const check = validateDialogueInput(dialogueLines, selectedVoice?.id ?? '');
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá las líneas de la llamada.');
        return;
      }
    }

    setIsGenerating(true);
    try {
      const endpoint = mode === 'single' ? '/api/tts/single' : '/api/tts/dialogue';
      const payload =
        mode === 'single'
          ? {
              voiceId: selectedVoice.id,
              text: scriptText,
              title: clipTitle || `${selectedVoice.name} · Prueba`,
              overrides,
            }
          : {
              voiceId: selectedVoice.id,
              clientVoiceName,
              title: clipTitle || `Llamada Dual · ${selectedVoice.name}`,
              lines: dialogueLines,
              overrides,
            };

      const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string; code?: string }>(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      if (!result.ok || !result.data?.clip) {
        if (result.code === 'RESOURCE_EXHAUSTED' || result.status === 429) {
          setQuotaExhausted(true);
        }
        throw new Error(result.error || 'No se pudo sintetizar el audio.');
      }

      setLatestClip(result.data.clip);
      onClipGenerated(result.data.clip);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al generar el audio.');
    } finally {
      setIsGenerating(false);
    }
  }

  function updateDialogueLine(index: number, patch: Partial<DialogueLine>) {
    setDialogueLines((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function addDialogueLine() {
    const last = dialogueLines[dialogueLines.length - 1];
    const nextSpeaker: 'Agente' | 'Cliente' = last?.speaker === 'Agente' ? 'Cliente' : 'Agente';
    setDialogueLines((prev) => [...prev, { speaker: nextSpeaker, text: '' }]);
  }

  function removeDialogueLine(index: number) {
    if (dialogueLines.length <= 2) return;
    setDialogueLines((prev) => prev.filter((_, idx) => idx !== index));
  }

  return (
    <div className="space-y-6">
      {/* Voice Selection Section */}
      <section aria-labelledby="voices-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="voices-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Voces Femeninas Argentinas y Perfiles Clonados
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Seleccioná una locutora base rioplatense o una voz clonada para ejecutar pruebas de guion.
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start"
            role="group"
            aria-label="Filtrar catálogo de voces"
          >
            {[
              { id: 'all', label: 'Todas' },
              { id: 'base_ar', label: 'Base Argentina' },
              { id: 'cloned_test', label: 'Clonadas (Pruebas)' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setVoiceFilter(tab.id as 'all' | 'base_ar' | 'cloned_test')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  voiceFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredVoices.map((voice) => {
            const isSelected = voice.id === selectedVoice?.id;
            return (
              <button
                key={voice.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectVoice(voice.id);
                  setErrorMsg(null);
                }}
                className={`text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isSelected
                    ? 'bg-blue-50/50 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <VoiceAvatar
                  name={voice.name}
                  avatarUrl={voice.avatarUrl}
                  isCloned={voice.category === 'cloned_test'}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {voice.name}
                    </span>
                    <span
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                        voice.category === 'cloned_test'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {voice.category === 'cloned_test' ? 'Clonada' : 'Base AR'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                    {voice.department} · {voice.region}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
                    {voice.traits.join(' · ')}
                  </p>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onOpenCloningTab}
            className="text-left p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-500 transition-colors flex items-center gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <div className="w-11 h-11 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <Plus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                Clonar Nueva Voz de Prueba
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Subí una muestra de audio o grabá desde el micrófono
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Main Composer + Prosody Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 cols: Script & Mode Editor */}
        <section
          aria-labelledby="composer-heading"
          className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 id="composer-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Generador de Locución y Simulación
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {engine === 'elevenlabs'
                  ? `Motor activo: ElevenLabs (${activePreset?.modelId}) · ${activePreset?.label}`
                  : engine === 'chatterbox'
                    ? `Motor activo: Chatterbox Zero-Shot (${cbSettings.language.toUpperCase()}) · ${activeClonedVoice?.name ?? 'Sin perfil clonado'}`
                    : `Motor activo: gemini-3.8-flash-tts · Perfil: ${selectedVoice?.name}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start">
              <div
                className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                role="group"
                aria-label="Motor de síntesis"
              >
                <button
                  type="button"
                  onClick={() => onChangeEngine('gemini')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === 'gemini'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Gemini AR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeEngine('elevenlabs');
                    setMode('single');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === 'elevenlabs'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  ElevenLabs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeEngine('chatterbox');
                    setMode('single');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === 'chatterbox'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Chatterbox
                </button>
              </div>

              {engine === 'gemini' && (
                <div
                  className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                  role="group"
                  aria-label="Modo de síntesis"
                >
                  <button
                    type="button"
                    onClick={() => setMode('single')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      mode === 'single'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Locución IVR</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('dialogue')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      mode === 'dialogue'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Llamada Dual</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {engine === 'elevenlabs' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Presets Guardados de ID de Voz (ElevenLabs)
                </span>
                <button
                  type="button"
                  onClick={onOpenPromptsTab}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Editar IDs de Presets
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {elevenLabsPresets.map((preset) => {
                  const active = preset.slot === activeElevenLabsSlot;
                  return (
                    <button
                      key={preset.slot}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onSelectElevenLabsSlot(preset.slot);
                        setErrorMsg(null);
                      }}
                      className={`text-left p-2.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-blue-600 dark:border-blue-500 bg-white dark:bg-slate-900 shadow-xs'
                          : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {preset.label}
                      </span>
                      <span className="block font-mono text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {preset.voiceId}
                      </span>
                    </button>
                  );
                })}
              </div>

              {!elevenlabsConfigured && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Nota: configurá <span className="font-mono">ELEVENLABS_API_KEY</span> en tu{' '}
                  <span className="font-mono">.env</span> o en Environment de Render para habilitar
                  la síntesis MP3 en vivo.
                </p>
              )}
            </div>
          )}

          {engine === 'chatterbox' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Perfil Clonado Activo en Chatterbox (Muestra .WAV Zero-Shot)
                </span>
                <button
                  type="button"
                  onClick={onOpenCloningTab}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Crear o subir otro .WAV
                </button>
              </div>

              {clonedChatterboxVoices.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Todavía no hay perfiles clonados con archivo <span className="font-mono">.wav</span>. Subí
                  uno en la pestaña <span className="font-medium">Clonación de Voz</span> para clonarlo con
                  Chatterbox.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {clonedChatterboxVoices.map((cv) => {
                    const active = cv.id === activeClonedVoice?.id;
                    return (
                      <button
                        key={cv.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          onSelectVoice(cv.id);
                          setErrorMsg(null);
                        }}
                        className={`text-left p-2.5 rounded-lg border transition-colors ${
                          active
                            ? 'border-blue-600 dark:border-blue-500 bg-white dark:bg-slate-900 shadow-xs'
                            : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {cv.name}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {cv.traits.join(' · ')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!chatterboxConfigured && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Para sintetizar audio real con Chatterbox en Render o local, configurá{' '}
                  <span className="font-mono">CHATTERBOX_API_URL</span> (tu microservicio Python Chatterbox) o{' '}
                  <span className="font-mono">REPLICATE_API_TOKEN</span> en tus variables de entorno.
                </p>
              )}

              {chatterboxConfigured && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  Motor Chatterbox conectado (
                  {chatterboxBackend === 'self_hosted' ? 'Servidor propio' : 'Replicate'}).
                </p>
              )}
            </div>
          )}

          {/* Templates + Clip Title */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="template-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Plantilla de Call Center
              </label>
              <select
                id="template-select"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) applyTemplate(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                <option value="" disabled>
                  Elegir escenario argentino...
                </option>
                {CALL_CENTER_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title} ({tpl.mode === 'dialogue' ? 'Dual' : 'IVR'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="clip-title-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nombre del Clip de Prueba
              </label>
              <input
                id="clip-title-input"
                type="text"
                value={clipTitle}
                onChange={(e) => setClipTitle(e.target.value)}
                placeholder="Ej: Saludo cobranzas mañana"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {mode === 'single' || engine === 'elevenlabs' || engine === 'chatterbox' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="script-textarea" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Guion de la Agente (Español Argentino)
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {scriptText.length} / 4000 caracteres
                </span>
              </div>

              <textarea
                id="script-textarea"
                rows={6}
                value={scriptText}
                onChange={(e) => onChangeScriptText(e.target.value)}
                placeholder="Escribí lo que querés que diga la agente argentina..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                    Marcadores vocales:
                  </span>
                  {['<breath>', '|mhm|', '|dale|', '<laugh>'].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertTag(tag)}
                      className="px-2.5 py-1 text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMarkers}
                      onChange={(e) => setIncludeMarkers(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                    />
                    <span>Incluir pausas</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAdaptRioplatense}
                    disabled={isAdapting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isAdapting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>{isAdapting ? 'Adaptando...' : 'Adaptar a Rioplatense'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg p-3 border border-slate-200 dark:border-slate-700">
                <div className="text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Agente:</span> {selectedVoice?.name} ({selectedVoice?.baseVoice})
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="client-voice-select" className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    Voz del Cliente:
                  </label>
                  <select
                    id="client-voice-select"
                    value={clientVoiceName}
                    onChange={(e) => setClientVoiceName(e.target.value as GeminiVoiceName)}
                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="Puck">Puck (Masculina ágil)</option>
                    <option value="Charon">Charon (Masculina grave)</option>
                    <option value="Fenrir">Fenrir (Masculina firme)</option>
                    <option value="Kore">Kore (Femenina cálida)</option>
                    <option value="Zephyr">Zephyr (Femenina clara)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                {dialogueLines.map((line, index) => (
                  <div
                    key={index}
                    className="flex flex-col sm:flex-row items-stretch sm:items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50"
                  >
                    <select
                      aria-label={`Hablante línea ${index + 1}`}
                      value={line.speaker}
                      onChange={(e) =>
                        updateDialogueLine(index, {
                          speaker: e.target.value as 'Agente' | 'Cliente',
                        })
                      }
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium shrink-0 ${
                        line.speaker === 'Agente'
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <option value="Agente">Agente (AR)</option>
                      <option value="Cliente">Cliente</option>
                    </select>

                    <textarea
                      rows={2}
                      aria-label={`Texto de ${line.speaker} línea ${index + 1}`}
                      value={line.text}
                      onChange={(e) => updateDialogueLine(index, { text: e.target.value })}
                      placeholder={`Escribí la intervención de ${line.speaker}...`}
                      className="flex-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => removeDialogueLine(index)}
                      disabled={dialogueLines.length <= 2}
                      aria-label={`Eliminar línea ${index + 1}`}
                      className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 self-end sm:self-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={addDialogueLine}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar turno de conversación</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                <span>{errorMsg}</span>
              </div>
              {quotaExhausted && engine === 'gemini' && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setQuotaExhausted(false);
                    onChangeEngine('elevenlabs');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-white dark:bg-slate-900 text-red-700 dark:text-red-200 border border-red-200 dark:border-red-800 hover:bg-red-100/70 dark:hover:bg-red-900/50 transition-colors whitespace-nowrap shrink-0"
                >
                  Cambiar a ElevenLabs
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {engine === 'elevenlabs'
                ? `Salida: MP3 44.1kHz · ElevenLabs (${activePreset?.modelId})`
                : engine === 'chatterbox'
                  ? `Salida: WAV · Chatterbox Clonación (${cbSettings.language.toUpperCase()})`
                  : `Salida: WAV PCM 24kHz · Acento ${selectedVoice?.region}`}
            </p>
            <button
              type="button"
              onClick={handleGenerateAudio}
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sintetizando voz...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>
                    {engine === 'elevenlabs'
                      ? 'Generar con ElevenLabs'
                      : engine === 'chatterbox'
                        ? 'Generar con Chatterbox'
                        : mode === 'single'
                          ? 'Generar Audio'
                          : 'Simular Llamada'}
                  </span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* Right 4 cols: Acoustic & Intention Calibration */}
        <aside
          aria-labelledby="calibration-heading"
          className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 id="calibration-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Calibración e Intencionalidad
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ajustá la intención comunicativa y el perfil acústico.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="intention-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Tipo de Intencionalidad de Voz
              </label>
              <select
                id="intention-select"
                value={overrides.intentionId ?? 'atencion_empatica'}
                onChange={(e) => onSelectIntention(e.target.value as VoiceIntentionId)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                {VOICE_INTENTIONS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label} ({item.badge})
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {activeIntention.description}
              </p>
            </div>

            {engine === 'gemini' ? (
              <>
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Ritmo de Habla
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'pausado', label: 'Pausado' },
                        { id: 'natural', label: 'Natural' },
                        { id: 'agil', label: 'Ágil' },
                      ] as Array<{ id: PacePreset; label: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onChangeOverrides({ ...overrides, pace: item.id })}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          overrides.pace === item.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Calidez y Trato
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'formal', label: 'Formal' },
                        { id: 'equilibrada', label: 'Equilibrada' },
                        { id: 'calida', label: 'Cálida' },
                      ] as Array<{ id: WarmthPreset; label: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onChangeOverrides({ ...overrides, warmth: item.id })}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          overrides.warmth === item.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="env-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Entorno de Micrófono
                  </label>
                  <select
                    id="env-select"
                    value={overrides.environment}
                    onChange={(e) =>
                      onChangeOverrides({
                        ...overrides,
                        environment: e.target.value as AcousticEnv,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="estudio">Estudio limpio (HD)</option>
                    <option value="telefonia_sip">Headset Call Center (VoIP/SIP)</option>
                    <option value="oficina">Cabina de atención natural</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="custom-dir" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Indicación Adicional (Opcional)
                  </label>
                  <input
                    id="custom-dir"
                    type="text"
                    value={overrides.customDirection ?? ''}
                    onChange={(e) =>
                      onChangeOverrides({ ...overrides, customDirection: e.target.value })
                    }
                    placeholder="Ej: Enfatizar los números con claridad"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </>
            ) : engine === 'chatterbox' ? (
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="cb-personality-select"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Personalidad
                  </label>
                  <select
                    id="cb-personality-select"
                    value={cbPersonality}
                    onChange={(e) =>
                      updateChatterboxCalibration({
                        personalityArchetype: e.target.value as PersonalityArchetypeId,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_PERSONALITY_ARCHETYPES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cb-context-select"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Contexto
                  </label>
                  <select
                    id="cb-context-select"
                    value={cbContext}
                    onChange={(e) =>
                      updateChatterboxCalibration({
                        contextScenario: e.target.value as ContextScenarioId,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_CONTEXT_SCENARIOS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                  <div>
                    <label
                      htmlFor="cb-emotion-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Emoción
                    </label>
                    <select
                      id="cb-emotion-select"
                      value={cbEmotion}
                      onChange={(e) =>
                        updateChatterboxCalibration({
                          emotion: e.target.value as ChatterboxEmotionId,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    >
                      {CHATTERBOX_EMOTIONS.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="cb-mood-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Estado de Ánimo
                    </label>
                    <select
                      id="cb-mood-select"
                      value={cbMood}
                      onChange={(e) =>
                        updateChatterboxCalibration({
                          mood: e.target.value as ChatterboxMoodId,
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    >
                      {CHATTERBOX_MOODS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cb-lang-select"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Idioma de Síntesis
                  </label>
                  <select
                    id="cb-lang-select"
                    value={cbSettings.language}
                    onChange={(e) =>
                      setCbSettings((prev) => ({
                        ...prev,
                        language: e.target.value as ChatterboxLanguage,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="es">Español (es)</option>
                    <option value="en">Inglés (en)</option>
                    <option value="pt">Portugués (pt)</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Exaggeration (Emoción)
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {cbSettings.exaggeration.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={2.0}
                    step={0.05}
                    value={cbSettings.exaggeration}
                    onChange={(e) =>
                      setCbSettings((prev) => ({
                        ...prev,
                        exaggeration: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      CFG Weight (Ritmo / Fidelidad)
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {cbSettings.cfgWeight.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.0}
                    max={1.0}
                    step={0.05}
                    value={cbSettings.cfgWeight}
                    onChange={(e) =>
                      setCbSettings((prev) => ({
                        ...prev,
                        cfgWeight: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Temperature (Variación)
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {cbSettings.temperature.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    value={cbSettings.temperature}
                    onChange={(e) =>
                      setCbSettings((prev) => ({
                        ...prev,
                        temperature: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Estabilidad (Stability)
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {elevenLabsSettings.stability.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={elevenLabsSettings.stability}
                    onChange={(e) =>
                      onChangeElevenLabsSettings({
                        ...elevenLabsSettings,
                        stability: Number(e.target.value),
                      })
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Similitud (Similarity Boost)
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {elevenLabsSettings.similarityBoost.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={elevenLabsSettings.similarityBoost}
                    onChange={(e) =>
                      onChangeElevenLabsSettings({
                        ...elevenLabsSettings,
                        similarityBoost: Number(e.target.value),
                      })
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Expresividad (Style)
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {elevenLabsSettings.style.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={elevenLabsSettings.style}
                    onChange={(e) =>
                      onChangeElevenLabsSettings({
                        ...elevenLabsSettings,
                        style: Number(e.target.value),
                      })
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={elevenLabsSettings.useSpeakerBoost}
                    onChange={(e) =>
                      onChangeElevenLabsSettings({
                        ...elevenLabsSettings,
                        useSpeakerBoost: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                  />
                  <span>Activar Speaker Boost (claridad vocal)</span>
                </label>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {overrides.configuredPrompt ? 'Prompt Configurado Activo' : 'Directiva Base del Perfil'}
                </p>
                <button
                  type="button"
                  onClick={onOpenPromptsTab}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Configurar</span>
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-4">
                {overrides.configuredPrompt || selectedVoice?.stylePrompt}
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Generated Audio Output */}
      {latestClip && (
        <section aria-labelledby="output-heading" className="space-y-2.5">
          <h3 id="output-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Resultado Generado
          </h3>
          <AudioPlayerBar
            src={latestClip.audioUrl}
            title={latestClip.title}
            subtitle={latestClip.voiceName}
            durationSec={latestClip.durationSec}
            latencyMs={latestClip.latencyMs}
            autoPlay={false}
          />
        </section>
      )}
    </div>
  );
}
