export type GeminiVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export type TtsEngine = 'gemini' | 'elevenlabs' | 'chatterbox';

export type CloningEngine = 'chatterbox' | 'gemini';

export type ChatterboxLanguage = 'es' | 'en' | 'pt';

export type ChatterboxEmotionId =
  | 'neutral'
  | 'alegre'
  | 'empatica'
  | 'calma'
  | 'entusiasta'
  | 'firme'
  | 'comprensiva'
  | 'seria'
  | 'sorprendida'
  | 'melancolica';

export type ChatterboxMoodId =
  | 'equilibrado'
  | 'optimista'
  | 'paciente'
  | 'urgente'
  | 'cercano'
  | 'reflexivo'
  | 'profesional'
  | 'distendido';

export type PersonalityArchetypeId =
  | 'empatica_contenedora'
  | 'comercial_entusiasta'
  | 'ejecutiva_firme'
  | 'tecnica_paciente'
  | 'cercana_conversacional'
  | 'narrativa_roleplay';

export type ContextScenarioId =
  | 'atencion_reclamos'
  | 'venta_fidelizacion'
  | 'cobranza_acuerdos'
  | 'soporte_paso_a_paso'
  | 'ivr_validacion'
  | 'roleplay_sillytavern'
  | 'presentacion_institucional';

export interface ChatterboxSettings {
  exaggeration: number;
  cfgWeight: number;
  temperature: number;
  language: ChatterboxLanguage;
  seed?: number;
}

export type ElevenLabsModelId =
  | 'eleven_multilingual_v2'
  | 'eleven_flash_v2_5'
  | 'eleven_turbo_v2_5'
  | 'eleven_v4';

export type VoiceIntentionId =
  | 'atencion_empatica'
  | 'cobranza_firme'
  | 'venta_consultiva'
  | 'soporte_guiado'
  | 'ivr_institucional'
  | 'urgencia_resolutiva';

export type VoiceCategory = 'base_ar' | 'cloned_test';

export type CallCenterDepartment =
  | 'Atención al Cliente'
  | 'Cobranzas'
  | 'Ventas Consultivas'
  | 'Mesa de Ayuda Técnica'
  | 'Retención y Fidelización';

export type ArgentineRegion =
  | 'Buenos Aires (Rioplatense)'
  | 'Córdoba'
  | 'Rosario'
  | 'Mendoza'
  | 'Posadas (Misiones)';

export type PacePreset = 'pausado' | 'natural' | 'agil';
export type WarmthPreset = 'formal' | 'equilibrada' | 'calida';
export type AcousticEnv = 'estudio' | 'telefonia_sip' | 'oficina';

export interface VoiceProfile {
  id: string;
  name: string;
  roleTitle: string;
  department: CallCenterDepartment;
  region: ArgentineRegion;
  category: VoiceCategory;
  baseVoice: GeminiVoiceName;
  cloningEngine?: CloningEngine;
  personalityArchetype?: PersonalityArchetypeId;
  personalityNotes?: string;
  contextScenario?: ContextScenarioId;
  contextNotes?: string;
  emotion?: ChatterboxEmotionId;
  mood?: ChatterboxMoodId;
  chatterboxSettings?: ChatterboxSettings;
  avatarUrl?: string;
  stylePrompt: string;
  traits: string[];
  sampleTranscript?: string;
  sampleAudioUrl?: string;
  createdAt: string;
}

export interface ElevenLabsVoiceSettings {
  stability: number;
  similarityBoost: number;
  style: number;
  useSpeakerBoost: boolean;
}

export type ElevenLabsPresetSlot = 1 | 2 | 3 | 4 | 5 | 6;

export interface ElevenLabsVoicePreset {
  slot: ElevenLabsPresetSlot;
  label: string;
  voiceId: string;
  modelId: ElevenLabsModelId;
  notes: string;
  updatedAt: string;
}

export interface ElevenLabsAccountVoice {
  voiceId: string;
  name: string;
  category: string;
  accent?: string;
  language?: string;
  previewUrl?: string;
}

export interface VoiceIntentionOption {
  id: VoiceIntentionId;
  label: string;
  badge: string;
  description: string;
  promptFragment: string;
  recommendedPace: PacePreset;
  recommendedWarmth: WarmthPreset;
  elevenLabsDefaults: ElevenLabsVoiceSettings;
}

export interface PromptConfiguratorState {
  needPreset: string;
  goal: string;
  audienceProfile: string;
  speechRules: string[];
  extraNotes: string;
  customPrompt: string;
}

export interface ProsodyOverrides {
  pace: PacePreset;
  warmth: WarmthPreset;
  environment: AcousticEnv;
  customDirection?: string;
  intentionId?: VoiceIntentionId;
  configuredPrompt?: string;
}

export interface CallScriptTemplate {
  id: string;
  title: string;
  department: CallCenterDepartment;
  mode: 'single' | 'dialogue';
  text: string;
  dialogueLines?: DialogueLine[];
}

export interface DialogueLine {
  speaker: 'Agente' | 'Cliente';
  text: string;
}

export interface GeneratedClip {
  id: string;
  mode: 'single' | 'dialogue' | 'qa_batch';
  engine?: TtsEngine;
  audioFormat?: 'wav' | 'mp3';
  voiceId: string;
  voiceName: string;
  title: string;
  textPreview: string;
  audioUrl: string;
  durationSec: number;
  latencyMs: number;
  model: string;
  createdAt: string;
}

export interface BatchQaItemResult {
  id: string;
  label: string;
  text: string;
  status: 'ok' | 'error';
  audioUrl?: string;
  durationSec?: number;
  latencyMs?: number;
  error?: string;
}

export type DeliveryScenarioId =
  | 'pedido_demorado'
  | 'producto_faltante'
  | 'cambio_direccion'
  | 'pago_rechazado'
  | 'repartidor_en_puerta';

export type CallStatus = 'idle' | 'ringing' | 'active' | 'on_hold' | 'ended';

export interface DeliveryOrderContext {
  orderCode: string;
  customerName: string;
  merchantName: string;
  itemsSummary: string;
  deliveryAddress: string;
  courierName: string;
  orderTotalArs: number;
  paymentMethod: string;
  statusLabel: string;
  delayMinutes: number;
}

export interface DeliveryCustomerPrompt {
  id: string;
  label: string;
  intent: 'reclamo_tiempo' | 'faltante_item' | 'cambio_domicilio' | 'pago_error' | 'aceptar_solucion' | 'pedir_cancelacion';
  text: string;
}

export interface DeliveryScenario {
  id: DeliveryScenarioId;
  title: string;
  categoryLabel: string;
  description: string;
  recommendedEmotion: ChatterboxEmotionId;
  recommendedMood: ChatterboxMoodId;
  order: DeliveryOrderContext;
  operatorOpening: string;
  customerPrompts: DeliveryCustomerPrompt[];
}

export interface CallTurn {
  id: string;
  speaker: 'Operadora' | 'Cliente';
  text: string;
  timestampSec: number;
  audioUrl?: string;
  latencyMs?: number;
  durationSec?: number;
  engine?: TtsEngine;
  emotion?: ChatterboxEmotionId;
  mood?: ChatterboxMoodId;
}

export interface CallChecklistItem {
  id: string;
  label: string;
  passed: boolean;
  hint: string;
}

export interface ConvaiTranscriptEntry {
  id: string;
  kind: 'agent' | 'user' | 'tool';
  text: string;
  timestampSec: number;
  toolName?: string;
  toolStatus?: 'running' | 'ok' | 'error';
}

export interface ConvaiConversationRecord {
  id: string;
  conversationId: string;
  agentId: string;
  connectionMode: 'webrtc' | 'websocket';
  scenarioId?: DeliveryScenarioId;
  orderCode?: string;
  durationSec: number;
  status: 'completed' | 'error' | 'interrupted';
  transcript: ConvaiTranscriptEntry[];
  createdAt: string;
}
