import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import { DELIVERY_CALL_SCENARIOS } from '../data/deliveryScenarios';
import type {
  ConvaiConversationRecord,
  ConvaiTranscriptEntry,
  DeliveryScenario,
  DeliveryScenarioId,
} from '../types/voice';
import { formatCallTimer } from '../utils/deliveryCallLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { VoiceAvatar } from './VoiceAvatar';

const AGENT_ID_STORAGE_KEY = 'vozsur-elevenlabs-agent-id';

type LiveConnectionMode = 'webrtc' | 'websocket';

interface LiveElevenLabsAgentPanelProps {
  scenario: DeliveryScenario;
  onSelectScenario: (id: DeliveryScenarioId) => void;
  agentName?: string;
  agentAvatarUrl?: string;
}

function loadSavedAgentIdOverride(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(AGENT_ID_STORAGE_KEY)?.trim() ?? '';
    if (saved && /^agent_[a-zA-Z0-9_-]{6,80}$/.test(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return '';
}

function buildDynamicVariables(scenario: DeliveryScenario): Record<string, string | number> {
  return {
    order_code: scenario.order.orderCode,
    commerce_name: scenario.order.merchantName,
    merchant_name: scenario.order.merchantName,
    customer_name: scenario.order.customerName,
    items_summary: scenario.order.itemsSummary,
    delivery_address: scenario.order.deliveryAddress,
    courier_name: scenario.order.courierName,
    order_total_ars: scenario.order.orderTotalArs,
    payment_method: scenario.order.paymentMethod,
    status_label: scenario.order.statusLabel,
    delay_minutes: scenario.order.delayMinutes,
  };
}

function mapMicErrorToSpanish(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permiso de micrófono denegado. Habilitalo en el candado del navegador (Chrome/Safari) y volvé a intentar.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No se detectó ningún micrófono disponible en este dispositivo.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Otra aplicación está usando el micrófono en este momento. Cerrala e intentá de nuevo.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'No se pudo acceder al micrófono del dispositivo.';
}

function formatHistoryDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function LiveElevenLabsAgentInner({
  scenario,
  onSelectScenario,
  agentName = 'Agente ElevenLabs',
  agentAvatarUrl,
}: LiveElevenLabsAgentPanelProps) {
  const [agentIdOverride, setAgentIdOverride] = useState<string>(() => loadSavedAgentIdOverride());
  const [activeAgentId, setActiveAgentId] = useState<string>('');
  const [connectionMode, setConnectionMode] = useState<LiveConnectionMode>('webrtc');
  const [volume, setVolumeState] = useState<number>(0.9);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isPreparingCall, setIsPreparingCall] = useState<boolean>(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState<boolean>(false);
  const [textDraft, setTextDraft] = useState<string>('');
  const [entries, setEntries] = useState<ConvaiTranscriptEntry[]>([]);
  const [conversationId, setConversationId] = useState<string>('');
  const [showAgentSettings, setShowAgentSettings] = useState<boolean>(false);
  const [audioLevels, setAudioLevels] = useState<[number, number, number, number, number]>([
    0.15, 0.15, 0.15, 0.15, 0.15,
  ]);
  const [interruptedRecently, setInterruptedRecently] = useState<boolean>(false);

  const [history, setHistory] = useState<ConvaiConversationRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [isSavingHistory, setIsSavingHistory] = useState<boolean>(false);

  const elapsedRef = useRef<number>(0);
  const entriesRef = useRef<ConvaiTranscriptEntry[]>([]);
  const conversationIdRef = useRef<string>('');
  const activeAgentIdRef = useRef<string>('');
  const connectionModeRef = useRef<LiveConnectionMode>(connectionMode);
  const scenarioRef = useRef<DeliveryScenario>(scenario);
  const savedSessionIdsRef = useRef<Set<string>>(new Set());
  const statusRef = useRef<string>('disconnected');
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const prevScenarioIdRef = useRef<DeliveryScenarioId>(scenario.id);
  const hadErrorOnDisconnectRef = useRef<boolean>(false);

  elapsedRef.current = elapsedSeconds;
  entriesRef.current = entries;
  conversationIdRef.current = conversationId;
  activeAgentIdRef.current = activeAgentId;
  connectionModeRef.current = connectionMode;
  scenarioRef.current = scenario;

  const loadHistory = useCallback(async () => {
    const res = await fetchApiJson<{
      ok?: boolean;
      conversations?: ConvaiConversationRecord[];
    }>('/api/elevenlabs/conversations');
    if (res.ok && Array.isArray(res.data?.conversations)) {
      setHistory(res.data.conversations);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const persistConversationSnapshot = useCallback(
    async (finalStatus: 'completed' | 'error' | 'interrupted', explicitConvId?: string) => {
      const convId = (explicitConvId || conversationIdRef.current || '').trim();
      const snapshotEntries = entriesRef.current;
      const usedAgentId = activeAgentIdRef.current || agentIdOverride.trim();
      if (!convId || !usedAgentId || snapshotEntries.length === 0) return;
      if (savedSessionIdsRef.current.has(convId)) return;
      savedSessionIdsRef.current.add(convId);

      setIsSavingHistory(true);
      try {
        const res = await fetchApiJson<{
          ok?: boolean;
          conversation?: ConvaiConversationRecord;
        }>('/api/elevenlabs/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversationId: convId,
            agentId: usedAgentId,
            connectionMode: connectionModeRef.current,
            scenarioId: scenarioRef.current.id,
            orderCode: scenarioRef.current.order.orderCode,
            durationSec: elapsedRef.current,
            status: finalStatus,
            transcript: snapshotEntries,
          }),
        });
        if (res.ok && res.data?.conversation) {
          const saved = res.data.conversation;
          setHistory((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)].slice(0, 50));
        }
      } finally {
        setIsSavingHistory(false);
      }
    },
    [agentIdOverride]
  );

  const conversation = useConversation({
    volume,
    onConnect: (props) => {
      setLiveError(null);
      setCanRetry(false);
      setIsPreparingCall(false);
      hadErrorOnDisconnectRef.current = false;
      const nextId = props?.conversationId?.trim() || '';
      if (nextId) {
        setConversationId(nextId);
        conversationIdRef.current = nextId;
      }
    },
    onDisconnect: (details) => {
      setIsPreparingCall(false);
      setAudioLevels([0.15, 0.15, 0.15, 0.15, 0.15]);
      const finalId = conversationIdRef.current || '';
      if (details.reason === 'error') {
        hadErrorOnDisconnectRef.current = true;
        setCanRetry(true);
        setLiveError(
          details.message ||
            'La llamada con ElevenLabs se desconectó por un problema de red. Podés reconectar.'
        );
        void persistConversationSnapshot('error', finalId);
      } else {
        setCanRetry(false);
        void persistConversationSnapshot('completed', finalId);
      }
    },
    onError: (message) => {
      setIsPreparingCall(false);
      setCanRetry(true);
      hadErrorOnDisconnectRef.current = true;
      setLiveError(
        message || 'Ocurrió un error al conectar con el agente de ElevenLabs.'
      );
    },
    onInterruption: () => {
      setInterruptedRecently(true);
      window.setTimeout(() => setInterruptedRecently(false), 1800);
    },
    onMessage: (payload) => {
      const cleanText = payload.message?.trim();
      if (!cleanText) return;
      const kind: ConvaiTranscriptEntry['kind'] = payload.role === 'user' ? 'user' : 'agent';
      setEntries((prev) => [
        ...prev,
        {
          id: `msg-${payload.event_id}-${Date.now()}-${prev.length}`,
          kind,
          text: cleanText,
          timestampSec: elapsedRef.current,
        },
      ]);
    },
    onAgentToolRequest: (toolReq) => {
      setEntries((prev) => [
        ...prev,
        {
          id: `tool-req-${toolReq.tool_call_id}-${toolReq.event_id}`,
          kind: 'tool',
          toolName: toolReq.tool_name,
          toolStatus: 'running',
          text: `Consultando herramienta ${toolReq.tool_name}...`,
          timestampSec: elapsedRef.current,
        },
      ]);
    },
    onAgentToolResponse: (toolRes) => {
      setEntries((prev) => {
        const idx = [...prev]
          .reverse()
          .findIndex(
            (item) =>
              item.kind === 'tool' &&
              item.toolName === toolRes.tool_name &&
              item.toolStatus === 'running'
          );
        if (idx === -1) {
          return [
            ...prev,
            {
              id: `tool-res-${toolRes.tool_call_id}-${toolRes.event_id}`,
              kind: 'tool',
              toolName: toolRes.tool_name,
              toolStatus: toolRes.is_error ? 'error' : 'ok',
              text: toolRes.is_error
                ? `Error en ${toolRes.tool_name}`
                : `${toolRes.tool_name} ejecutada correctamente`,
              timestampSec: elapsedRef.current,
            },
          ];
        }
        const targetIndex = prev.length - 1 - idx;
        return prev.map((item, i) =>
          i === targetIndex
            ? {
                ...item,
                toolStatus: toolRes.is_error ? 'error' : 'ok',
                text: toolRes.is_error
                  ? `Error al ejecutar ${toolRes.tool_name}`
                  : `${toolRes.tool_name} completada`,
              }
            : item
        );
      });
    },
  });

  const {
    status,
    mode,
    isSpeaking,
    isMuted,
    setMuted,
    startSession,
    endSession,
    sendUserMessage,
    sendContextualUpdate,
    setVolume,
    getInputVolume,
    getOutputVolume,
    getId,
  } = conversation;

  statusRef.current = status;

  useEffect(() => {
    try {
      const clean = agentIdOverride.trim();
      if (!clean) {
        window.localStorage.removeItem(AGENT_ID_STORAGE_KEY);
      } else if (/^agent_[a-zA-Z0-9_-]{6,80}$/.test(clean)) {
        window.localStorage.setItem(AGENT_ID_STORAGE_KEY, clean);
      }
    } catch {
      // Ignore storage error
    }
  }, [agentIdOverride]);

  useEffect(() => {
    if (status !== 'connected') return;
    const idFromSdk = getId?.();
    if (idFromSdk && !conversationIdRef.current) {
      setConversationId(idFromSdk);
      conversationIdRef.current = idFromSdk;
    }
    const timerId = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [getId, status]);

  // Real-time audio level meter polled only while connected
  useEffect(() => {
    if (status !== 'connected') {
      setAudioLevels([0.15, 0.15, 0.15, 0.15, 0.15]);
      return;
    }
    const interval = window.setInterval(() => {
      try {
        const raw = isSpeaking ? getOutputVolume?.() ?? 0 : isMuted ? 0 : getInputVolume?.() ?? 0;
        const level = Math.min(1, Math.max(0.08, raw * 2.4));
        setAudioLevels([
          Math.max(0.12, level * 0.65),
          Math.max(0.16, level * 0.92),
          Math.max(0.18, level),
          Math.max(0.16, level * 0.88),
          Math.max(0.12, level * 0.6),
        ]);
      } catch {
        // Ignore if audio context not ready
      }
    }, 120);
    return () => window.clearInterval(interval);
  }, [getInputVolume, getOutputVolume, isMuted, isSpeaking, status]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [entries.length]);

  useEffect(() => {
    if (prevScenarioIdRef.current !== scenario.id) {
      prevScenarioIdRef.current = scenario.id;
      if (status === 'connected') {
        sendContextualUpdate(
          `El usuario seleccionó el caso ${scenario.order.orderCode} (${scenario.order.merchantName}, cliente ${scenario.order.customerName}, estado: ${scenario.order.statusLabel}, dirección: ${scenario.order.deliveryAddress}, total $${scenario.order.orderTotalArs} ARS).`
        );
      }
    }
  }, [scenario, sendContextualUpdate, status]);

  useEffect(() => {
    return () => {
      if (statusRef.current === 'connected' || statusRef.current === 'connecting') {
        try {
          endSession();
        } catch {
          // Ignore unmount cleanup error
        }
      }
    };
  }, [endSession]);

  const isConnected = status === 'connected';
  const isConnecting = status === 'connecting' || isPreparingCall;

  const statusMeta = useMemo(() => {
    if (isPreparingCall || status === 'connecting') {
      return {
        label: 'Conectando...',
        detail: 'Solicitando token seguro y preparando micrófono',
        colorClass: 'text-amber-700 dark:text-amber-300',
        barColor: 'bg-amber-500',
      };
    }
    if (status === 'connected') {
      if (isSpeaking) {
        return {
          label: 'Hablando',
          detail: 'El agente está respondiendo en tiempo real',
          colorClass: 'text-blue-700 dark:text-blue-300',
          barColor: 'bg-blue-600 dark:bg-blue-400',
        };
      }
      if (isMuted) {
        return {
          label: 'Silenciado',
          detail: 'Micrófono en pausa · Podés escuchar al agente',
          colorClass: 'text-amber-700 dark:text-amber-300',
          barColor: 'bg-slate-400 dark:bg-slate-600',
        };
      }
      return {
        label: interruptedRecently ? 'Escuchando (interrupción)' : 'Escuchando',
        detail: 'Tu micrófono está abierto para conversar',
        colorClass: 'text-emerald-700 dark:text-emerald-300',
        barColor: 'bg-emerald-500',
      };
    }
    if (status === 'error' || (liveError && !isConnected)) {
      return {
        label: 'Error',
        detail: 'No se pudo sostener la llamada con ElevenLabs',
        colorClass: 'text-red-700 dark:text-red-300',
        barColor: 'bg-red-500',
      };
    }
    return {
      label: 'Desconectado',
      detail: 'Listo para iniciar una llamada real por WebRTC',
      colorClass: 'text-slate-600 dark:text-slate-400',
      barColor: 'bg-slate-300 dark:bg-slate-700',
    };
  }, [interruptedRecently, isConnected, isMuted, isPreparingCall, isSpeaking, liveError, status]);

  async function handleStartLiveCall(options?: { preserveTranscript?: boolean }) {
    const cleanOverride = agentIdOverride.trim();
    if (cleanOverride && !/^agent_[a-zA-Z0-9_-]{6,80}$/.test(cleanOverride)) {
      setLiveError('El Agent ID opcional debe comenzar con "agent_" (o dejalo vacío para usar el de Render).');
      return;
    }

    setLiveError(null);
    setCanRetry(false);
    if (!options?.preserveTranscript) {
      setElapsedSeconds(0);
      setEntries([]);
      setConversationId('');
      conversationIdRef.current = '';
    }
    setIsPreparingCall(true);

    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new Error(
          'El micrófono requiere HTTPS (por ejemplo https://tts-delivery.onrender.com/).'
        );
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Este navegador no habilitó acceso al micrófono. Probá desde Chrome o Safari actualizado por HTTPS.'
        );
      }

      // 1. Request microphone permission cleanly before requesting token
      const previewStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      previewStream.getTracks().forEach((track) => track.stop());

      const dynamicVariables = buildDynamicVariables(scenario);
      const query = cleanOverride ? `?agentId=${encodeURIComponent(cleanOverride)}` : '';

      if (connectionMode === 'webrtc') {
        // 2. Obtain ephemeral WebRTC conversation token strictly from our backend
        const tokenRes = await fetchApiJson<{
          ok?: boolean;
          agentId?: string;
          token?: string;
          error?: string;
          code?: string;
        }>(`/api/elevenlabs/conversation-token${query}`);

        if (!tokenRes.ok || !tokenRes.data?.token) {
          throw new Error(
            tokenRes.error ||
              'No se pudo obtener el token temporal de ElevenLabs Agents. Verificá ELEVENLABS_API_KEY y ELEVENLABS_AGENT_ID en Render.'
          );
        }

        const resolvedAgentId = tokenRes.data.agentId || cleanOverride;
        setActiveAgentId(resolvedAgentId);
        activeAgentIdRef.current = resolvedAgentId;

        startSession({
          conversationToken: tokenRes.data.token,
          connectionType: 'webrtc',
          dynamicVariables,
        });
        setIsPreparingCall(false);
        return;
      }

      // Optional WebSocket transport reusing existing signed-url endpoint
      const signedRes = await fetchApiJson<{
        ok?: boolean;
        agentId?: string;
        signedUrl?: string | null;
        error?: string;
      }>(`/api/elevenlabs/convai/signed-url${query}`);

      if (!signedRes.ok || !signedRes.data?.signedUrl) {
        throw new Error(
          signedRes.error ||
            'No se pudo obtener la Signed URL de ElevenLabs para WebSocket. Verificá ELEVENLABS_API_KEY, ELEVENLABS_AGENT_ID y el permiso convai_write.'
        );
      }

      const resolvedAgentId = signedRes.data.agentId || cleanOverride;
      setActiveAgentId(resolvedAgentId);
      activeAgentIdRef.current = resolvedAgentId;

      startSession({
        signedUrl: signedRes.data.signedUrl,
        connectionType: 'websocket',
        dynamicVariables,
      });
      setIsPreparingCall(false);
    } catch (err) {
      setIsPreparingCall(false);
      setCanRetry(true);
      setLiveError(mapMicErrorToSpanish(err));
    }
  }

  function handleEndLiveCall() {
    setIsPreparingCall(false);
    try {
      endSession();
    } catch {
      // Ignore disconnect error
    }
  }

  function handleSendTextPrompt(rawText: string) {
    const clean = rawText.trim();
    if (!clean || !isConnected) return;
    setLiveError(null);
    try {
      sendUserMessage(clean);
      setEntries((prev) => [
        ...prev,
        {
          id: `user-text-${Date.now()}-${prev.length}`,
          kind: 'user',
          text: clean,
          timestampSec: elapsedRef.current,
        },
      ]);
      if (rawText === textDraft) {
        setTextDraft('');
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'No se pudo enviar el mensaje al agente.');
    }
  }

  function handleVolumeChange(nextVal: number) {
    setVolumeState(nextVal);
    if (isConnected) {
      try {
        setVolume({ volume: nextVal });
      } catch {
        // Ignore if not yet active
      }
    }
  }

  async function handleDeleteHistoryItem(id: string) {
    const res = await fetchApiJson<{ ok?: boolean }>(
      `/api/elevenlabs/conversations/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (expandedHistoryId === id) setExpandedHistoryId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 4 cols: Softphone with Avatar, Animated Activity & Scenario */}
        <div className="lg:col-span-4 space-y-5">
          <section
            aria-labelledby="live-softphone-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-5"
          >
            {/* Agent Avatar + State + Timer */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <VoiceAvatar
                  name={agentName}
                  avatarUrl={agentAvatarUrl}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3
                    id="live-softphone-heading"
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
                  >
                    {agentName}
                  </h3>
                  <p className={`text-xs font-semibold mt-0.5 ${statusMeta.colorClass}`}>
                    {statusMeta.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {statusMeta.detail}
                  </p>
                </div>
              </div>
              <span className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                {formatCallTimer(elapsedSeconds)}
              </span>
            </div>

            {/* Real-time Audio Activity Meter */}
            <div
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              aria-label="Nivel de actividad de voz"
            >
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                {isConnected
                  ? isSpeaking
                    ? 'Audio del agente'
                    : isMuted
                      ? 'Micrófono silenciado'
                      : 'Entrada de micrófono'
                  : 'Actividad de voz'}
              </span>
              <div className="flex items-end gap-1 h-6 shrink-0" aria-hidden="true">
                {audioLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className={`w-1.5 rounded-full transition-all duration-150 ${statusMeta.barColor}`}
                    style={{ height: `${Math.round(Math.max(4, lvl * 24))}px` }}
                  />
                ))}
              </div>
            </div>

            {/* Call Controls */}
            <div className="flex flex-col gap-2.5">
              {!isConnected && !isConnecting ? (
                <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartLiveCall()}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-all whitespace-nowrap shrink-0"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Iniciar llamada</span>
                  </button>

                  {canRetry && (
                    <button
                      type="button"
                      onClick={() => void handleStartLiveCall({ preserveTranscript: true })}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Reconectar llamada</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 w-full">
                  <button
                    type="button"
                    disabled={!isConnected}
                    onClick={() => setMuted(!isMuted)}
                    className={`min-h-[48px] inline-flex items-center justify-center gap-2 px-3 py-3 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      isMuted
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span>{isMuted ? 'Activar mic' : 'Silenciar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleEndLiveCall}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-3 py-3 text-xs sm:text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    {isConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <PhoneOff className="w-4 h-4" />
                    )}
                    <span>{isConnecting ? 'Cancelar' : 'Colgar'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Volume Control */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <label htmlFor="live-agent-volume" className="inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Volumen del agente</span>
                </label>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {Math.round(volume * 100)}%
                </span>
              </div>
              <input
                id="live-agent-volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            {/* Conversation ID + Optional Agent Override */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
              {conversationId && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">ID conversación</span>
                  <span
                    className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate max-w-[170px]"
                    title={conversationId}
                  >
                    {conversationId}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 truncate">
                  Agente:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {agentIdOverride || 'ELEVENLABS_AGENT_ID'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowAgentSettings((prev) => !prev)}
                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  {showAgentSettings ? 'Ocultar' : 'Ajustes'}
                </button>
              </div>

              {showAgentSettings && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label
                      htmlFor="elevenlabs-agent-id-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Agent ID opcional (vacío = usa servidor)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="elevenlabs-agent-id-input"
                        type="text"
                        value={agentIdOverride}
                        disabled={isConnected || isConnecting}
                        onChange={(e) => setAgentIdOverride(e.target.value)}
                        placeholder="agent_... (usa ELEVENLABS_AGENT_ID)"
                        className="flex-1 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:border-blue-600 focus:outline-none"
                      />
                      {agentIdOverride && (
                        <button
                          type="button"
                          disabled={isConnected || isConnecting}
                          onClick={() => setAgentIdOverride('')}
                          aria-label="Usar Agent ID configurado en el servidor"
                          className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Transporte de audio
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(
                        [
                          { id: 'webrtc', label: 'WebRTC (Token)' },
                          { id: 'websocket', label: 'WebSocket' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isConnected || isConnecting}
                          onClick={() => setConnectionMode(opt.id)}
                          className={`min-h-[38px] px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                            connectionMode === opt.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Active Delivery Scenario Card */}
          <section
            aria-labelledby="live-delivery-case-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
          >
            <div className="space-y-2">
              <label
                id="live-delivery-case-heading"
                htmlFor="live-delivery-scenario-select"
                className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Pedido de contexto para el agente
              </label>
              <select
                id="live-delivery-scenario-select"
                value={scenario.id}
                onChange={(e) => onSelectScenario(e.target.value as DeliveryScenarioId)}
                className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                {DELIVERY_CALL_SCENARIOS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} (#{item.order.orderCode})
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {scenario.categoryLabel} · Se envía como contexto al iniciar la llamada.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Código</span>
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
                <span className="text-slate-500 dark:text-slate-400">Total</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  ${scenario.order.orderTotalArs.toLocaleString('es-AR')}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Right 8 cols: Real-time Transcript, Text Input & History */}
        <div className="lg:col-span-8 space-y-5">
          <section
            aria-labelledby="live-transcript-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3
                  id="live-transcript-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Transcripción en tiempo real
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isConnected
                    ? mode === 'speaking'
                      ? 'El agente está respondiendo por audio.'
                      : 'Hablá natural por el micrófono; podés interrumpir cuando quieras.'
                    : `Transporte ${connectionMode.toUpperCase()} · Orden #${scenario.order.orderCode}`}
                </p>
              </div>

              {isSavingHistory && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Guardando historial...</span>
                </span>
              )}
            </div>

            {liveError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                <span>{liveError}</span>
              </div>
            )}

            <div className="space-y-3 min-h-[240px] max-h-[420px] overflow-y-auto pr-1">
              {entries.length === 0 ? (
                <div className="py-10 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {isConnecting
                      ? 'Solicitando token WebRTC y conectando con ElevenLabs...'
                      : isConnected
                        ? 'Llamada en vivo · Ya podés hablar por tu micrófono'
                        : 'Llamada bidireccional en vivo por micrófono'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Tocá <span className="font-semibold">Iniciar llamada</span>, aceptá el permiso de micrófono y conversá con tu agente de ElevenLabs. La transcripción y el identificador se guardan al finalizar.
                  </p>
                </div>
              ) : (
                entries.map((entry) => {
                  if (entry.kind === 'tool') {
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {entry.toolStatus === 'running' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                          ) : entry.toolStatus === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                          <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            {entry.text}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {formatCallTimer(entry.timestampSec)}
                        </span>
                      </div>
                    );
                  }

                  const isAgent = entry.kind === 'agent';
                  return (
                    <div
                      key={entry.id}
                      className={`p-3.5 rounded-xl border space-y-1.5 ${
                        isAgent
                          ? 'bg-blue-50/40 dark:bg-blue-950/30 border-blue-200/80 dark:border-blue-900/70'
                          : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            isAgent
                              ? 'text-blue-800 dark:text-blue-300'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {isAgent ? agentName : `Vos (${scenario.order.customerName})`}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatCallTimer(entry.timestampSec)}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                        {entry.text}
                      </p>
                    </div>
                  );
                })
              )}
              <div ref={logEndRef} />
            </div>

            {/* Quick prompts & text message during active call */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Frases rápidas o mensaje escrito durante la llamada
              </span>

              <div className="flex flex-wrap gap-2">
                {scenario.customerPrompts.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    disabled={!isConnected}
                    onClick={() => handleSendTextPrompt(prompt.text)}
                    className="min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-lg transition-colors text-left"
                  >
                    {prompt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={textDraft}
                  disabled={!isConnected}
                  onChange={(e) => setTextDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendTextPrompt(textDraft);
                    }
                  }}
                  placeholder={
                    isConnected
                      ? 'Escribí si preferís enviar un mensaje durante la llamada...'
                      : 'Tocá "Iniciar llamada" para hablar o escribir'
                  }
                  aria-label="Enviar mensaje escrito al agente"
                  className="flex-1 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:opacity-50 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!isConnected || !textDraft.trim()}
                  onClick={() => handleSendTextPrompt(textDraft)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Enviar</span>
                </button>
              </div>
            </div>
          </section>

          {/* Saved Live Calls History */}
          <section
            aria-labelledby="convai-history-heading"
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3"
          >
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <History className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span id="convai-history-heading">
                  Historial de llamadas guardadas ({history.length})
                </span>
              </span>
              {historyOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {historyOpen && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {history.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                    Todavía no hay llamadas guardadas. Cuando finalices una llamada con transcripción aparecerá aquí.
                  </p>
                ) : (
                  history.map((item) => {
                    const isExpanded = expandedHistoryId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedHistoryId(isExpanded ? null : item.id)}
                            className="text-left min-w-0 flex-1"
                          >
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {item.orderCode ? `Orden #${item.orderCode}` : 'Llamada en vivo'} ·{' '}
                              <span className="font-mono font-normal text-slate-600 dark:text-slate-400">
                                {item.conversationId}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              {formatHistoryDate(item.createdAt)} · {formatCallTimer(item.durationSec)} ·{' '}
                              {item.connectionMode.toUpperCase()} · {item.transcript.length} turnos
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteHistoryItem(item.id)}
                            aria-label={`Eliminar llamada ${item.conversationId}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {isExpanded && item.transcript.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 max-h-56 overflow-y-auto">
                            {item.transcript.map((row) => (
                              <p
                                key={row.id}
                                className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                              >
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {row.kind === 'user'
                                    ? 'Usuario'
                                    : row.kind === 'tool'
                                      ? 'Tool'
                                      : 'Agente'}
                                  :
                                </span>{' '}
                                {row.text}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export function LiveElevenLabsAgentPanel(props: LiveElevenLabsAgentPanelProps) {
  return (
    <ConversationProvider>
      <LiveElevenLabsAgentInner {...props} />
    </ConversationProvider>
  );
}
