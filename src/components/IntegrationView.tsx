import { useState } from 'react';
import { Check, Copy, Download, Loader2, Play, Terminal } from 'lucide-react';
import type {
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeneratedClip,
  ProsodyOverrides,
  TtsEngine,
  VoiceProfile,
} from '../types/voice';
import {
  buildCurlSnippet,
  buildExportConfigFilename,
  buildExportConfigPayload,
  buildNodeSnippet,
  buildStyleDirective,
  getIntentionById,
} from '../utils/voiceLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { AudioPlayerBar } from './AudioPlayerBar';

interface IntegrationViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  scriptText: string;
  overrides: ProsodyOverrides;
  onClipGenerated: (clip: GeneratedClip) => void;
  engine: TtsEngine;
  activePreset: ElevenLabsVoicePreset;
  elevenLabsSettings: ElevenLabsVoiceSettings;
}

export function IntegrationView({
  voices,
  selectedVoiceId,
  scriptText,
  overrides,
  onClipGenerated,
  engine,
  activePreset,
  elevenLabsSettings,
}: IntegrationViewProps) {
  const [tab, setTab] = useState<'curl' | 'node' | 'sip' | 'sillytavern'>('sillytavern');
  const [copied, setCopied] = useState(false);
  const [exported, setExported] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResponseJson, setTestResponseJson] = useState<string | null>(null);
  const [testClip, setTestClip] = useState<GeneratedClip | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const activeVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const chatterboxTargetVoice =
    voices.find((v) => v.id === selectedVoiceId && v.category === 'cloned_test' && Boolean(v.sampleAudioUrl)) ??
    voices.find((v) => v.category === 'cloned_test' && Boolean(v.sampleAudioUrl)) ??
    activeVoice;
  const activeChatterboxSettings = chatterboxTargetVoice?.chatterboxSettings ?? {
    exaggeration: 0.62,
    cfgWeight: 0.5,
    temperature: 0.72,
    language: 'es' as const,
  };
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const sampleText =
    scriptText.trim() ||
    'Hola, gracias por comunicarte con Atención al Cliente. ¿Me confirmás tu DNI?';

  const curlCode =
    engine === 'elevenlabs'
      ? `curl -X POST "${origin}/api/tts/elevenlabs" \\
  -H "Content-Type: application/json" \\
  -d '{
    "voiceId": "${activePreset.voiceId}",
    "voiceLabel": "${activePreset.label}",
    "modelId": "${activePreset.modelId}",
    "text": ${JSON.stringify(sampleText.slice(0, 180))},
    "voiceSettings": ${JSON.stringify(elevenLabsSettings)}
  }'`
      : engine === 'chatterbox'
        ? `curl -X POST "${origin}/api/tts/chatterbox" \\
  -H "Content-Type: application/json" \\
  -d '{
    "voiceId": "${chatterboxTargetVoice?.id ?? 'clone-wav'}",
    "text": ${JSON.stringify(sampleText.slice(0, 180))},
    "emotion": "${chatterboxTargetVoice?.emotion ?? 'empatica'}",
    "mood": "${chatterboxTargetVoice?.mood ?? 'equilibrado'}",
    "personalityArchetype": "${chatterboxTargetVoice?.personalityArchetype ?? 'empatica_contenedora'}",
    "contextScenario": "${chatterboxTargetVoice?.contextScenario ?? 'atencion_reclamos'}",
    "chatterboxSettings": ${JSON.stringify(activeChatterboxSettings)}
  }'`
        : buildCurlSnippet({
            origin,
            voiceId: activeVoice?.id ?? 'valentina-ar',
            text: sampleText,
            pace: overrides.pace,
            warmth: overrides.warmth,
            environment: overrides.environment,
          });

  const nodeCode =
    engine === 'elevenlabs'
      ? `const response = await fetch("${origin}/api/tts/elevenlabs", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    voiceId: "${activePreset.voiceId}",
    voiceLabel: "${activePreset.label}",
    modelId: "${activePreset.modelId}",
    text: ${JSON.stringify(sampleText.slice(0, 180))},
    voiceSettings: ${JSON.stringify(elevenLabsSettings)}
  })
});

const { clip } = await response.json();
console.log("Audio MP3 listo:", clip.audioUrl, clip.durationSec);`
      : engine === 'chatterbox'
        ? `const response = await fetch("${origin}/api/tts/chatterbox", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    voiceId: "${chatterboxTargetVoice?.id ?? 'clone-wav'}",
    text: ${JSON.stringify(sampleText.slice(0, 180))},
    emotion: "${chatterboxTargetVoice?.emotion ?? 'empatica'}",
    mood: "${chatterboxTargetVoice?.mood ?? 'equilibrado'}",
    chatterboxSettings: ${JSON.stringify(activeChatterboxSettings)}
  })
});

const { clip } = await response.json();
console.log("Audio Chatterbox WAV listo:", clip.audioUrl, clip.durationSec);`
        : buildNodeSnippet({
            origin,
            voiceId: activeVoice?.id ?? 'valentina-ar',
            text: sampleText,
            pace: overrides.pace,
            warmth: overrides.warmth,
            environment: overrides.environment,
          });

  const sipCode =
    engine === 'chatterbox'
      ? `// Ejemplo de flujo Asterisk / Twilio ARI -> VozSur Studio (Chatterbox Clone)
POST ${origin}/api/tts/chatterbox
Content-Type: application/json

{
  "voiceId": "${chatterboxTargetVoice?.id ?? 'clone-wav'}",
  "text": ${JSON.stringify(sampleText.slice(0, 140))},
  "chatterboxSettings": ${JSON.stringify(activeChatterboxSettings)}
}

// Respuesta: { "clip": { "audioUrl": "/api/clips/clip-xxx.wav", "durationSec": 4.2, "latencyMs": 1450 } }`
      : `// Ejemplo de flujo Asterisk / Twilio ARI -> VozSur Studio
// 1. Solicitar audio para el turno de conversación
POST ${origin}${engine === 'elevenlabs' ? '/api/tts/elevenlabs' : '/api/tts/single'}
Content-Type: application/json

{
  "voiceId": "${engine === 'elevenlabs' ? activePreset.voiceId : activeVoice?.id ?? 'valentina-ar'}",
  "text": ${JSON.stringify(sampleText.slice(0, 140))},
  "overrides": {
    "pace": "${overrides.pace}",
    "warmth": "${overrides.warmth}",
    "environment": "telefonia_sip"
  }
}

// 2. Respuesta: { "clip": { "audioUrl": "/api/clips/clip-xxx.${engine === 'elevenlabs' ? 'mp3' : 'wav'}", "durationSec": 4.2, "latencyMs": 820 } }
// 3. Reproducir o transcodificar audio a G.711 u-law / PCM 8kHz en el canal SIP.`;

  const sillyTavernCode = `# Configuración en SillyTavern (Celular / PC)
# Ir a: Extensions -> TTS -> Select TTS Provider: "OpenAI" (o "OpenAI Compatible")

Provider Endpoint (URL):
${origin}/v1/audio/speech

API Key / TTS_API_KEY (Bearer Token; obligatorio solo si definiste VOZSUR_API_TOKEN en Render):
<TU_VOZSUR_API_TOKEN>

Model:
${engine === 'elevenlabs' ? activePreset.modelId : engine === 'chatterbox' ? 'chatterbox' : 'tts-1'}

Voice Map (pegá estas líneas en el cuadro "Voice Map" de SillyTavern):
Valeria: valeria
Barbie: barbie
Navy: navy
Melisa: melisa
Cami: cami
Carol: carol
Julieta: julieta-misiones
Valentina: valentina-ar
Default: ${engine === 'elevenlabs' ? 'valeria' : engine === 'chatterbox' ? (chatterboxTargetVoice?.id ?? 'valentina-ar') : activeVoice?.id ?? 'valentina-ar'}`;

  const currentSnippet =
    tab === 'sillytavern'
      ? sillyTavernCode
      : tab === 'curl'
        ? curlCode
        : tab === 'node'
          ? nodeCode
          : sipCode;
  const stylePreview = activeVoice ? buildStyleDirective(activeVoice, overrides) : '';
  const activeIntention = getIntentionById(overrides.intentionId);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(currentSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  function handleExportConfig() {
    if (!activeVoice) return;
    const payload = buildExportConfigPayload({
      voice: engine === 'chatterbox' ? chatterboxTargetVoice ?? activeVoice : activeVoice,
      scriptText: sampleText,
      overrides,
      endpointOrigin: origin,
      engine,
      elevenLabsPreset: activePreset,
      elevenLabsSettings,
    });
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildExportConfigFilename(
      engine === 'elevenlabs'
        ? activePreset.voiceId
        : engine === 'chatterbox'
          ? (chatterboxTargetVoice?.id ?? activeVoice.id)
          : activeVoice.id,
      payload.exportedAt
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(true);
    window.setTimeout(() => setExported(false), 1800);
  }

  async function handleLiveEndpointTest() {
    const targetVoice = engine === 'chatterbox' ? chatterboxTargetVoice : activeVoice;
    if (!targetVoice) return;
    setIsTesting(true);
    setTestError(null);
    setTestResponseJson(null);

    try {
      const endpoint =
        engine === 'elevenlabs'
          ? '/api/tts/elevenlabs'
          : engine === 'chatterbox'
            ? '/api/tts/chatterbox'
            : '/api/tts/single';
      const bodyPayload =
        engine === 'elevenlabs'
          ? {
              voiceId: activePreset.voiceId,
              voiceLabel: activePreset.label,
              modelId: activePreset.modelId,
              text: sampleText.slice(0, 260),
              title: `API Test · ${activePreset.label}`,
              voiceSettings: elevenLabsSettings,
            }
          : engine === 'chatterbox'
            ? {
                voiceId: targetVoice.id,
                text: sampleText.slice(0, 260),
                title: `API Test Chatterbox · ${targetVoice.name}`,
                emotion: targetVoice.emotion ?? 'empatica',
                mood: targetVoice.mood ?? 'equilibrado',
                personalityArchetype: targetVoice.personalityArchetype ?? 'empatica_contenedora',
                contextScenario: targetVoice.contextScenario ?? 'atencion_reclamos',
                chatterboxSettings: activeChatterboxSettings,
              }
            : {
                voiceId: targetVoice.id,
                text: sampleText.slice(0, 260),
                title: `API Test · ${targetVoice.name}`,
                overrides,
              };

      const result = await fetchApiJson<{
        clip?: GeneratedClip;
        styleDirective?: string;
        error?: string;
      }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      setTestResponseJson(
        JSON.stringify(result.data ?? { error: result.error, status: result.status }, null, 2)
      );
      if (!result.ok || !result.data?.clip) {
        throw new Error(result.error || 'Error en la llamada al endpoint.');
      }
      setTestClip(result.data.clip);
      onClipGenerated(result.data.clip);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Fallo en la prueba del endpoint.');
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Snippets & Endpoints */}
        <section
          aria-labelledby="integration-heading"
          className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 id="integration-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Integración REST para Call Center &amp; IVR
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Conectá tus flujos de telefonía, bots o pipelines de QA con la voz activa (
                {engine === 'chatterbox' ? chatterboxTargetVoice?.name : activeVoice?.name}).
              </p>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start shrink-0">
              {[
                { id: 'sillytavern', label: 'SillyTavern' },
                { id: 'curl', label: 'cURL' },
                { id: 'node', label: 'Node.js' },
                { id: 'sip', label: 'SIP / Twilio' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as 'curl' | 'node' | 'sip' | 'sillytavern')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tab === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative rounded-xl bg-slate-900 dark:bg-slate-950 border border-slate-800 text-slate-100 p-4 font-mono text-xs overflow-x-auto">
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copiar snippet de integración"
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-sans transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>
            <pre className="pr-24 leading-relaxed whitespace-pre-wrap break-words">
              <code>{currentSnippet}</code>
            </pre>
          </div>

          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Endpoints Disponibles
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/tts/single
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Síntesis IVR / voz argentina o clonada
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/tts/dialogue
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Simulación dual Agente + Cliente
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/voices/clone
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Registro de muestra .wav + personalidad/emoción para Chatterbox
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/tts/chatterbox
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Clonación zero-shot con Chatterbox desde muestra .wav
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/tts/elevenlabs
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Síntesis MP3 con Preset ElevenLabs y Voice Settings
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /v1/audio/speech
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Endpoint OpenAI-compatible para SillyTavern (audio binario directo)
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  POST /api/qa/batch
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Suite de evaluación automática por lote
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Right 5 cols: Live API Inspector */}
        <section
          aria-labelledby="inspector-heading"
          className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 id="inspector-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Inspector de Payload en Vivo
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Probá la respuesta real del servidor con la configuración seleccionada.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Motor activo</span>
              <span className="font-mono text-slate-900 dark:text-slate-100">
                {engine === 'elevenlabs'
                  ? `ElevenLabs (${activePreset.modelId})`
                  : engine === 'chatterbox'
                    ? `Chatterbox (${activeChatterboxSettings.language})`
                    : 'Gemini TTS'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">voiceId</span>
              <span className="font-mono text-slate-900 dark:text-slate-100">
                {engine === 'elevenlabs'
                  ? activePreset.voiceId
                  : engine === 'chatterbox'
                    ? chatterboxTargetVoice?.id
                    : activeVoice?.id}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Intencionalidad</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {activeIntention.label}
              </span>
            </div>
            <div className="py-1.5 space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">
                Directiva / Prompt Activo
              </span>
              <p className="font-mono text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 leading-relaxed max-h-36 overflow-y-auto">
                {stylePreview}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleLiveEndpointTest}
              disabled={isTesting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {isTesting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    Ejecutando POST{' '}
                    {engine === 'elevenlabs'
                      ? '/api/tts/elevenlabs'
                      : engine === 'chatterbox'
                        ? '/api/tts/chatterbox'
                        : '/api/tts/single'}
                    ...
                  </span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Probar Endpoint en Vivo</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportConfig}
              disabled={!activeVoice}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-60 transition-colors"
            >
              {exported ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Configuración Exportada</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Exportar Configuración</span>
                </>
              )}
            </button>
          </div>

          {testError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
              {testError}
            </div>
          )}

          {testResponseJson && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Terminal className="w-3.5 h-3.5" />
                <span>Respuesta JSON</span>
              </div>
              <pre className="p-3 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-800 text-slate-100 font-mono text-xs overflow-x-auto max-h-56">
                <code>{testResponseJson}</code>
              </pre>
            </div>
          )}

          {testClip && (
            <AudioPlayerBar
              src={testClip.audioUrl}
              title={testClip.title}
              subtitle={testClip.voiceName}
              durationSec={testClip.durationSec}
              latencyMs={testClip.latencyMs}
            />
          )}
        </section>
      </div>
    </div>
  );
}
