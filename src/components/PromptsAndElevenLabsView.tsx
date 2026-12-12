import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  LEGACY_ELEVENLABS_SEED_IDS,
  PROMPT_NEED_SCENARIOS,
  PROMPT_SPEECH_RULES,
  VOICE_INTENTIONS,
} from '../data/catalog';
import type {
  ElevenLabsAccountVoice,
  ElevenLabsModelId,
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  PromptConfiguratorState,
  ProsodyOverrides,
  VoiceIntentionId,
  VoiceProfile,
} from '../types/voice';
import { buildConfiguredPrompt, getIntentionById, isValidElevenLabsVoiceId } from '../utils/voiceLogic';
import { fetchApiJson } from '../utils/safeFetch';

interface PromptsAndElevenLabsViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  overrides: ProsodyOverrides;
  onSelectIntention: (id: VoiceIntentionId) => void;
  elevenLabsPresets: ElevenLabsVoicePreset[];
  activeSlot: ElevenLabsPresetSlot;
  onSelectActiveSlot: (slot: ElevenLabsPresetSlot) => void;
  onSavePreset: (preset: ElevenLabsVoicePreset) => void;
  elevenlabsConfigured: boolean;
  promptState: PromptConfiguratorState;
  onChangePromptState: (next: PromptConfiguratorState) => void;
  onApplyConfiguredPrompt: (prompt: string, suggestedScript?: string) => void;
  onActivateElevenLabsInStudio: (slot: ElevenLabsPresetSlot) => void;
}

export function PromptsAndElevenLabsView({
  voices,
  selectedVoiceId,
  overrides,
  onSelectIntention,
  elevenLabsPresets,
  activeSlot,
  onSelectActiveSlot,
  onSavePreset,
  elevenlabsConfigured,
  promptState,
  onChangePromptState,
  onApplyConfiguredPrompt,
  onActivateElevenLabsInStudio,
}: PromptsAndElevenLabsViewProps) {
  const [editingSlot, setEditingSlot] = useState<ElevenLabsPresetSlot>(activeSlot);
  const currentPreset =
    elevenLabsPresets.find((p) => p.slot === editingSlot) ?? elevenLabsPresets[0];

  const [draftLabel, setDraftLabel] = useState(currentPreset.label);
  const [draftVoiceId, setDraftVoiceId] = useState(currentPreset.voiceId);
  const [draftModelId, setDraftModelId] = useState<ElevenLabsModelId>(currentPreset.modelId);
  const [draftNotes, setDraftNotes] = useState(currentPreset.notes);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [presetSaved, setPresetSaved] = useState(false);

  const [accountVoices, setAccountVoices] = useState<ElevenLabsAccountVoice[]>([]);
  const [hasSyncedAccount, setHasSyncedAccount] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [missingVoicesRead, setMissingVoicesRead] = useState(false);

  const [isRefining, setIsRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [suggestedScript, setSuggestedScript] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState(false);

  useEffect(() => {
    const found = elevenLabsPresets.find((p) => p.slot === editingSlot);
    if (found) {
      setDraftLabel(found.label);
      setDraftVoiceId(found.voiceId);
      setDraftModelId(found.modelId);
      setDraftNotes(found.notes);
      setPresetError(null);
    }
  }, [editingSlot, elevenLabsPresets]);

  const activeVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const activeIntentionId: VoiceIntentionId = overrides.intentionId ?? 'atencion_empatica';
  const activeIntention = getIntentionById(activeIntentionId);

  const deterministicPrompt = buildConfiguredPrompt({
    voiceName: activeVoice?.name ?? 'Agente Femenina',
    region: activeVoice?.region ?? 'Buenos Aires (Rioplatense)',
    department: activeVoice?.department ?? 'Atención al Cliente',
    intentionId: activeIntentionId,
    needPreset:
      PROMPT_NEED_SCENARIOS.find((s) => s.id === promptState.needPreset)?.label ??
      promptState.needPreset,
    goal: promptState.goal,
    audienceProfile: promptState.audienceProfile,
    speechRules: promptState.speechRules,
    extraNotes: promptState.extraNotes,
  });

  const effectivePromptText = promptState.customPrompt.trim() || deterministicPrompt;

  function handleSaveCurrentPreset(e: React.FormEvent) {
    e.preventDefault();
    setPresetError(null);

    if (!draftLabel.trim()) {
      setPresetError('Ingresá un nombre identificatorio para el preset.');
      return;
    }
    if (!isValidElevenLabsVoiceId(draftVoiceId)) {
      setPresetError(
        'El Voice ID de ElevenLabs debe tener entre 8 y 64 caracteres alfanuméricos.'
      );
      return;
    }

    onSavePreset({
      slot: editingSlot,
      label: draftLabel.trim(),
      voiceId: draftVoiceId.trim(),
      modelId: draftModelId,
      notes: draftNotes.trim(),
      updatedAt: new Date().toISOString(),
    });
    setPresetSaved(true);
    window.setTimeout(() => setPresetSaved(false), 1800);
  }

  async function handleLoadAccountVoices() {
    setLoadingLibrary(true);
    setLibraryError(null);
    setMissingVoicesRead(false);
    try {
      const result = await fetchApiJson<{
        configured?: boolean;
        canListVoices?: boolean;
        missingPermission?: string | null;
        voices?: ElevenLabsAccountVoice[];
        error?: string;
      }>('/api/elevenlabs/voices');
      if (result.data?.missingPermission === 'voices_read') {
        setMissingVoicesRead(true);
        setAccountVoices([]);
        setLibraryError(
          result.error ||
            'La clave ELEVENLABS_API_KEY no tiene permiso voices_read para listar voces. Igual podés pegar manualmente un voice_id válido de tu cuenta actual o habilitar voices_read en ElevenLabs.'
        );
        return;
      }
      if (!result.ok || result.error) {
        throw new Error(result.error || 'No se pudieron consultar las voces de ElevenLabs.');
      }
      setAccountVoices(result.data?.voices ?? []);
      setHasSyncedAccount(true);
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : 'Error al conectar con la librería ElevenLabs.'
      );
    } finally {
      setLoadingLibrary(false);
    }
  }

  function handleScenarioChange(scenarioId: string) {
    const found = PROMPT_NEED_SCENARIOS.find((s) => s.id === scenarioId);
    onChangePromptState({
      ...promptState,
      needPreset: scenarioId,
      goal: found && found.defaultGoal ? found.defaultGoal : promptState.goal,
      audienceProfile:
        found && found.defaultAudience ? found.defaultAudience : promptState.audienceProfile,
      customPrompt: '',
    });
  }

  function toggleSpeechRule(ruleId: string) {
    const exists = promptState.speechRules.includes(ruleId);
    const nextRules = exists
      ? promptState.speechRules.filter((r) => r !== ruleId)
      : [...promptState.speechRules, ruleId];
    onChangePromptState({
      ...promptState,
      speechRules: nextRules,
      customPrompt: '',
    });
  }

  async function handleRefineWithAi() {
    setIsRefining(true);
    setRefineError(null);
    try {
      const result = await fetchApiJson<{
        promptDirective?: string;
        suggestedScript?: string;
        error?: string;
      }>('/api/prompts/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceId: activeVoice?.id,
          intentionId: activeIntentionId,
          needPreset:
            PROMPT_NEED_SCENARIOS.find((s) => s.id === promptState.needPreset)?.label ??
            promptState.needPreset,
          goal: promptState.goal,
          audienceProfile: promptState.audienceProfile,
          speechRules: promptState.speechRules,
          extraNotes: promptState.extraNotes,
        }),
      });
      if (!result.ok || !result.data?.promptDirective) {
        throw new Error(result.error || 'No se pudo generar la directiva con IA.');
      }
      onChangePromptState({
        ...promptState,
        customPrompt: result.data.promptDirective,
      });
      if (result.data.suggestedScript) {
        setSuggestedScript(result.data.suggestedScript);
      }
    } catch (err) {
      setRefineError(
        err instanceof Error ? err.message : 'Error al refinar el prompt según necesidad.'
      );
    } finally {
      setIsRefining(false);
    }
  }

  function handleApplyPrompt(includeScript: boolean) {
    onApplyConfiguredPrompt(
      effectivePromptText,
      includeScript && suggestedScript ? suggestedScript : undefined
    );
    setAppliedBanner(true);
    window.setTimeout(() => setAppliedBanner(false), 2000);
  }

  return (
    <div className="space-y-6">
      {/* Section 1: ElevenLabs Integration + 3 Saved Voice ID Presets */}
      <section
        aria-labelledby="elevenlabs-presets-heading"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2
              id="elevenlabs-presets-heading"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Integración ElevenLabs · 6 Presets de ID de Voz
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Enlazá Valeria, Barbie, Navy, Melisa, Cami y Carol con los Voice IDs reales de tu
              cuenta actual de ElevenLabs para usarlos en el Estudio, Llamadas y SillyTavern.
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium self-start sm:self-center whitespace-nowrap ${
              elevenlabsConfigured
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900'
            }`}
          >
            {elevenlabsConfigured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>ELEVENLABS_API_KEY activa</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Configurá ELEVENLABS_API_KEY en .env / Render</span>
              </>
            )}
          </span>
        </div>

        {/* Saved Preset Slots */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {elevenLabsPresets.map((preset) => {
            const isEditing = editingSlot === preset.slot;
            const isActive = activeSlot === preset.slot;
            const inSyncedAccount = hasSyncedAccount
              ? accountVoices.some((av) => av.voiceId === preset.voiceId)
              : null;
            const isLegacySeed = LEGACY_ELEVENLABS_SEED_IDS.has(preset.voiceId);
            return (
              <div
                key={preset.slot}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  isEditing
                    ? 'border-blue-600 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                      Preset #{preset.slot}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {preset.label}
                    </h3>
                  </div>
                  {isActive && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      Activo
                    </span>
                  )}
                </div>

                <div className="text-xs space-y-1">
                  <p className="font-mono text-slate-700 dark:text-slate-300 truncate bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800">
                    {preset.voiceId || 'Sin Voice ID'}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 truncate">
                    Modelo: <span className="font-mono">{preset.modelId}</span>
                  </p>
                  {inSyncedAccount === true ? (
                    <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Disponible en cuenta actual
                    </p>
                  ) : inSyncedAccount === false ? (
                    <p className="text-red-700 dark:text-red-400 font-medium">
                      No figura en cuenta actual · reasignar ID
                    </p>
                  ) : isLegacySeed ? (
                    <p className="text-amber-700 dark:text-amber-400">
                      ID semilla previo · verificar o reasignar
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingSlot(preset.slot)}
                    className="flex-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectActiveSlot(preset.slot);
                      onActivateElevenLabsInStudio(preset.slot);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    <span>Usar en Estudio</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Preset Editor Form + Optional Account Voice Picker */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
          <form
            onSubmit={handleSaveCurrentPreset}
            className="lg:col-span-7 space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/40 dark:bg-slate-950/40"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Editar Preset #{editingSlot}
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Sincronizado con servidor y navegador
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="preset-label"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nombre del Preset
                </label>
                <input
                  id="preset-label"
                  type="text"
                  value={draftLabel}
                  onChange={(e) => setDraftLabel(e.target.value)}
                  placeholder="Ej: Preset 1 · Atención AR"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="preset-model"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Modelo ElevenLabs
                </label>
                <select
                  id="preset-model"
                  value={draftModelId}
                  onChange={(e) => setDraftModelId(e.target.value as ElevenLabsModelId)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  <option value="eleven_multilingual_v2">eleven_multilingual_v2 (Máxima fidelidad)</option>
                  <option value="eleven_flash_v2_5">eleven_flash_v2_5 (Ultra baja latencia)</option>
                  <option value="eleven_turbo_v2_5">eleven_turbo_v2_5 (Balanceado)</option>
                  <option value="eleven_v4">eleven_v4 (Narrativa y tags expresivos v4)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="preset-voice-id"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Voice ID de ElevenLabs
              </label>
              <input
                id="preset-voice-id"
                type="text"
                value={draftVoiceId}
                onChange={(e) => setDraftVoiceId(e.target.value)}
                placeholder="Pegá el voice_id real desde tu cuenta de ElevenLabs"
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="preset-notes"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Notas de Uso
              </label>
              <input
                id="preset-notes"
                type="text"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Ej: Clon femenino para retención y reclamos"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {presetError && (
              <p className="text-xs text-red-700 dark:text-red-400">{presetError}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
              >
                {presetSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Preset #{editingSlot} Guardado</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Guardar Preset #{editingSlot}</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Optional Library Sync from Server ElevenLabs Account */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Voces de tu Cuenta ElevenLabs
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Importá un ID directo al Preset #{editingSlot}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadAccountVoices}
                disabled={loadingLibrary || !elevenlabsConfigured}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {loadingLibrary ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Sincronizar</span>
              </button>
            </div>

            {libraryError && (
              <div
                className={`p-2.5 rounded-lg text-xs border ${
                  missingVoicesRead
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                }`}
              >
                {libraryError}
              </div>
            )}

            {!elevenlabsConfigured ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-2">
                Cargá <span className="font-mono">ELEVENLABS_API_KEY</span> en tu archivo{' '}
                <span className="font-mono">.env</span> o en Environment de Render para listar tus
                voces y generar audio MP3 desde el servidor.
              </p>
            ) : accountVoices.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2">
                {hasSyncedAccount
                  ? 'La cuenta respondió sin voces disponibles.'
                  : 'Presioná Sincronizar para traer los voice_id reales disponibles en tu cuenta actual de ElevenLabs.'}
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg">
                {accountVoices.map((v) => (
                  <div
                    key={v.voiceId}
                    className="p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {v.name}
                      </p>
                      <p className="font-mono text-slate-500 dark:text-slate-400 truncate">
                        {v.voiceId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftVoiceId(v.voiceId);
                        const roleBase = draftLabel.split('·')[0]?.trim();
                        setDraftLabel(
                          roleBase ? `${roleBase} · ${v.name}` : `Preset ${editingSlot} · ${v.name}`
                        );
                      }}
                      className="px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium hover:bg-blue-100 dark:hover:bg-blue-900/60 shrink-0"
                    >
                      Cargar ID
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Tipos de Intencionalidad de Voz */}
      <section
        aria-labelledby="intentions-heading"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2
            id="intentions-heading"
            className="text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            Tipos de Intencionalidad de Voz
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Definí la intención comunicativa de la llamada; ajusta automáticamente la prosodia y los
            parámetros de expresividad.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {VOICE_INTENTIONS.map((item) => {
            const isSelected = activeIntentionId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectIntention(item.id)}
                className={`text-left p-4 rounded-xl border transition-colors space-y-1.5 ${
                  isSelected
                    ? 'bg-blue-50/50 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500'
                    : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                  <span className="text-xs font-medium text-blue-700 dark:text-blue-400 shrink-0">
                    {item.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 3: Configurador de Prompt según Necesidad */}
      <section
        aria-labelledby="prompt-config-heading"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2
              id="prompt-config-heading"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Configurador de Prompt según Necesidad</span>
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Construí una directiva a medida combinando escenario, objetivo, perfil del cliente e
              intencionalidad ({activeIntention.label}).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 space-y-4">
            <div>
              <label
                htmlFor="need-scenario-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Necesidad / Escenario de Call Center
              </label>
              <select
                id="need-scenario-select"
                value={promptState.needPreset}
                onChange={(e) => handleScenarioChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                {PROMPT_NEED_SCENARIOS.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="need-goal-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Objetivo de la Llamada
              </label>
              <textarea
                id="need-goal-input"
                rows={2}
                value={promptState.goal}
                onChange={(e) =>
                  onChangePromptState({
                    ...promptState,
                    goal: e.target.value,
                    customPrompt: '',
                  })
                }
                placeholder="Ej: Contener un reclamo por débito duplicado y validar identidad..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="need-audience-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Perfil del Cliente / Contexto
              </label>
              <input
                id="need-audience-input"
                type="text"
                value={promptState.audienceProfile}
                onChange={(e) =>
                  onChangePromptState({
                    ...promptState,
                    audienceProfile: e.target.value,
                    customPrompt: '',
                  })
                }
                placeholder="Ej: Cliente apurado o adulto mayor"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Reglas de Locución y Pronunciación
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PROMPT_SPEECH_RULES.map((rule) => {
                  const checked = promptState.speechRules.includes(rule.id);
                  return (
                    <label
                      key={rule.id}
                      className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSpeechRule(rule.id)}
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                      <span>{rule.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="need-extra-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Notas Adicionales (Marcas, horarios, restricciones)
              </label>
              <input
                id="need-extra-input"
                type="text"
                value={promptState.extraNotes}
                onChange={(e) =>
                  onChangePromptState({
                    ...promptState,
                    extraNotes: e.target.value,
                    customPrompt: '',
                  })
                }
                placeholder="Ej: Pronunciar 'VozSur' claro y no prometer devolución en efectivo"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="configured-prompt-output"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Prompt Resultante (Directiva de Voz)
                </label>
                {promptState.customPrompt && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangePromptState({
                        ...promptState,
                        customPrompt: '',
                      })
                    }
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Restaurar automático
                  </button>
                )}
              </div>
              <textarea
                id="configured-prompt-output"
                rows={6}
                value={effectivePromptText}
                onChange={(e) =>
                  onChangePromptState({
                    ...promptState,
                    customPrompt: e.target.value,
                  })
                }
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs leading-relaxed text-slate-800 dark:text-slate-200 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {suggestedScript && (
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1.5">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Guion Sugerido por IA para esta Necesidad
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {suggestedScript}
                </p>
              </div>
            )}

            {refineError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
                {refineError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleRefineWithAi}
                disabled={isRefining}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors"
              >
                {isRefining ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                )}
                <span>{isRefining ? 'Optimizando...' : 'Optimizar Prompt con IA'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleApplyPrompt(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
              >
                {appliedBanner ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Aplicado al Estudio</span>
                  </>
                ) : (
                  <span>Aplicar Prompt al Estudio</span>
                )}
              </button>

              {suggestedScript && (
                <button
                  type="button"
                  onClick={() => handleApplyPrompt(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors"
                >
                  <span>Aplicar Prompt + Guion</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
