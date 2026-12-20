import { useEffect, useState } from 'react';
import {
  AudioLines,
  CheckSquare,
  Code2,
  Gift,
  Menu,
  Mic2,
  Moon,
  PhoneCall,
  Plus,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import {
  BASE_ARGENTINE_VOICES,
  CALL_CENTER_TEMPLATES,
  INITIAL_CLONED_TEST_VOICES,
  VOICE_INTENTIONS,
} from './data/catalog';
import type {
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeneratedClip,
  PromptConfiguratorState,
  ProsodyOverrides,
  TtsEngine,
  VoiceIntentionId,
  VoiceProfile,
} from './types/voice';
import {
  applyThemeToDocument,
  persistTheme,
  resolveInitialTheme,
  type ThemeMode,
} from './utils/theme';
import {
  loadActiveElevenLabsSlot,
  loadElevenLabsPresets,
  loadPromptConfiguratorState,
  saveActiveElevenLabsSlot,
  saveElevenLabsPresets,
  savePromptConfiguratorState,
} from './utils/presetsStorage';
import { getIntentionById } from './utils/voiceLogic';
import { StudioView } from './components/StudioView';
import { CloningLabView } from './components/CloningLabView';
import { QaBatchView } from './components/QaBatchView';
import { IntegrationView } from './components/IntegrationView';
import { PromptsAndElevenLabsView } from './components/PromptsAndElevenLabsView';
import { DeliveryCallView } from './components/DeliveryCallView';
import { HolidayGreetingView } from './components/HolidayGreetingView';
import { VoiceAvatar } from './components/VoiceAvatar';

type ActiveTab = 'studio' | 'calls' | 'greetings' | 'cloning' | 'prompts' | 'qa' | 'integration';

interface AppProps {
  initialTheme?: ThemeMode;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  breadcrumb: string;
  icon: typeof AudioLines;
}> = [
  { id: 'studio', label: 'Estudio de Voz', breadcrumb: 'Estudio de Voz', icon: AudioLines },
  {
    id: 'calls',
    label: 'Módulo de Llamadas',
    breadcrumb: 'Simulador de Llamadas · Delivery',
    icon: PhoneCall,
  },
  {
    id: 'greetings',
    label: 'Saludo Fiestas',
    breadcrumb: 'Saludo de Fiestas · Navidad y Año Nuevo',
    icon: Gift,
  },
  { id: 'cloning', label: 'Clonación de Voz', breadcrumb: 'Clonación de Voz', icon: Mic2 },
  {
    id: 'prompts',
    label: 'Prompts & ElevenLabs',
    breadcrumb: 'Prompts y Presets ElevenLabs',
    icon: SlidersHorizontal,
  },
  { id: 'qa', label: 'Pruebas QA & Lote', breadcrumb: 'Pruebas QA y Lote', icon: CheckSquare },
  { id: 'integration', label: 'Integración API', breadcrumb: 'Integración API', icon: Code2 },
];

export default function App({ initialTheme }: AppProps) {
  const [theme, setTheme] = useState<ThemeMode>(
    () =>
      initialTheme ??
      resolveInitialTheme(
        typeof window !== 'undefined' ? window.localStorage : null,
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
      )
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [voices, setVoices] = useState<VoiceProfile[]>([
    ...BASE_ARGENTINE_VOICES,
    ...INITIAL_CLONED_TEST_VOICES,
  ]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(BASE_ARGENTINE_VOICES[0].id);
  const [clips, setClips] = useState<GeneratedClip[]>([]);

  const [scriptText, setScriptText] = useState<string>(CALL_CENTER_TEMPLATES[0].text);
  const [overrides, setOverrides] = useState<ProsodyOverrides>({
    pace: 'natural',
    warmth: 'equilibrada',
    environment: 'telefonia_sip',
    customDirection: '',
    intentionId: 'atencion_empatica',
  });

  const [engine, setEngine] = useState<TtsEngine>('gemini');
  const [elevenlabsConfigured, setElevenlabsConfigured] = useState(false);
  const [chatterboxConfigured, setChatterboxConfigured] = useState(false);
  const [chatterboxBackend, setChatterboxBackend] = useState<
    'self_hosted' | 'replicate' | 'unconfigured'
  >('unconfigured');
  const [elevenLabsPresets, setElevenLabsPresets] = useState<ElevenLabsVoicePreset[]>(() =>
    loadElevenLabsPresets(typeof window !== 'undefined' ? window.localStorage : null)
  );
  const [activeElevenLabsSlot, setActiveElevenLabsSlot] = useState<ElevenLabsPresetSlot>(() =>
    loadActiveElevenLabsSlot(typeof window !== 'undefined' ? window.localStorage : null)
  );
  const [elevenLabsSettings, setElevenLabsSettings] = useState<ElevenLabsVoiceSettings>(
    () => ({ ...VOICE_INTENTIONS[0].elevenLabsDefaults })
  );
  const [promptState, setPromptState] = useState<PromptConfiguratorState>(() =>
    loadPromptConfiguratorState(typeof window !== 'undefined' ? window.localStorage : null)
  );

  useEffect(() => {
    applyThemeToDocument(theme);
    persistTheme(theme, typeof window !== 'undefined' ? window.localStorage : null);
  }, [theme]);

  async function refreshVoicesAndClips() {
    try {
      const [voicesRes, clipsRes, healthRes, presetsRes] = await Promise.all([
        fetch('/api/voices'),
        fetch('/api/clips'),
        fetch('/api/health'),
        fetch('/api/elevenlabs/presets'),
      ]);
      if (voicesRes.ok) {
        const vData = (await voicesRes.json()) as { voices?: VoiceProfile[] };
        if (Array.isArray(vData.voices) && vData.voices.length > 0) {
          setVoices(vData.voices);
        }
      }
      if (clipsRes.ok) {
        const cData = (await clipsRes.json()) as { clips?: GeneratedClip[] };
        if (Array.isArray(cData.clips)) {
          setClips(cData.clips);
        }
      }
      if (healthRes.ok) {
        const hData = (await healthRes.json()) as {
          elevenlabsConfigured?: boolean;
          chatterboxConfigured?: boolean;
          chatterboxBackend?: 'self_hosted' | 'replicate' | 'unconfigured';
        };
        setElevenlabsConfigured(Boolean(hData.elevenlabsConfigured));
        setChatterboxConfigured(Boolean(hData.chatterboxConfigured));
        setChatterboxBackend(hData.chatterboxBackend ?? 'unconfigured');
      }
      if (presetsRes.ok) {
        const pData = (await presetsRes.json()) as { presets?: ElevenLabsVoicePreset[] };
        if (Array.isArray(pData.presets) && pData.presets.length > 0) {
          const synced = saveElevenLabsPresets(
            pData.presets,
            typeof window !== 'undefined' ? window.localStorage : null
          );
          setElevenLabsPresets(synced);
        }
      }
    } catch {
      // Keep fallback seed catalog if offline during initial mount
    }
  }

  useEffect(() => {
    refreshVoicesAndClips();
  }, []);

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const activePreset =
    elevenLabsPresets.find((p) => p.slot === activeElevenLabsSlot) ?? elevenLabsPresets[0];
  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  function handleSelectIntention(id: VoiceIntentionId) {
    const intention = getIntentionById(id);
    setOverrides((prev) => ({
      ...prev,
      intentionId: id,
      pace: intention.recommendedPace,
      warmth: intention.recommendedWarmth,
    }));
    setElevenLabsSettings({ ...intention.elevenLabsDefaults });
  }

  function handleSelectElevenLabsSlot(slot: ElevenLabsPresetSlot) {
    setActiveElevenLabsSlot(slot);
    saveActiveElevenLabsSlot(slot, typeof window !== 'undefined' ? window.localStorage : null);
  }

  async function handleSaveElevenLabsPreset(updated: ElevenLabsVoicePreset) {
    let nextPresets: ElevenLabsVoicePreset[] = [];
    setElevenLabsPresets((prev) => {
      nextPresets = saveElevenLabsPresets(
        prev.map((p) => (p.slot === updated.slot ? updated : p)),
        typeof window !== 'undefined' ? window.localStorage : null
      );
      return nextPresets;
    });

    try {
      const res = await fetch('/api/elevenlabs/presets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot: updated.slot,
          label: updated.label,
          voiceId: updated.voiceId,
          modelId: updated.modelId,
          notes: updated.notes,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { presets?: ElevenLabsVoicePreset[] };
        if (Array.isArray(data.presets) && data.presets.length > 0) {
          const synced = saveElevenLabsPresets(
            data.presets,
            typeof window !== 'undefined' ? window.localStorage : null
          );
          setElevenLabsPresets(synced);
        }
      }
    } catch {
      // LocalStorage backup already updated
    }
  }

  function handleChangePromptState(next: PromptConfiguratorState) {
    setPromptState(next);
    savePromptConfiguratorState(next, typeof window !== 'undefined' ? window.localStorage : null);
  }

  function handleApplyConfiguredPrompt(prompt: string, suggestedScript?: string) {
    setOverrides((prev) => ({
      ...prev,
      configuredPrompt: prompt,
    }));
    if (suggestedScript && suggestedScript.trim()) {
      setScriptText(suggestedScript.trim());
    }
  }

  function handleSelectTab(tab: ActiveTab) {
    setActiveTab(tab);
    setMobileNavOpen(false);
  }

  function handleVoiceCreated(voice: VoiceProfile) {
    setVoices((prev) => {
      const exists = prev.some((v) => v.id === voice.id);
      return exists ? prev : [...prev, voice];
    });
    setSelectedVoiceId(voice.id);
  }

  function handleVoiceDeleted(id: string) {
    setVoices((prev) => {
      const next = prev.filter((v) => v.id !== id);
      if (selectedVoiceId === id && next.length > 0) {
        setSelectedVoiceId(next[0].id);
      }
      return next;
    });
  }

  function handleClipGenerated(clip: GeneratedClip) {
    setClips((prev) => [clip, ...prev.filter((c) => c.id !== clip.id)]);
  }

  function handleDeleteClip(id: string) {
    setClips((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors duration-150">
      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 dark:bg-black/70 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Workspace Left Sidebar */}
      <aside
        aria-label="Navegación principal"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 shrink-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-6">
          <div className="flex items-center justify-between">
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              VozSur Studio
            </span>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Cerrar menú"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="space-y-1" aria-label="Secciones del estudio">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer: Theme Selector + Active Voice Summary */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              Apariencia
            </span>
            <div
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="group"
              aria-label="Selector de tema"
            >
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  theme === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Claro</span>
              </button>
              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  theme === 'dark'
                    ? 'bg-slate-900 text-slate-100 shadow-xs border border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Oscuro</span>
              </button>
            </div>
          </div>

          {selectedVoice && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Voz Activa</p>
              <div className="flex items-center gap-2.5 min-w-0">
                <VoiceAvatar
                  name={selectedVoice.name}
                  avatarUrl={selectedVoice.avatarUrl}
                  isCloned={selectedVoice.category === 'cloned_test'}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selectedVoice.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {selectedVoice.department}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left + 1 Primary Action on right */}
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menú de navegación"
              className="p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
                Call Center AR
              </span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSelectTab('cloning')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva Voz Clonada</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'studio' && (
            <StudioView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={setSelectedVoiceId}
              scriptText={scriptText}
              onChangeScriptText={setScriptText}
              overrides={overrides}
              onChangeOverrides={setOverrides}
              onClipGenerated={handleClipGenerated}
              onOpenCloningTab={() => handleSelectTab('cloning')}
              engine={engine}
              onChangeEngine={setEngine}
              elevenLabsPresets={elevenLabsPresets}
              activeElevenLabsSlot={activeElevenLabsSlot}
              onSelectElevenLabsSlot={handleSelectElevenLabsSlot}
              elevenLabsSettings={elevenLabsSettings}
              onChangeElevenLabsSettings={setElevenLabsSettings}
              elevenlabsConfigured={elevenlabsConfigured}
              chatterboxConfigured={chatterboxConfigured}
              chatterboxBackend={chatterboxBackend}
              onSelectIntention={handleSelectIntention}
              onOpenPromptsTab={() => handleSelectTab('prompts')}
            />
          )}

          {activeTab === 'calls' && (
            <DeliveryCallView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={setSelectedVoiceId}
              engine={engine}
              onChangeEngine={setEngine}
              activePreset={activePreset}
              elevenLabsPresets={elevenLabsPresets}
              activeElevenLabsSlot={activeElevenLabsSlot}
              onSelectElevenLabsSlot={handleSelectElevenLabsSlot}
              elevenLabsSettings={elevenLabsSettings}
              overrides={overrides}
              onClipGenerated={handleClipGenerated}
              elevenlabsConfigured={elevenlabsConfigured}
              chatterboxConfigured={chatterboxConfigured}
            />
          )}

          {activeTab === 'greetings' && (
            <HolidayGreetingView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={setSelectedVoiceId}
              engine={engine}
              onChangeEngine={setEngine}
              elevenLabsPresets={elevenLabsPresets}
              activeElevenLabsSlot={activeElevenLabsSlot}
              onSelectElevenLabsSlot={handleSelectElevenLabsSlot}
              elevenLabsSettings={elevenLabsSettings}
              overrides={overrides}
              elevenlabsConfigured={elevenlabsConfigured}
              chatterboxConfigured={chatterboxConfigured}
              onClipGenerated={handleClipGenerated}
              onOpenPromptsTab={() => handleSelectTab('prompts')}
            />
          )}

          {activeTab === 'cloning' && (
            <CloningLabView
              voices={voices}
              chatterboxConfigured={chatterboxConfigured}
              chatterboxBackend={chatterboxBackend}
              onVoiceCreated={handleVoiceCreated}
              onVoiceDeleted={handleVoiceDeleted}
              onTestInStudio={(voiceId) => {
                setSelectedVoiceId(voiceId);
                setEngine('chatterbox');
                handleSelectTab('studio');
              }}
            />
          )}

          {activeTab === 'prompts' && (
            <PromptsAndElevenLabsView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              overrides={overrides}
              onSelectIntention={handleSelectIntention}
              elevenLabsPresets={elevenLabsPresets}
              activeSlot={activeElevenLabsSlot}
              onSelectActiveSlot={handleSelectElevenLabsSlot}
              onSavePreset={handleSaveElevenLabsPreset}
              elevenlabsConfigured={elevenlabsConfigured}
              promptState={promptState}
              onChangePromptState={handleChangePromptState}
              onApplyConfiguredPrompt={handleApplyConfiguredPrompt}
              onActivateElevenLabsInStudio={(slot) => {
                handleSelectElevenLabsSlot(slot);
                setEngine('elevenlabs');
                handleSelectTab('studio');
              }}
            />
          )}

          {activeTab === 'qa' && (
            <QaBatchView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              overrides={overrides}
              clips={clips}
              onBatchCompleted={refreshVoicesAndClips}
              onDeleteClip={handleDeleteClip}
            />
          )}

          {activeTab === 'integration' && (
            <IntegrationView
              voices={voices}
              selectedVoiceId={selectedVoiceId}
              scriptText={scriptText}
              overrides={overrides}
              onClipGenerated={handleClipGenerated}
              engine={engine}
              activePreset={activePreset}
              elevenLabsSettings={elevenLabsSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}
