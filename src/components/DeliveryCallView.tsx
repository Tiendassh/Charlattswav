import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Download,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CHATTERBOX_EMOTIONS, CHATTERBOX_MOODS } from '../data/catalog';
import { DELIVERY_CALL_SCENARIOS } from '../data/deliveryScenarios';
import type {
  CallStatus,
  CallTurn,
  ChatterboxEmotionId,
  ChatterboxMoodId,
  DeliveryScenarioId,
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeneratedClip,
  ProsodyOverrides,
  TtsEngine,
  VoiceProfile,
} from '../types/voice';
import {
  buildCallReportPayload,
  evaluateCallChecklist,
  formatCallTimer,
  generateOperatorCallReply,
} from '../utils/deliveryCallLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { computeChatterboxSettingsFromProfile } from '../utils/voiceLogic';
import { LiveElevenLabsAgentPanel } from './LiveElevenLabsAgentPanel';

type DeliveryCallMode = 'live_agent' | 'simulator';

interface DeliveryCallViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  onSelectVoice: (id: string) => void;
  engine: TtsEngine;
  onChangeEngine: (next: TtsEngine) => void;
  activePreset: ElevenLabsVoicePreset;
  elevenLabsPresets: ElevenLabsVoicePreset[];
  activeElevenLabsSlot: ElevenLabsPresetSlot;
  onSelectElevenLabsSlot: (slot: ElevenLabsPresetSlot) => void;
  elevenLabsSettings: ElevenLabsVoiceSettings;
  overrides: ProsodyOverrides;
  onClipGenerated: (clip: GeneratedClip) => void;
  elevenlabsConfigured: boolean;
  chatterboxConfigured: boolean;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function playRingbackTone() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.frequency.value = 440;
    osc2.frequency.value = 480;
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.52);
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);
    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 0.55);
    osc2.stop(ctx.currentTime + 0.55);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 650);
  } catch {
    // Ignore Web Audio restrictions in headless environments
  }
}

export function DeliveryCallView({
  voices,
  selectedVoiceId,
  onSelectVoice,
  engine,
  onChangeEngine,
  activePreset,
  elevenLabsPresets,
  activeElevenLabsSlot,
  onSelectElevenLabsSlot,
  elevenLabsSettings,
  overrides,
  onClipGenerated,
  elevenlabsConfigured,
  chatterboxConfigured,
}: DeliveryCallViewProps) {
  const [callMode, setCallMode] = useState<DeliveryCallMode>('live_agent');
  const [scenarioId, setScenarioId] = useState<DeliveryScenarioId>(
    DELIVERY_CALL_SCENARIOS[0].id
  );
  const scenario =
    DELIVERY_CALL_SCENARIOS.find((s) => s.id === scenarioId) ?? DELIVERY_CALL_SCENARIOS[0];

  const [callStatus, setCallStatus] = useState<CallStatus>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [turns, setTurns] = useState<CallTurn[]>([]);

  const [emotion, setEmotion] = useState<ChatterboxEmotionId>(scenario.recommendedEmotion);
  const [mood, setMood] = useState<ChatterboxMoodId>(scenario.recommendedMood);

  const [customerInput, setCustomerInput] = useState('');
  const [operatorDraft, setOperatorDraft] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [soundAlerts, setSoundAlerts] = useState(true);

  const [synthesizingTurnIds, setSynthesizingTurnIds] = useState<string[]>([]);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsQuotaHit, setTtsQuotaHit] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [evaluatorRating, setEvaluatorRating] = useState(5);
  const [evaluatorNotes, setEvaluatorNotes] = useState('');

  const ringTimeoutRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveAudioRef = useRef<HTMLAudioElement | null>(null);
  const turnsEndRef = useRef<HTMLDivElement | null>(null);
  const callSessionRef = useRef(0);
  const abortControllersRef = useRef<Set<AbortController>>(new Set());

  const isSynthesizing = synthesizingTurnIds.length > 0;

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionConstructor()), []);

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const clonedChatterboxVoices = voices.filter(
    (v) => v.category === 'cloned_test' && Boolean(v.sampleAudioUrl)
  );
  const activeClonedVoice =
    selectedVoice?.category === 'cloned_test' && selectedVoice.sampleAudioUrl
      ? selectedVoice
      : clonedChatterboxVoices[0] ?? selectedVoice;

  const activeVoiceLabel =
    engine === 'elevenlabs'
      ? activePreset.label
      : engine === 'chatterbox'
        ? activeClonedVoice?.name ?? 'Clon Chatterbox'
        : selectedVoice?.name ?? 'Valentina Gómez';

  useEffect(() => {
    setEmotion(scenario.recommendedEmotion);
    setMood(scenario.recommendedMood);
  }, [scenario.id, scenario.recommendedEmotion, scenario.recommendedMood]);

  useEffect(() => {
    if (callStatus !== 'active') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callStatus]);

  useEffect(() => {
    turnsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length]);

  useEffect(() => {
    return () => {
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
      }
      for (const ctrl of abortControllersRef.current) {
        ctrl.abort();
      }
      abortControllersRef.current.clear();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (liveAudioRef.current) {
        liveAudioRef.current.pause();
      }
    };
  }, []);

  const checklist = useMemo(
    () =>
      evaluateCallChecklist({
        turns,
        orderCode: scenario.order.orderCode,
      }),
    [turns, scenario.order.orderCode]
  );

  const metrics = useMemo(() => {
    const opTurns = turns.filter((t) => t.speaker === 'Operadora');
    const latencies = opTurns
      .map((t) => t.latencyMs)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length)
        : 0;
    return {
      totalTurns: turns.length,
      operatorTurns: opTurns.length,
      avgLatencyMs,
    };
  }, [turns]);

  function abortActiveSyntheses() {
    callSessionRef.current += 1;
    for (const ctrl of abortControllersRef.current) {
      ctrl.abort();
    }
    abortControllersRef.current.clear();
    setSynthesizingTurnIds([]);
  }

  async function synthesizeOperatorAudio(turnId: string, text: string) {
    const sessionAtStart = callSessionRef.current;
    const controller = new AbortController();
    abortControllersRef.current.add(controller);

    setSynthesizingTurnIds((prev) => (prev.includes(turnId) ? prev : [...prev, turnId]));
    setTtsError(null);
    setTtsQuotaHit(false);

    try {
      let endpoint = '/api/tts/single';
      let bodyPayload: Record<string, unknown>;

      if (engine === 'elevenlabs') {
        endpoint = '/api/tts/elevenlabs';
        bodyPayload = {
          voiceId: activePreset.voiceId,
          voiceLabel: activePreset.label,
          text,
          title: `Llamada ${scenario.order.orderCode} · ${activePreset.label}`,
          modelId: activePreset.modelId,
          voiceSettings: elevenLabsSettings,
        };
      } else if (engine === 'chatterbox') {
        if (!activeClonedVoice?.id || !activeClonedVoice.sampleAudioUrl) {
          throw new Error(
            'Para hablar con Chatterbox necesitás tener al menos una voz clonada con archivo .wav.'
          );
        }
        endpoint = '/api/tts/chatterbox';
        const cbSettings = computeChatterboxSettingsFromProfile({
          personalityArchetype: activeClonedVoice.personalityArchetype ?? 'empatica_contenedora',
          contextScenario: activeClonedVoice.contextScenario ?? 'atencion_reclamos',
          emotion,
          mood,
          language: 'es',
        });
        bodyPayload = {
          voiceId: activeClonedVoice.id,
          text,
          title: `Llamada ${scenario.order.orderCode} · ${activeClonedVoice.name}`,
          personalityArchetype: activeClonedVoice.personalityArchetype ?? 'empatica_contenedora',
          contextScenario: activeClonedVoice.contextScenario ?? 'atencion_reclamos',
          emotion,
          mood,
          chatterboxSettings: cbSettings,
        };
      } else {
        bodyPayload = {
          voiceId: selectedVoice.id,
          text,
          title: `Llamada ${scenario.order.orderCode} · ${selectedVoice.name}`,
          overrides,
        };
      }

      const result = await fetchApiJson<{
        clip?: GeneratedClip;
        error?: string;
        code?: string;
      }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (sessionAtStart !== callSessionRef.current || controller.signal.aborted) {
        return;
      }

      if (!result.ok || !result.data?.clip) {
        if (result.code === 'RESOURCE_EXHAUSTED' || result.status === 429) {
          setTtsQuotaHit(true);
        }
        throw new Error(result.error || 'No se pudo sintetizar el turno de la operadora.');
      }

      const clip = result.data.clip;
      onClipGenerated(clip);
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                audioUrl: clip.audioUrl,
                latencyMs: clip.latencyMs,
                durationSec: clip.durationSec,
                engine: clip.engine ?? engine,
              }
            : t
        )
      );

      if (typeof Audio !== 'undefined') {
        try {
          if (liveAudioRef.current) {
            liveAudioRef.current.pause();
          }
          const player = new Audio(clip.audioUrl);
          liveAudioRef.current = player;
          void player.play().catch(() => undefined);
        } catch {
          // Ignore browser autoplay block; manual <audio controls> remains available
        }
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        sessionAtStart !== callSessionRef.current ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setTtsError(
        err instanceof Error ? err.message : 'Error al sintetizar el audio de la operadora.'
      );
    } finally {
      abortControllersRef.current.delete(controller);
      setSynthesizingTurnIds((prev) => prev.filter((id) => id !== turnId));
    }
  }

  function handleStartCall() {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
    }
    abortActiveSyntheses();
    const sessionForCall = callSessionRef.current;
    setTtsError(null);
    setTtsQuotaHit(false);
    setElapsedSeconds(0);
    setTurns([]);
    setCallStatus('ringing');
    if (soundAlerts) {
      playRingbackTone();
    }

    ringTimeoutRef.current = window.setTimeout(() => {
      ringTimeoutRef.current = null;
      if (sessionForCall !== callSessionRef.current) return;
      const openingTurnId = `turn-op-${Date.now()}`;
      const openingTurn: CallTurn = {
        id: openingTurnId,
        speaker: 'Operadora',
        text: scenario.operatorOpening,
        timestampSec: 0,
        engine,
        emotion,
        mood,
      };
      setCallStatus('active');
      setTurns([openingTurn]);
      if (autoSpeak) {
        void synthesizeOperatorAudio(openingTurnId, scenario.operatorOpening);
      }
    }, 650);
  }

  function handleToggleHold() {
    if (callStatus === 'active') {
      setCallStatus('on_hold');
      if (liveAudioRef.current) {
        liveAudioRef.current.pause();
      }
    } else if (callStatus === 'on_hold') {
      setCallStatus('active');
    }
  }

  function handleEndCall() {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    abortActiveSyntheses();
    if (liveAudioRef.current) {
      liveAudioRef.current.pause();
    }
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      setIsListening(false);
    }
    setCallStatus('ended');
  }

  function handleResetCall() {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    abortActiveSyntheses();
    if (liveAudioRef.current) {
      liveAudioRef.current.pause();
    }
    setCallStatus('idle');
    setElapsedSeconds(0);
    setTurns([]);
    setCustomerInput('');
    setOperatorDraft('');
    setTtsError(null);
    setTtsQuotaHit(false);
  }

  function handleScenarioChange(nextId: DeliveryScenarioId) {
    if (callStatus === 'active' || callStatus === 'ringing' || callStatus === 'on_hold') {
      handleEndCall();
    }
    setScenarioId(nextId);
    setTurns([]);
    setElapsedSeconds(0);
    setCallStatus('idle');
    setTtsError(null);
    setTtsQuotaHit(false);
  }

  function submitCustomerTurn(rawText: string) {
    const cleanText = rawText.trim();
    if (!cleanText || callStatus !== 'active') return;

    const nowSec = elapsedSeconds;
    const customerTurn: CallTurn = {
      id: `turn-cli-${Date.now()}`,
      speaker: 'Cliente',
      text: cleanText,
      timestampSec: nowSec,
    };

    const replyText = generateOperatorCallReply({
      scenario,
      customerText: cleanText,
      turnCount: turns.length + 1,
      operatorName: activeVoiceLabel,
    });

    if (autoSpeak) {
      const opTurnId = `turn-op-${Date.now() + 1}`;
      const operatorTurn: CallTurn = {
        id: opTurnId,
        speaker: 'Operadora',
        text: replyText,
        timestampSec: nowSec + 1,
        engine,
        emotion,
        mood,
      };
      setTurns((prev) => [...prev, customerTurn, operatorTurn]);
      setCustomerInput('');
      void synthesizeOperatorAudio(opTurnId, replyText);
    } else {
      setTurns((prev) => [...prev, customerTurn]);
      setCustomerInput('');
      setOperatorDraft(replyText);
    }
  }

  function handleSpeakManualOperatorDraft() {
    const cleanText = operatorDraft.trim();
    if (!cleanText || callStatus !== 'active') return;
    const opTurnId = `turn-op-${Date.now()}`;
    const operatorTurn: CallTurn = {
      id: opTurnId,
      speaker: 'Operadora',
      text: cleanText,
      timestampSec: elapsedSeconds,
      engine,
      emotion,
      mood,
    };
    setTurns((prev) => [...prev, operatorTurn]);
    setOperatorDraft('');
    void synthesizeOperatorAudio(opTurnId, cleanText);
  }

  function handleToggleDictation() {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.lang = 'es-AR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const transcript = Array.from({ length: event.results.length })
          .map((_, idx) => event.results[idx]?.[0]?.transcript ?? '')
          .join(' ')
          .trim();
        if (transcript) {
          setCustomerInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  }

  function handleExportQaReport() {
    const payload = buildCallReportPayload({
      scenario,
      turns,
      elapsedSeconds,
      engine,
      voiceLabel: activeVoiceLabel,
      evaluatorRating,
      evaluatorNotes,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qa-llamada-${scenario.order.orderCode.toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const statusMeta: Record<
    CallStatus,
    { label: string; colorClass: string }
  > = {
    idle: {
      label: 'Línea disponible · Listo para probar',
      colorClass: 'text-slate-600 dark:text-slate-400',
    },
    ringing: {
      label: 'Conectando llamada entrante...',
      colorClass: 'text-amber-700 dark:text-amber-300',
    },
    active: {
      label: 'Llamada en curso',
      colorClass: 'text-emerald-700 dark:text-emerald-300',
    },
    on_hold: {
      label: 'Llamada en espera',
      colorClass: 'text-amber-700 dark:text-amber-300',
    },
    ended: {
      label: 'Llamada finalizada',
      colorClass: 'text-slate-700 dark:text-slate-300',
    },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Llamada Delivery · Soporte en Producción
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Hablá en tiempo real con tu agente de ElevenLabs o probá el simulador turno a turno.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            role="tablist"
            aria-label="Modo de llamada delivery"
          >
            <button
              type="button"
              role="tab"
              aria-selected={callMode === 'live_agent'}
              onClick={() => setCallMode('live_agent')}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                callMode === 'live_agent'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Agente en Vivo (ElevenLabs)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={callMode === 'simulator'}
              onClick={() => setCallMode('simulator')}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                callMode === 'simulator'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Simulador TTS
            </button>
          </div>

          {callMode === 'simulator' && (
            <button
              type="button"
              onClick={() => setSoundAlerts((prev) => !prev)}
              aria-pressed={soundAlerts}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {soundAlerts ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundAlerts ? 'Tono de llamada activo' : 'Tono silenciado'}</span>
            </button>
          )}
        </div>
      </div>

      {callMode === 'live_agent' ? (
        <LiveElevenLabsAgentPanel
          scenario={scenario}
          onSelectScenario={handleScenarioChange}
          agentName={activeVoiceLabel}
          agentAvatarUrl={selectedVoice?.avatarUrl}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 4 cols: Softphone, Case Selector, Order Details & Operator Voice */}
        <div className="lg:col-span-4 space-y-5">
          {/* Softphone Console */}
          <section
            aria-labelledby="softphone-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3
                  id="softphone-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Consola Softphone
                </h3>
                <p
                  data-testid="call-status-label"
                  className={`text-xs font-medium mt-0.5 ${statusMeta[callStatus].colorClass}`}
                >
                  {statusMeta[callStatus].label}
                </p>
              </div>
              <span
                data-testid="call-timer"
                className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100"
              >
                {formatCallTimer(elapsedSeconds)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {callStatus === 'idle' || callStatus === 'ended' ? (
                <button
                  type="button"
                  onClick={handleStartCall}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>{callStatus === 'ended' ? 'Volver a Llamar' : 'Iniciar Llamada'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleToggleHold}
                    disabled={callStatus === 'ringing'}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {callStatus === 'on_hold' ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Reanudar</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Espera</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleEndCall}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    <span>Cortar Llamada</span>
                  </button>
                </>
              )}

              {(callStatus === 'ended' || turns.length > 0) && (
                <button
                  type="button"
                  onClick={handleResetCall}
                  aria-label="Reiniciar simulación de llamada"
                  className="p-2.5 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>

          {/* Delivery Case & Order Card */}
          <section
            aria-labelledby="delivery-case-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="space-y-2">
              <label
                id="delivery-case-heading"
                htmlFor="delivery-scenario-select"
                className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Caso de Producción (Delivery)
              </label>
              <select
                id="delivery-scenario-select"
                value={scenario.id}
                onChange={(e) => handleScenarioChange(e.target.value as DeliveryScenarioId)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                {DELIVERY_CALL_SCENARIOS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {scenario.categoryLabel} · {scenario.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Orden activa</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  #{scenario.order.orderCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Comercio</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                  {scenario.order.merchantName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Cliente</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                  {scenario.order.customerName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Estado</span>
                <span className="font-medium text-amber-700 dark:text-amber-300 text-right">
                  {scenario.order.statusLabel}
                  {scenario.order.delayMinutes > 0
                    ? ` · ${scenario.order.delayMinutes} min`
                    : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Repartidor</span>
                <span className="text-slate-800 dark:text-slate-200 text-right">
                  {scenario.order.courierName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Total</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  ${scenario.order.orderTotalArs.toLocaleString('es-AR')}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                <p className="text-slate-500 dark:text-slate-400">
                  Dirección:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {scenario.order.deliveryAddress}
                  </span>
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Pedido:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {scenario.order.itemsSummary}
                  </span>
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Pago:{' '}
                  <span className="text-slate-800 dark:text-slate-200">
                    {scenario.order.paymentMethod}
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* Operator Voice & Engine Selector */}
          <section
            aria-labelledby="operator-voice-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div>
              <h3
                id="operator-voice-heading"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Voz de la Operadora
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Elegí el motor TTS y perfil vocal que responderá la llamada.
              </p>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="group"
              aria-label="Motor vocal de la operadora"
            >
              {(
                [
                  { id: 'elevenlabs', label: 'ElevenLabs' },
                  { id: 'chatterbox', label: 'Chatterbox' },
                  { id: 'gemini', label: 'Gemini AR' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeEngine(item.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {engine === 'elevenlabs' && (
              <div className="space-y-2">
                <label
                  htmlFor="call-elevenlabs-preset"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Preset ElevenLabs
                </label>
                <select
                  id="call-elevenlabs-preset"
                  value={activeElevenLabsSlot}
                  onChange={(e) =>
                    onSelectElevenLabsSlot(Number(e.target.value) as ElevenLabsPresetSlot)
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {elevenLabsPresets.map((p) => (
                    <option key={p.slot} value={p.slot}>
                      {p.label} ({p.modelId})
                    </option>
                  ))}
                </select>
                {!elevenlabsConfigured && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Falta <span className="font-mono">ELEVENLABS_API_KEY</span> en el entorno para
                    audio MP3 en vivo.
                  </p>
                )}
              </div>
            )}

            {engine === 'chatterbox' && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="call-chatterbox-voice"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Voz Clonada (.WAV)
                  </label>
                  <select
                    id="call-chatterbox-voice"
                    value={activeClonedVoice?.id ?? ''}
                    onChange={(e) => onSelectVoice(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {clonedChatterboxVoices.length === 0 ? (
                      <option value="">Sin voz .WAV cargada</option>
                    ) : (
                      clonedChatterboxVoices.map((cv) => (
                        <option key={cv.id} value={cv.id}>
                          {cv.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="call-emotion-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Emoción
                    </label>
                    <select
                      id="call-emotion-select"
                      value={emotion}
                      onChange={(e) => setEmotion(e.target.value as ChatterboxEmotionId)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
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
                      htmlFor="call-mood-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Ánimo
                    </label>
                    <select
                      id="call-mood-select"
                      value={mood}
                      onChange={(e) => setMood(e.target.value as ChatterboxMoodId)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    >
                      {CHATTERBOX_MOODS.map((md) => (
                        <option key={md.id} value={md.id}>
                          {md.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!chatterboxConfigured && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Falta <span className="font-mono">CHATTERBOX_API_URL</span> o{' '}
                    <span className="font-mono">REPLICATE_API_TOKEN</span> para sintetizar audio
                    real con Chatterbox.
                  </p>
                )}
              </div>
            )}

            {engine === 'gemini' && (
              <div>
                <label
                  htmlFor="call-gemini-voice"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Locutora Argentina Base
                </label>
                <select
                  id="call-gemini-voice"
                  value={selectedVoice?.id ?? ''}
                  onChange={(e) => onSelectVoice(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {v.region}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </section>
        </div>

        {/* Right 8 cols: Live Call Transcript, Customer Simulator & Post-Call QA */}
        <div className="lg:col-span-8 space-y-5">
          {/* Live Conversation Thread */}
          <section
            aria-labelledby="call-transcript-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3
                  id="call-transcript-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Conversación en Curso · {activeVoiceLabel}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Motor activo: {engine === 'elevenlabs' ? 'ElevenLabs' : engine === 'chatterbox' ? 'Chatterbox' : 'Gemini AR'} · Orden #{scenario.order.orderCode}
                </p>
              </div>

              {isSynthesizing && (
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generando voz de operadora...</span>
                </div>
              )}
            </div>

            {ttsError && (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                  <span>{ttsError}</span>
                </div>
                {ttsQuotaHit && engine === 'gemini' && elevenlabsConfigured && (
                  <button
                    type="button"
                    onClick={() => {
                      setTtsError(null);
                      setTtsQuotaHit(false);
                      onChangeEngine('elevenlabs');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md bg-white dark:bg-slate-900 text-red-700 dark:text-red-200 border border-red-200 dark:border-red-800 hover:bg-red-100/70 dark:hover:bg-red-900/50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Cambiar a ElevenLabs
                  </button>
                )}
              </div>
            )}

            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {turns.length === 0 ? (
                <div className="py-10 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {callStatus === 'ringing'
                      ? 'Llamada entrando al puesto de atención...'
                      : 'Todavía no iniciaste la llamada'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Presioná <span className="font-semibold">Iniciar Llamada</span> para escuchar
                    la apertura real de la operadora y probar las respuestas del cliente de
                    delivery.
                  </p>
                </div>
              ) : (
                turns.map((turn) => {
                  const isOperator = turn.speaker === 'Operadora';
                  const isTurnLoading = synthesizingTurnIds.includes(turn.id);
                  return (
                    <div
                      key={turn.id}
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        isOperator
                          ? 'bg-blue-50/40 dark:bg-blue-950/30 border-blue-200/80 dark:border-blue-900/70'
                          : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            isOperator
                              ? 'text-blue-800 dark:text-blue-300'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {isOperator
                            ? `Operadora (${activeVoiceLabel})`
                            : `Cliente (${scenario.order.customerName})`}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatCallTimer(turn.timestampSec)}
                          {typeof turn.latencyMs === 'number'
                            ? ` · ${turn.latencyMs} ms`
                            : ''}
                          {typeof turn.durationSec === 'number'
                            ? ` · ${turn.durationSec.toFixed(1)} s`
                            : ''}
                        </span>
                      </div>

                      <p className="text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                        {turn.text}
                      </p>

                      {isOperator && (
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          {turn.audioUrl ? (
                            <audio
                              controls
                              src={turn.audioUrl}
                              className="h-8 w-full max-w-md"
                            />
                          ) : (
                            <button
                              type="button"
                              disabled={isTurnLoading}
                              onClick={() => void synthesizeOperatorAudio(turn.id, turn.text)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-50 dark:hover:bg-blue-950/60 disabled:opacity-50 transition-colors"
                            >
                              {isTurnLoading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isTurnLoading ? 'Sintetizando...' : 'Reproducir / Sintetizar Voz'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={turnsEndRef} />
            </div>

            {/* Customer Interaction Controls */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Intervenir como Cliente
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => setAutoSpeak(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                  />
                  <span>Auto-hablar respuesta de la operadora</span>
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                {scenario.customerPrompts.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    disabled={callStatus !== 'active'}
                    onClick={() => submitCustomerTurn(prompt.text)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-lg transition-colors text-left"
                  >
                    {prompt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customerInput}
                  disabled={callStatus !== 'active'}
                  onChange={(e) => setCustomerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      submitCustomerTurn(customerInput);
                    }
                  }}
                  placeholder={
                    callStatus === 'active'
                      ? 'Escribí lo que dice el cliente (ej: "¿Dónde viene mi pedido?")...'
                      : 'Iniciá la llamada para hablar como cliente'
                  }
                  aria-label="Mensaje del cliente en la llamada"
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:opacity-50 focus:border-blue-600 focus:outline-none"
                />

                <div className="flex items-center gap-2 shrink-0">
                  {speechSupported && (
                    <button
                      type="button"
                      disabled={callStatus !== 'active'}
                      onClick={handleToggleDictation}
                      aria-label={isListening ? 'Detener dictado por micrófono' : 'Dictar por micrófono'}
                      className={`inline-flex items-center justify-center p-2.5 rounded-lg border transition-colors disabled:opacity-40 ${
                        isListening
                          ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={callStatus !== 'active' || !customerInput.trim()}
                    onClick={() => submitCustomerTurn(customerInput)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Enviar como Cliente</span>
                  </button>
                </div>
              </div>

              {!autoSpeak && callStatus === 'active' && (
                <div className="pt-2 space-y-2">
                  <label
                    htmlFor="manual-operator-draft"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Borrador / Respuesta Manual de la Operadora
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="manual-operator-draft"
                      type="text"
                      value={operatorDraft}
                      onChange={(e) => setOperatorDraft(e.target.value)}
                      placeholder="Escribí o editá la respuesta de la operadora..."
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!operatorDraft.trim() || isSynthesizing}
                      onClick={handleSpeakManualOperatorDraft}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Hablar como Operadora</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* QA Evaluation & Report Export */}
          <section
            aria-labelledby="qa-evaluation-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3
                  id="qa-evaluation-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Evaluación de Desenvolvimiento QA
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Verificá protocolo de soporte, tono empático y tiempos de respuesta antes de pasar
                  a producción.
                </p>
              </div>

              <button
                type="button"
                disabled={turns.length === 0}
                onClick={handleExportQaReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Reporte QA (.json)</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-4 py-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="block text-xs text-slate-500 dark:text-slate-400">Duración</span>
                <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCallTimer(elapsedSeconds)}
                </span>
              </div>
              <div>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Turnos totales
                </span>
                <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.totalTurns}
                </span>
              </div>
              <div>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Latencia media TTS
                </span>
                <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.avgLatencyMs > 0 ? `${metrics.avgLatencyMs} ms` : '—'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ul className="space-y-2" aria-label="Checklist de protocolo operativo">
                {checklist.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 text-xs">
                    {item.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span
                        className={`font-medium ${
                          item.passed
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {item.label}
                      </span>
                      <p className="text-slate-500 dark:text-slate-400">{item.hint}</p>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="space-y-3">
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Calificación de naturalidad y resolución (1–5)
                  </span>
                  <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        aria-pressed={evaluatorRating === score}
                        onClick={() => setEvaluatorRating(score)}
                        className={`py-1.5 text-xs font-semibold tabular-nums rounded-md transition-colors ${
                          evaluatorRating === score
                            ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="qa-evaluator-notes"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Observaciones del evaluador
                  </label>
                  <textarea
                    id="qa-evaluator-notes"
                    rows={3}
                    value={evaluatorNotes}
                    onChange={(e) => setEvaluatorNotes(e.target.value)}
                    placeholder="Ej: Buena empatía inicial, ajustar pausa al dictar el código de orden..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
