import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  adaptScriptToRioplatense,
  analyzeCloneVoiceProfile,
  mapGeminiError,
  refineVoicePromptWithGemini,
  synthesizeDialogueSpeech,
  synthesizeSingleSpeech,
} from './src/server/geminiClient.ts';
import {
  DEFAULT_ELEVENLABS_AGENT_ID,
  getConfiguredElevenLabsAgentId,
  getConvaiConversationToken,
  getConvaiSignedUrl,
  isElevenLabsConfigured,
  listElevenLabsAccountVoices,
  normalizeElevenLabsAgentId,
  normalizeElevenLabsModel,
  normalizeElevenLabsSettings,
  synthesizeElevenLabsSpeech,
} from './src/server/elevenlabsClient.ts';
import {
  getChatterboxStatus,
  isChatterboxConfigured,
  synthesizeChatterboxSpeech,
} from './src/server/chatterboxClient.ts';
import { checkAllServicesHealth, type ServiceProbeResult } from './src/server/servicesHealth.ts';
import {
  applyCouponToOrder,
  findOperationalOrder,
  formatOrderForTool,
  issueRefundForOrder,
  listAvailableOrderCodes,
  notifyCourierForOrder,
  releaseOrderWithPriority,
} from './src/server/deliveryTools.ts';
import {
  addClonedVoice,
  findVoiceById,
  isSupabaseConfigured,
  listAllVoices,
  listClips,
  listConvaiConversations,
  listElevenLabsPresets,
  normalizeElevenLabsPresetsList,
  readClipAudio,
  readSampleAudio,
  removeClip,
  removeClonedVoice,
  removeConvaiConversation,
  saveClipAudio,
  saveConvaiConversation,
  saveReferenceSample,
  saveServerElevenLabsPresets,
} from './src/server/store.ts';
import {
  buildChatterboxProfileSummary,
  buildStyleDirective,
  computeChatterboxSettingsFromProfile,
  deriveProfileNameFromWavFilename,
  estimateMp3DurationSec,
  estimateWavDurationSec,
  getIntentionById,
  isValidElevenLabsVoiceId,
  isValidGeminiVoice,
  normalizeChatterboxSettings,
  resolveSillyTavernVoice,
  sanitizeId,
  validateChatterboxTtsInput,
  validateCloneProfileInput,
  validateDialogueInput,
  validateElevenLabsTtsInput,
  validateSingleTtsInput,
  validateWavOnlyCloneInput,
} from './src/utils/voiceLogic.ts';
import type {
  AcousticEnv,
  ArgentineRegion,
  CallCenterDepartment,
  ChatterboxEmotionId,
  ChatterboxLanguage,
  ChatterboxMoodId,
  CloningEngine,
  ContextScenarioId,
  ConvaiConversationRecord,
  ConvaiTranscriptEntry,
  DeliveryScenarioId,
  DialogueLine,
  ElevenLabsAccountVoice,
  ElevenLabsVoicePreset,
  GeminiVoiceName,
  PacePreset,
  PersonalityArchetypeId,
  ProsodyOverrides,
  VoiceIntentionId,
  VoiceProfile,
  WarmthPreset,
} from './src/types/voice.ts';

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

const ALLOWED_INTENTIONS: ReadonlySet<string> = new Set([
  'atencion_empatica',
  'cobranza_firme',
  'venta_consultiva',
  'soporte_guiado',
  'ivr_institucional',
  'urgencia_resolutiva',
]);

function normalizeOverrides(raw: unknown): ProsodyOverrides {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pace: PacePreset =
    obj.pace === 'pausado' || obj.pace === 'agil' ? obj.pace : 'natural';
  const warmth: WarmthPreset =
    obj.warmth === 'formal' || obj.warmth === 'calida' ? obj.warmth : 'equilibrada';
  const environment: AcousticEnv =
    obj.environment === 'telefonia_sip' || obj.environment === 'oficina'
      ? obj.environment
      : 'estudio';
  const customDirection =
    typeof obj.customDirection === 'string' ? obj.customDirection.slice(0, 300) : '';
  const intentionId =
    typeof obj.intentionId === 'string' && ALLOWED_INTENTIONS.has(obj.intentionId)
      ? (obj.intentionId as VoiceIntentionId)
      : undefined;
  const configuredPrompt =
    typeof obj.configuredPrompt === 'string' && obj.configuredPrompt.trim()
      ? obj.configuredPrompt.trim().slice(0, 1200)
      : undefined;
  return { pace, warmth, environment, customDirection, intentionId, configuredPrompt };
}

function verifySillyTavernToken(req: express.Request): boolean {
  const expected = process.env.VOZSUR_API_TOKEN?.trim();
  if (!expected) return true;

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const apiKeyHeader = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
  const candidate = bearerToken || apiKeyHeader;
  if (!candidate) return false;

  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function verifyElevenLabsToolSecret(req: express.Request): boolean {
  const expected = process.env.ELEVENLABS_TOOL_SECRET?.trim();
  if (!expected) return true;

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const secretHeader =
    typeof req.headers['x-tool-secret'] === 'string' ? req.headers['x-tool-secret'].trim() : '';
  const candidate = bearerToken || secretHeader;
  if (!candidate) return false;

  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export interface ServerAppDeps {
  fetchFn?: typeof fetch;
  probeGemini?: () => Promise<ServiceProbeResult>;
  probeChatterbox?: () => Promise<ServiceProbeResult>;
  getElevenLabsPresets?: () => Promise<ElevenLabsVoicePreset[]>;
  saveElevenLabsPresets?: (presets: unknown) => Promise<ElevenLabsVoicePreset[]>;
  listVoicesFn?: () => Promise<VoiceProfile[]>;
  listConvaiConversationsFn?: () => Promise<ConvaiConversationRecord[]>;
  saveConvaiConversationFn?: (
    record: ConvaiConversationRecord
  ) => Promise<ConvaiConversationRecord>;
  removeConvaiConversationFn?: (id: string) => Promise<boolean>;
}

export function createApiApp(deps: ServerAppDeps = {}): express.Express {
  const fetchFn = deps.fetchFn ?? fetch;
  const getPresets = deps.getElevenLabsPresets ?? listElevenLabsPresets;
  const savePresets = deps.saveElevenLabsPresets ?? saveServerElevenLabsPresets;
  const getCatalogVoices = deps.listVoicesFn ?? listAllVoices;
  const getConvaiHistory = deps.listConvaiConversationsFn ?? listConvaiConversations;
  const saveConvaiHistory = deps.saveConvaiConversationFn ?? saveConvaiConversation;
  const deleteConvaiHistory = deps.removeConvaiConversationFn ?? removeConvaiConversation;

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    const chatterbox = getChatterboxStatus();
    res.json({
      ok: true,
      modelTts: 'gemini-3.8-flash-tts',
      modelText: 'gemini-4-hydrogen',
      storageBackend: isSupabaseConfigured() ? 'supabase' : 'local',
      elevenlabsConfigured: isElevenLabsConfigured(),
      elevenlabsAgentConfigured: Boolean(getConfiguredElevenLabsAgentId()),
      chatterboxConfigured: chatterbox.configured,
      chatterboxBackend: chatterbox.backend,
    });
  });

  app.get('/api/health/services', async (_req, res) => {
    try {
      const report = await checkAllServicesHealth({
        fetchFn,
        probeGemini: deps.probeGemini,
        probeChatterbox: deps.probeChatterbox,
      });
      return res.status(200).json(report);
    } catch (err) {
      console.error('[GET /api/health/services]', err);
      return res.status(500).json({ ok: false, error: 'No se pudo verificar el estado de los servicios.' });
    }
  });

  app.get('/api/delivery/pedido/:orderCode', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const order = findOperationalOrder(req.params.orderCode);
    if (!order) {
      return res.status(404).json({
        ok: false,
        error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
      });
    }
    return res.json({ ok: true, order: formatOrderForTool(order) });
  });

  app.post('/api/delivery/pedido', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const order = findOperationalOrder(body.order_code ?? body.orderCode);
    if (!order) {
      return res.status(404).json({
        ok: false,
        error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
      });
    }
    return res.json({ ok: true, order: formatOrderForTool(order) });
  });

  app.post('/api/delivery/cupon', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = applyCouponToOrder({
      orderCode: body.order_code ?? body.orderCode,
      amountArs: body.amount_ars ?? body.amountArs,
      reason: body.reason,
    });
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, error: result.error });
    }
    return res.status(result.status).json(result.data);
  });

  app.post('/api/delivery/reintegro', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = issueRefundForOrder({
      orderCode: body.order_code ?? body.orderCode,
      scope: body.scope,
      amountArs: body.amount_ars ?? body.amountArs,
      reason: body.reason,
    });
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, error: result.error });
    }
    return res.status(result.status).json(result.data);
  });

  app.post('/api/delivery/repartidor', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = notifyCourierForOrder({
      orderCode: body.order_code ?? body.orderCode,
      updatedAddress: body.updated_address ?? body.updatedAddress,
      deliveryNote: body.delivery_note ?? body.deliveryNote,
      cashChangeFor: body.cash_change_for ?? body.cashChangeFor,
    });
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, error: result.error });
    }
    return res.status(result.status).json(result.data);
  });

  app.post('/api/delivery/liberar', (req, res) => {
    if (!verifyElevenLabsToolSecret(req)) {
      return res.status(401).json({ ok: false, error: 'Secret inválido (ELEVENLABS_TOOL_SECRET).' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = releaseOrderWithPriority({
      orderCode: body.order_code ?? body.orderCode,
      reason: body.reason,
    });
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, error: result.error });
    }
    return res.status(result.status).json(result.data);
  });

  app.get('/api/voices', async (_req, res) => {
    try {
      const voices = await listAllVoices();
      return res.json({ voices });
    } catch (err) {
      console.error('[GET /api/voices]', err);
      return res.status(500).json({ error: 'No se pudieron cargar los perfiles de voz.' });
    }
  });

  app.post('/api/voices/clone', async (req, res) => {
    try {
      const body = req.body as {
        name?: unknown;
        department?: unknown;
        region?: unknown;
        baseVoice?: unknown;
        styleDescription?: unknown;
        sampleBase64?: unknown;
        sampleMimeType?: unknown;
        sampleFilename?: unknown;
        wavOnly?: unknown;
        cloningEngine?: unknown;
        personalityArchetype?: unknown;
        personalityNotes?: unknown;
        contextScenario?: unknown;
        contextNotes?: unknown;
        emotion?: unknown;
        mood?: unknown;
        chatterboxSettings?: unknown;
      };

      const wavOnly = body.wavOnly === true;
      const cloningEngine: CloningEngine =
        body.cloningEngine === 'gemini' ? 'gemini' : 'chatterbox';
      const sampleFilename =
        typeof body.sampleFilename === 'string' ? body.sampleFilename.trim().slice(0, 120) : undefined;
      const rawName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      const name =
        wavOnly && !rawName
          ? deriveProfileNameFromWavFilename(sampleFilename || 'audio.wav')
          : rawName;
      const department = (
        typeof body.department === 'string' && body.department.trim()
          ? body.department.trim()
          : 'Atención al Cliente'
      ) as CallCenterDepartment;
      const region = (
        typeof body.region === 'string' && body.region.trim()
          ? body.region.trim()
          : 'Buenos Aires (Rioplatense)'
      ) as ArgentineRegion;
      const personalityArchetype = (
        typeof body.personalityArchetype === 'string' && body.personalityArchetype.trim()
          ? body.personalityArchetype.trim()
          : 'empatica_contenedora'
      ) as PersonalityArchetypeId;
      const personalityNotes =
        typeof body.personalityNotes === 'string' ? body.personalityNotes.trim().slice(0, 500) : '';
      const contextScenario = (
        typeof body.contextScenario === 'string' && body.contextScenario.trim()
          ? body.contextScenario.trim()
          : 'atencion_reclamos'
      ) as ContextScenarioId;
      const contextNotes =
        typeof body.contextNotes === 'string' ? body.contextNotes.trim().slice(0, 500) : '';
      const emotion = (
        typeof body.emotion === 'string' && body.emotion.trim() ? body.emotion.trim() : 'empatica'
      ) as ChatterboxEmotionId;
      const mood = (
        typeof body.mood === 'string' && body.mood.trim() ? body.mood.trim() : 'equilibrado'
      ) as ChatterboxMoodId;

      const styleDescription =
        typeof body.styleDescription === 'string'
          ? body.styleDescription.trim().slice(0, 600)
          : personalityNotes || contextNotes || 'Perfil de prueba Chatterbox.';
      const preferredBase =
        typeof body.baseVoice === 'string' && isValidGeminiVoice(body.baseVoice)
          ? body.baseVoice
          : undefined;

      const sampleBase64 = typeof body.sampleBase64 === 'string' ? body.sampleBase64 : undefined;
      const sampleMimeType =
        typeof body.sampleMimeType === 'string' ? body.sampleMimeType.split(';')[0].trim() : undefined;

      if (wavOnly) {
        const wavValidation = validateWavOnlyCloneInput({
          name,
          filename: sampleFilename,
          mimeType: sampleMimeType,
          hasAudioSample: Boolean(sampleBase64),
        });
        if (!wavValidation.valid) {
          return res.status(400).json({ error: wavValidation.error });
        }
      } else if (cloningEngine === 'chatterbox') {
        if (!name || name.length < 2) {
          return res.status(400).json({
            error: 'Ingresá un nombre identificatorio de al menos 2 caracteres para el perfil.',
          });
        }
        if (!sampleBase64) {
          return res.status(400).json({
            error: 'Chatterbox requiere una muestra de audio de referencia (.wav recomendado, 5 a 15 segundos).',
          });
        }
      } else {
        const validation = validateCloneProfileInput({
          name,
          department,
          styleDescription,
          hasAudioSample: Boolean(sampleBase64),
        });

        if (!validation.valid) {
          return res.status(400).json({ error: validation.error });
        }
      }

      if (sampleBase64) {
        if (sampleBase64.length > 22_000_000) {
          return res.status(400).json({
            error: 'La muestra de audio supera el límite permitido (15 MB).',
          });
        }
        if (!sampleMimeType || !ALLOWED_AUDIO_MIMES.has(sampleMimeType.toLowerCase())) {
          return res.status(400).json({
            error: 'Formato de audio no compatible. Usá WAV, MP3, WebM, OGG o M4A.',
          });
        }
        if (wavOnly) {
          const wavBuf = Buffer.from(sampleBase64, 'base64');
          const hasRiffHeader =
            wavBuf.length >= 12 &&
            wavBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
            wavBuf.subarray(8, 12).toString('ascii') === 'WAVE';
          if (!hasRiffHeader) {
            return res.status(400).json({
              error: 'El archivo seleccionado debe ser un audio .wav válido (encabezado RIFF/WAVE).',
            });
          }
        }
      }

      const effectiveMimeType = wavOnly ? 'audio/wav' : sampleMimeType;
      const sampleAudioUrl =
        sampleBase64 && effectiveMimeType
          ? await saveReferenceSample(sampleBase64, effectiveMimeType)
          : undefined;

      const resolvedChatterboxSettings = body.chatterboxSettings
        ? normalizeChatterboxSettings(body.chatterboxSettings)
        : computeChatterboxSettingsFromProfile({
            personalityArchetype,
            contextScenario,
            emotion,
            mood,
            language: 'es',
          });

      if (cloningEngine === 'chatterbox') {
        const summary = buildChatterboxProfileSummary({
          name,
          department,
          region,
          personalityArchetype,
          personalityNotes,
          contextScenario,
          contextNotes,
          emotion,
          mood,
        });

        const resolvedTraits = wavOnly
          ? ['Solo Audio WAV', ...summary.traits.filter((t) => !/wav/i.test(t)).slice(0, 2)]
          : summary.traits;

        const newVoice: VoiceProfile = {
          id: `clone-${sanitizeId(name.toLowerCase().replace(/\s+/g, '-').slice(0, 24)) || 'chatterbox'}-${crypto.randomUUID().slice(0, 6)}`,
          name,
          roleTitle: wavOnly
            ? 'Perfil Chatterbox WAV — Clonación de Prueba'
            : `Perfil Chatterbox — ${department}`,
          department,
          region,
          category: 'cloned_test',
          baseVoice: preferredBase ?? 'Kore',
          cloningEngine: 'chatterbox',
          personalityArchetype,
          personalityNotes: personalityNotes || undefined,
          contextScenario,
          contextNotes: contextNotes || undefined,
          emotion,
          mood,
          chatterboxSettings: resolvedChatterboxSettings,
          stylePrompt: summary.stylePrompt,
          traits: resolvedTraits,
          sampleAudioUrl,
          createdAt: new Date().toISOString(),
        };

        await addClonedVoice(newVoice);
        return res.status(201).json({ voice: newVoice });
      }

      const analysis = await analyzeCloneVoiceProfile({
        name,
        department,
        region,
        preferredBaseVoice: preferredBase,
        styleDescription,
        audioBase64: sampleBase64,
        audioMimeType: effectiveMimeType,
      });

      const resolvedTraits = wavOnly
        ? ['Solo Audio WAV', ...analysis.traits.filter((t) => !/wav/i.test(t)).slice(0, 2)]
        : analysis.traits;

      const newVoice: VoiceProfile = {
        id: `clone-${sanitizeId(name.toLowerCase().replace(/\s+/g, '-').slice(0, 24)) || 'wav'}-${crypto.randomUUID().slice(0, 6)}`,
        name,
        roleTitle: wavOnly
          ? 'Perfil Clonado WAV — Solo Audio .WAV'
          : `Perfil Clonado de Prueba — ${department}`,
        department,
        region,
        category: 'cloned_test',
        baseVoice: preferredBase ?? analysis.recommendedBaseVoice,
        cloningEngine: 'gemini',
        personalityArchetype,
        personalityNotes: personalityNotes || undefined,
        contextScenario,
        contextNotes: contextNotes || undefined,
        emotion,
        mood,
        chatterboxSettings: resolvedChatterboxSettings,
        stylePrompt: analysis.stylePrompt,
        traits: resolvedTraits,
        sampleTranscript: analysis.transcript || undefined,
        sampleAudioUrl,
        createdAt: new Date().toISOString(),
      };

      await addClonedVoice(newVoice);
      return res.status(201).json({ voice: newVoice });
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[POST /api/voices/clone]', err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.delete('/api/voices/:id', async (req, res) => {
    try {
      const deleted = await removeClonedVoice(req.params.id);
      if (!deleted) {
        return res.status(404).json({
          error: 'No se encontró la voz clonada o pertenece al catálogo base protegido.',
        });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/voices/:id]', err);
      return res.status(500).json({ error: 'No se pudo eliminar el perfil de voz.' });
    }
  });

  app.post('/api/scripts/adapt', async (req, res) => {
    try {
      const body = req.body as {
        text?: unknown;
        department?: unknown;
        includeMarkers?: unknown;
      };
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 4000) {
        return res.status(400).json({
          error: 'Ingresá un guion de entre 1 y 4.000 caracteres para adaptar a español argentino.',
        });
      }
      const department = (
        typeof body.department === 'string' ? body.department : 'Atención al Cliente'
      ) as CallCenterDepartment;
      const includeMarkers = Boolean(body.includeMarkers);

      const adaptedText = await adaptScriptToRioplatense({
        text,
        department,
        includeMarkers,
      });
      return res.json({ adaptedText, model: 'gemini-4-hydrogen' });
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[POST /api/scripts/adapt]', err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/tts/single', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        text?: unknown;
        title?: unknown;
        overrides?: unknown;
      };
      const voiceId = typeof body.voiceId === 'string' ? body.voiceId : '';
      const text = typeof body.text === 'string' ? body.text : '';
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : 'Prueba de Locución';

      const validation = validateSingleTtsInput(text, voiceId);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const voice = await findVoiceById(voiceId);
      if (!voice) {
        return res.status(404).json({ error: 'No se encontró el perfil de voz seleccionado.' });
      }

      const overrides = normalizeOverrides(body.overrides);
      const style = buildStyleDirective(voice, overrides);

      const { wavBuffer, latencyMs, modelUsed } = await synthesizeSingleSpeech({
        text: text.trim(),
        style,
        voiceName: voice.baseVoice,
      });

      const durationSec = estimateWavDurationSec(wavBuffer.byteLength);
      const clip = await saveClipAudio(wavBuffer, {
        mode: 'single',
        engine: 'gemini',
        voiceId: voice.id,
        voiceName: voice.name,
        title,
        textPreview: text.trim().slice(0, 140),
        durationSec,
        latencyMs,
        model: modelUsed,
      });

      return res.json({ clip, styleDirective: style });
    } catch (err) {
      const mapped = mapGeminiError(err);
      if (mapped.status === 429 || mapped.status === 403 || mapped.status === 503) {
        console.warn('[POST /api/tts/single]', mapped.code, mapped.message);
      } else {
        console.error('[POST /api/tts/single]', err);
      }
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.get('/api/elevenlabs/voices', async (_req, res) => {
    if (!isElevenLabsConfigured()) {
      return res.json({
        configured: false,
        canListVoices: false,
        missingPermission: null,
        voices: [],
      });
    }
    try {
      const voices = await listElevenLabsAccountVoices(fetchFn);
      return res.json({
        configured: true,
        canListVoices: true,
        missingPermission: null,
        voices,
      });
    } catch (err) {
      const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
      const status = typeof errObj.statusCode === 'number' ? errObj.statusCode : 500;
      const code = typeof errObj.code === 'string' ? errObj.code : 'ELEVENLABS_LIST_ERROR';
      const missingPermission =
        typeof errObj.missingPermission === 'string' ? errObj.missingPermission : null;
      const msg = err instanceof Error ? err.message : 'Error al consultar ElevenLabs.';
      console.warn('[GET /api/elevenlabs/voices]', status, code);
      return res.status(status >= 400 ? status : 500).json({
        configured: true,
        canListVoices: false,
        missingPermission,
        code,
        error: msg,
        voices: [],
      });
    }
  });

  app.get('/api/elevenlabs/presets', async (_req, res) => {
    try {
      const presets = await getPresets();
      return res.json({ presets });
    } catch (err) {
      console.error('[GET /api/elevenlabs/presets]', err);
      return res.status(500).json({ error: 'No se pudieron cargar los presets de ElevenLabs.' });
    }
  });

  app.put('/api/elevenlabs/presets', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        presets?: unknown;
        slot?: unknown;
        label?: unknown;
        voiceId?: unknown;
        modelId?: unknown;
        notes?: unknown;
      };

      const current = await getPresets();
      let candidateList: unknown;

      if (Array.isArray(body.presets)) {
        for (const item of body.presets) {
          if (typeof item === 'object' && item !== null && 'voiceId' in item) {
            const rawId = typeof (item as { voiceId?: unknown }).voiceId === 'string'
              ? (item as { voiceId: string }).voiceId.trim()
              : '';
            if (!isValidElevenLabsVoiceId(rawId)) {
              return res.status(400).json({
                error: `El Voice ID "${rawId || '(vacío)'}" no es válido (debe tener entre 8 y 64 caracteres alfanuméricos).`,
                code: 'INVALID_VOICE_ID',
              });
            }
          }
        }
        candidateList = body.presets;
      } else if (typeof body.slot === 'number') {
        const slot = body.slot;
        if (![1, 2, 3, 4, 5, 6].includes(slot)) {
          return res.status(400).json({ error: 'El slot debe estar entre 1 y 6.' });
        }
        const rawId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
        if (!isValidElevenLabsVoiceId(rawId)) {
          return res.status(400).json({
            error: `El Voice ID "${rawId || '(vacío)'}" no es válido (debe tener entre 8 y 64 caracteres alfanuméricos).`,
            code: 'INVALID_VOICE_ID',
          });
        }
        candidateList = current.map((p) =>
          p.slot === slot
            ? {
                ...p,
                label:
                  typeof body.label === 'string' && body.label.trim()
                    ? body.label.trim().slice(0, 60)
                    : p.label,
                voiceId: rawId,
                modelId: body.modelId ? normalizeElevenLabsModel(body.modelId) : p.modelId,
                notes: typeof body.notes === 'string' ? body.notes.slice(0, 200) : p.notes,
                updatedAt: new Date().toISOString(),
              }
            : p
        );
      } else {
        return res.status(400).json({
          error: 'Enviá { presets: [...] } o { slot, voiceId, ... } para actualizar los presets de ElevenLabs.',
        });
      }

      const normalized = normalizeElevenLabsPresetsList(candidateList, current);
      const saved = await savePresets(normalized);
      return res.json({ ok: true, presets: saved });
    } catch (err) {
      console.error('[PUT /api/elevenlabs/presets]', err);
      return res.status(500).json({ error: 'No se pudieron guardar los presets de ElevenLabs.' });
    }
  });

  app.get('/api/elevenlabs/conversation-token', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    try {
      const requestedAgentId =
        typeof req.query.agentId === 'string' && req.query.agentId.trim()
          ? req.query.agentId.trim()
          : typeof req.query.agent_id === 'string' && req.query.agent_id.trim()
            ? req.query.agent_id.trim()
            : undefined;

      const result = await getConvaiConversationToken(requestedAgentId, fetchFn);
      return res.json(result);
    } catch (err) {
      const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
      const status = typeof errObj.statusCode === 'number' ? errObj.statusCode : 500;
      const code = typeof errObj.code === 'string' ? errObj.code : 'ELEVENLABS_TOKEN_ERROR';
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al generar el token WebRTC para ElevenLabs Agents.';
      console.warn('[GET /api/elevenlabs/conversation-token]', status, code);
      return res.status(status >= 400 ? status : 500).json({ ok: false, error: msg, code });
    }
  });

  app.get('/api/elevenlabs/conversations', async (_req, res) => {
    try {
      const conversations = await getConvaiHistory();
      return res.json({ ok: true, conversations });
    } catch (err) {
      console.error('[GET /api/elevenlabs/conversations]', err);
      return res
        .status(500)
        .json({ ok: false, error: 'No se pudo cargar el historial de llamadas en vivo.' });
    }
  });

  app.post('/api/elevenlabs/conversations', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const rawConversationId =
        typeof body.conversationId === 'string' ? body.conversationId.trim().slice(0, 120) : '';
      const rawAgentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
      const cleanAgentId =
        normalizeElevenLabsAgentId(rawAgentId) || getConfiguredElevenLabsAgentId() || '';

      if (!rawConversationId || !cleanAgentId) {
        return res.status(400).json({
          ok: false,
          error: 'Se requiere conversationId y un agentId válido para guardar la llamada.',
        });
      }

      const rawTranscript = Array.isArray(body.transcript) ? body.transcript : [];
      const transcript: ConvaiTranscriptEntry[] = rawTranscript
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === 'object' && item !== null && typeof item.text === 'string'
        )
        .slice(0, 200)
        .map((item, idx): ConvaiTranscriptEntry => {
          const kind: ConvaiTranscriptEntry['kind'] =
            item.kind === 'user' || item.kind === 'tool' ? item.kind : 'agent';
          const toolStatus: ConvaiTranscriptEntry['toolStatus'] =
            item.toolStatus === 'running' || item.toolStatus === 'ok' || item.toolStatus === 'error'
              ? item.toolStatus
              : undefined;
          return {
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim().slice(0, 100)
                : `entry-${idx}`,
            kind,
            text: String(item.text).trim().slice(0, 2000),
            timestampSec:
              typeof item.timestampSec === 'number' && Number.isFinite(item.timestampSec)
                ? Math.max(0, Math.round(item.timestampSec))
                : 0,
            toolName:
              typeof item.toolName === 'string' ? item.toolName.trim().slice(0, 80) : undefined,
            toolStatus,
          };
        })
        .filter((entry) => entry.text.length > 0);

      const allowedScenarios = new Set<string>([
        'pedido_demorado',
        'producto_faltante',
        'cambio_direccion',
        'pago_rechazado',
        'repartidor_en_puerta',
      ]);
      const scenarioId =
        typeof body.scenarioId === 'string' && allowedScenarios.has(body.scenarioId)
          ? (body.scenarioId as DeliveryScenarioId)
          : undefined;

      const record: ConvaiConversationRecord = {
        id: sanitizeId(rawConversationId) || `conv-${crypto.randomUUID()}`,
        conversationId: rawConversationId,
        agentId: cleanAgentId,
        connectionMode: body.connectionMode === 'websocket' ? 'websocket' : 'webrtc',
        scenarioId,
        orderCode:
          typeof body.orderCode === 'string' ? body.orderCode.trim().slice(0, 40) : undefined,
        durationSec:
          typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
            ? Math.max(0, Math.round(body.durationSec))
            : 0,
        status:
          body.status === 'error' || body.status === 'interrupted' ? body.status : 'completed',
        transcript,
        createdAt: new Date().toISOString(),
      };

      const saved = await saveConvaiHistory(record);
      return res.status(201).json({ ok: true, conversation: saved });
    } catch (err) {
      console.error('[POST /api/elevenlabs/conversations]', err);
      return res
        .status(500)
        .json({ ok: false, error: 'No se pudo guardar la transcripción de la llamada.' });
    }
  });

  app.delete('/api/elevenlabs/conversations/:id', async (req, res) => {
    try {
      const removed = await deleteConvaiHistory(req.params.id);
      if (!removed) {
        return res.status(404).json({ ok: false, error: 'Conversación no encontrada.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/elevenlabs/conversations/:id]', err);
      return res
        .status(500)
        .json({ ok: false, error: 'No se pudo eliminar la conversación.' });
    }
  });

  app.get('/api/elevenlabs/convai/signed-url', async (req, res) => {
    try {
      const requestedAgentId =
        typeof req.query.agentId === 'string' && req.query.agentId.trim()
          ? req.query.agentId
          : typeof req.query.agent_id === 'string' && req.query.agent_id.trim()
            ? req.query.agent_id
            : process.env.ELEVENLABS_AGENT_ID?.trim() || DEFAULT_ELEVENLABS_AGENT_ID;

      const normalized = normalizeElevenLabsAgentId(requestedAgentId);
      if (!normalized) {
        return res.status(400).json({
          ok: false,
          error: 'El Agent ID de ElevenLabs debe comenzar con "agent_".',
        });
      }

      const result = await getConvaiSignedUrl(normalized, fetchFn);
      return res.json(result);
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 500;
      const msg =
        err instanceof Error ? err.message : 'Error al generar acceso al agente de ElevenLabs.';
      console.error('[GET /api/elevenlabs/convai/signed-url]', err);
      return res.status(status >= 400 ? status : 500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/tts/elevenlabs', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        voiceLabel?: unknown;
        text?: unknown;
        title?: unknown;
        modelId?: unknown;
        voiceSettings?: unknown;
      };

      const voiceId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
      const text = typeof body.text === 'string' ? body.text : '';
      const currentPresets = await getPresets();
      const matchedPreset = currentPresets.find((p) => p.voiceId === voiceId);
      const voiceLabel =
        typeof body.voiceLabel === 'string' && body.voiceLabel.trim()
          ? body.voiceLabel.trim().slice(0, 80)
          : matchedPreset?.label ?? `ElevenLabs · ${voiceId.slice(0, 10)}`;
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : 'Locución ElevenLabs';

      const validation = validateElevenLabsTtsInput(text, voiceId);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error, code: 'INVALID_INPUT' });
      }

      const modelId = normalizeElevenLabsModel(body.modelId);
      const settings = normalizeElevenLabsSettings(body.voiceSettings);

      const { mp3Buffer, latencyMs } = await synthesizeElevenLabsSpeech(
        {
          text: text.trim(),
          voiceId,
          modelId,
          settings,
          presetLabel: matchedPreset?.label ?? voiceLabel,
        },
        fetchFn
      );

      const durationSec = estimateMp3DurationSec(mp3Buffer.byteLength);
      const clip = await saveClipAudio(
        mp3Buffer,
        {
          mode: 'single',
          engine: 'elevenlabs',
          voiceId,
          voiceName: voiceLabel,
          title,
          textPreview: text.trim().slice(0, 140),
          durationSec,
          latencyMs,
          model: modelId,
        },
        'mp3'
      );

      return res.json({ clip });
    } catch (err) {
      const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
      const status = typeof errObj.statusCode === 'number' ? errObj.statusCode : 500;
      const code = typeof errObj.code === 'string' ? errObj.code : 'ELEVENLABS_ERROR';
      const failedVoiceId = typeof errObj.voiceId === 'string' ? errObj.voiceId : undefined;
      const msg = err instanceof Error ? err.message : 'Error al sintetizar con ElevenLabs.';
      console.warn('[POST /api/tts/elevenlabs]', status, code);
      return res.status(status >= 400 ? status : 500).json({
        error: msg,
        code,
        ...(failedVoiceId ? { voiceId: failedVoiceId } : {}),
      });
    }
  });

  app.post('/api/tts/chatterbox', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        text?: unknown;
        title?: unknown;
        emotion?: unknown;
        mood?: unknown;
        personalityArchetype?: unknown;
        contextScenario?: unknown;
        chatterboxSettings?: unknown;
      };

      const voiceId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
      const text = typeof body.text === 'string' ? body.text : '';
      const validation = validateChatterboxTtsInput(text, voiceId);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const voice = await findVoiceById(voiceId);
      if (!voice) {
        return res.status(404).json({ error: 'No se encontró el perfil de voz clonada.' });
      }

      let referenceAudioBuffer: Buffer | undefined;
      let referenceMimeType: string | undefined;
      if (voice.sampleAudioUrl) {
        const sample = await readSampleAudio(path.basename(voice.sampleAudioUrl));
        if (sample) {
          referenceAudioBuffer = sample.buffer;
          referenceMimeType = sample.contentType;
        }
      }

      if (!referenceAudioBuffer) {
        return res.status(400).json({
          error:
            'Este perfil no tiene una muestra de audio (.wav) guardada para clonar en Chatterbox. Creá o subí una muestra en "Clonación de Voz".',
        });
      }

      const settings = body.chatterboxSettings
        ? normalizeChatterboxSettings(body.chatterboxSettings)
        : voice.chatterboxSettings ??
          computeChatterboxSettingsFromProfile({
            personalityArchetype:
              (typeof body.personalityArchetype === 'string'
                ? (body.personalityArchetype as PersonalityArchetypeId)
                : voice.personalityArchetype) ?? 'empatica_contenedora',
            contextScenario:
              (typeof body.contextScenario === 'string'
                ? (body.contextScenario as ContextScenarioId)
                : voice.contextScenario) ?? 'atencion_reclamos',
            emotion:
              (typeof body.emotion === 'string'
                ? (body.emotion as ChatterboxEmotionId)
                : voice.emotion) ?? 'empatica',
            mood:
              (typeof body.mood === 'string'
                ? (body.mood as ChatterboxMoodId)
                : voice.mood) ?? 'equilibrado',
            language: 'es' as ChatterboxLanguage,
          });

      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : `${voice.name} · Chatterbox`;

      const { wavBuffer, latencyMs, modelUsed } = await synthesizeChatterboxSpeech({
        text: text.trim(),
        referenceAudioBuffer,
        referenceMimeType,
        voiceName: voice.name,
        settings,
      });

      const durationSec = estimateWavDurationSec(wavBuffer.byteLength);
      const clip = await saveClipAudio(
        wavBuffer,
        {
          mode: 'single',
          engine: 'chatterbox',
          voiceId: voice.id,
          voiceName: `${voice.name} (Chatterbox)`,
          title,
          textPreview: text.trim().slice(0, 140),
          durationSec,
          latencyMs,
          model: modelUsed,
        },
        'wav'
      );

      return res.json({ clip, settings });
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 500;
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : 'CHATTERBOX_ERROR';
      const msg = err instanceof Error ? err.message : 'Error al sintetizar con Chatterbox.';
      console.warn('[POST /api/tts/chatterbox]', status, msg);
      return res.status(status >= 400 ? status : 500).json({ error: msg, code });
    }
  });

  app.get('/v1/audio/voices', async (req, res) => {
    if (!verifySillyTavernToken(req)) {
      return res.status(401).json({
        error: { message: 'Token Bearer inválido o faltante (VOZSUR_API_TOKEN).' },
      });
    }
    try {
      const [voices, presets] = await Promise.all([getCatalogVoices(), getPresets()]);
      const presetAliases = ['valeria', 'barbie', 'navy', 'melisa', 'cami', 'carol'];

      let accountVoices: ElevenLabsAccountVoice[] | null = null;
      let elevenlabsCatalogStatus:
        | 'ok'
        | 'missing_voices_read'
        | 'invalid_key'
        | 'unconfigured'
        | 'error' = isElevenLabsConfigured() ? 'error' : 'unconfigured';

      if (isElevenLabsConfigured()) {
        try {
          accountVoices = await listElevenLabsAccountVoices(fetchFn);
          elevenlabsCatalogStatus = 'ok';
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code)
              : '';
          if (code === 'ELEVENLABS_MISSING_VOICES_READ') {
            elevenlabsCatalogStatus = 'missing_voices_read';
          } else if (code === 'ELEVENLABS_INVALID_API_KEY') {
            elevenlabsCatalogStatus = 'invalid_key';
          } else {
            elevenlabsCatalogStatus = 'error';
          }
        }
      }

      const accountIdSet = accountVoices
        ? new Set(accountVoices.map((av) => av.voiceId))
        : null;

      const presetEntries = presets.map((p) => ({
        id: presetAliases[p.slot - 1] ?? `preset-${p.slot}`,
        name: p.label,
        engine: 'elevenlabs' as const,
        voiceId: p.voiceId,
        modelId: p.modelId,
        source: 'preset' as const,
        inAccount: accountIdSet ? accountIdSet.has(p.voiceId) : null,
      }));

      const accountEntries = (accountVoices ?? []).map((av) => ({
        id: av.voiceId,
        name: `${av.name} (Cuenta ElevenLabs)`,
        engine: 'elevenlabs' as const,
        voiceId: av.voiceId,
        category: av.category,
        source: 'account' as const,
      }));

      return res.json({
        elevenlabsCatalogStatus,
        voices: [
          ...presetEntries,
          ...accountEntries,
          ...voices.map((v) => ({
            id: v.id,
            name: v.name,
            engine: v.cloningEngine === 'chatterbox' ? 'chatterbox' : 'gemini',
            region: v.region,
          })),
        ],
      });
    } catch (err) {
      console.error('[GET /v1/audio/voices]', err);
      return res.status(500).json({ error: { message: 'No se pudo listar las voces disponibles.' } });
    }
  });

  app.post('/v1/audio/speech', async (req, res) => {
    if (!verifySillyTavernToken(req)) {
      return res.status(401).json({
        error: { message: 'Token Bearer inválido o faltante (VOZSUR_API_TOKEN).' },
      });
    }

    try {
      const body = req.body as {
        input?: unknown;
        voice?: unknown;
        model?: unknown;
        instructions?: unknown;
        intention?: unknown;
      };

      const input = typeof body.input === 'string' ? body.input.trim() : '';
      if (!input || input.length > 4000) {
        return res.status(400).json({
          error: { message: 'El campo "input" debe tener entre 1 y 4.000 caracteres.' },
        });
      }

      const voiceParam = typeof body.voice === 'string' ? body.voice.trim() : '';
      const modelParam = typeof body.model === 'string' ? body.model.trim() : '';
      const instructions =
        typeof body.instructions === 'string' ? body.instructions.trim().slice(0, 300) : '';
      const intentionId: VoiceIntentionId =
        typeof body.intention === 'string' && ALLOWED_INTENTIONS.has(body.intention)
          ? (body.intention as VoiceIntentionId)
          : 'atencion_empatica';

      const presets = await getPresets();
      const target = resolveSillyTavernVoice(voiceParam, modelParam, presets);

      if (target.engine === 'elevenlabs') {
        if (target.invalidVoiceId) {
          return res.status(400).json({
            error: {
              message: `El Voice ID "${target.voiceId}" no es válido para ElevenLabs. Asigná un voice_id real desde "Prompts & ElevenLabs" o PUT /api/elevenlabs/presets.`,
              code: 'INVALID_VOICE_ID',
              voice_id: target.voiceId,
            },
          });
        }
        const intention = getIntentionById(intentionId);
        const { mp3Buffer } = await synthesizeElevenLabsSpeech(
          {
            text: input,
            voiceId: target.voiceId,
            modelId: target.modelId,
            settings: intention.elevenLabsDefaults,
            presetLabel: target.label,
          },
          fetchFn
        );
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(mp3Buffer.byteLength));
        res.setHeader('Cache-Control', 'no-store');
        return res.send(mp3Buffer);
      }

      const voices = await getCatalogVoices();
      const profile = voices.find((v) => v.id === target.voiceId) ?? voices[0];
      if (!profile) {
        return res.status(404).json({ error: { message: 'Perfil de voz no encontrado.' } });
      }

      if (
        (profile.cloningEngine === 'chatterbox' || modelParam.toLowerCase() === 'chatterbox') &&
        profile.sampleAudioUrl &&
        isChatterboxConfigured()
      ) {
        const sample = await readSampleAudio(path.basename(profile.sampleAudioUrl));
        if (sample) {
          const { wavBuffer } = await synthesizeChatterboxSpeech({
            text: input,
            referenceAudioBuffer: sample.buffer,
            referenceMimeType: sample.contentType,
            voiceName: profile.name,
            settings:
              profile.chatterboxSettings ??
              computeChatterboxSettingsFromProfile({
                personalityArchetype: profile.personalityArchetype,
                contextScenario: profile.contextScenario,
                emotion: profile.emotion,
                mood: profile.mood,
                language: 'es',
              }),
          });
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('Content-Length', String(wavBuffer.byteLength));
          res.setHeader('Cache-Control', 'no-store');
          return res.send(wavBuffer);
        }
      }

      const style = buildStyleDirective(profile, {
        pace: 'natural',
        warmth: 'equilibrada',
        environment: 'estudio',
        intentionId,
        customDirection: instructions,
      });

      const { wavBuffer } = await synthesizeSingleSpeech({
        text: input,
        style,
        voiceName: profile.baseVoice,
        preferLite: true,
      });
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(wavBuffer);
    } catch (err) {
      const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
      const hasExplicitStatus = typeof errObj.statusCode === 'number' && errObj.statusCode >= 400;
      const mapped = hasExplicitStatus ? null : mapGeminiError(err);
      const status = hasExplicitStatus ? Number(errObj.statusCode) : mapped!.status;
      const code = typeof errObj.code === 'string' ? errObj.code : mapped?.code;
      const failedVoiceId = typeof errObj.voiceId === 'string' ? errObj.voiceId : undefined;
      const msg =
        hasExplicitStatus && err instanceof Error
          ? err.message
          : err instanceof Error && !err.message.startsWith('{')
            ? err.message
            : mapped?.message || 'Error interno en síntesis de voz.';
      console.warn('[POST /v1/audio/speech]', status, code ?? 'ERROR');
      return res.status(status >= 400 ? status : 500).json({
        error: {
          message: msg,
          ...(code ? { code } : {}),
          ...(failedVoiceId ? { voice_id: failedVoiceId } : {}),
        },
      });
    }
  });

  app.post('/api/prompts/build', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        intentionId?: unknown;
        needPreset?: unknown;
        goal?: unknown;
        audienceProfile?: unknown;
        speechRules?: unknown;
        extraNotes?: unknown;
      };

      const voiceId = typeof body.voiceId === 'string' ? body.voiceId : '';
      const voice = voiceId ? await findVoiceById(voiceId) : undefined;
      const intentionId =
        typeof body.intentionId === 'string' && ALLOWED_INTENTIONS.has(body.intentionId)
          ? (body.intentionId as VoiceIntentionId)
          : 'atencion_empatica';
      const intention = getIntentionById(intentionId);

      const needPreset =
        typeof body.needPreset === 'string' && body.needPreset.trim()
          ? body.needPreset.trim().slice(0, 80)
          : 'Atención general';
      const goal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 500) : '';
      const audienceProfile =
        typeof body.audienceProfile === 'string' ? body.audienceProfile.trim().slice(0, 250) : '';
      const speechRules = Array.isArray(body.speechRules)
        ? body.speechRules.filter((r): r is string => typeof r === 'string').slice(0, 10)
        : [];
      const extraNotes =
        typeof body.extraNotes === 'string' ? body.extraNotes.trim().slice(0, 400) : '';

      const result = await refineVoicePromptWithGemini({
        voiceName: voice?.name ?? 'Agente Femenina Argentina',
        region: voice?.region ?? 'Buenos Aires (Rioplatense)',
        department: voice?.department ?? 'Atención al Cliente',
        intentionLabel: intention.label,
        needPreset,
        goal,
        audienceProfile,
        speechRules,
        extraNotes,
      });

      return res.json(result);
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[POST /api/prompts/build]', err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/tts/dialogue', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        clientVoiceName?: unknown;
        title?: unknown;
        lines?: unknown;
        overrides?: unknown;
      };

      const voiceId = typeof body.voiceId === 'string' ? body.voiceId : '';
      const rawLines = Array.isArray(body.lines) ? body.lines : [];
      const lines: DialogueLine[] = rawLines
        .filter((item): item is { speaker?: unknown; text?: unknown } => typeof item === 'object' && item !== null)
        .map((item) => ({
          speaker: item.speaker === 'Cliente' ? 'Cliente' : 'Agente',
          text: typeof item.text === 'string' ? item.text : '',
        }));

      const validation = validateDialogueInput(lines, voiceId);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const voice = await findVoiceById(voiceId);
      if (!voice) {
        return res.status(404).json({ error: 'No se encontró la voz argentina seleccionada.' });
      }

      const clientVoiceName: GeminiVoiceName =
        typeof body.clientVoiceName === 'string' && isValidGeminiVoice(body.clientVoiceName)
          ? body.clientVoiceName
          : 'Puck';

      const overrides = normalizeOverrides(body.overrides);
      const agentStyle = buildStyleDirective(voice, overrides);
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : 'Simulación de Llamada Dual';

      const { wavBuffer, latencyMs } = await synthesizeDialogueSpeech({
        lines,
        agentStyle,
        agentVoiceName: voice.baseVoice,
        clientVoiceName,
      });

      const durationSec = estimateWavDurationSec(wavBuffer.byteLength);
      const firstLine = lines.find((l) => l.text.trim())?.text.trim() ?? '';
      const clip = await saveClipAudio(wavBuffer, {
        mode: 'dialogue',
        voiceId: voice.id,
        voiceName: `${voice.name} + Cliente (${clientVoiceName})`,
        title,
        textPreview: firstLine.slice(0, 140),
        durationSec,
        latencyMs,
        model: 'gemini-3.8-flash-tts',
      });

      return res.json({ clip, styleDirective: agentStyle });
    } catch (err) {
      const mapped = mapGeminiError(err);
      if (mapped.status === 429 || mapped.status === 403 || mapped.status === 503) {
        console.warn('[POST /api/tts/dialogue]', mapped.code, mapped.message);
      } else {
        console.error('[POST /api/tts/dialogue]', err);
      }
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/qa/batch', async (req, res) => {
    try {
      const body = req.body as {
        voiceId?: unknown;
        phrases?: unknown;
        overrides?: unknown;
      };
      const voiceId = typeof body.voiceId === 'string' ? body.voiceId : '';
      const voice = await findVoiceById(voiceId);
      if (!voice) {
        return res.status(404).json({ error: 'Seleccioná un perfil de voz válido.' });
      }

      const rawPhrases = Array.isArray(body.phrases) ? body.phrases.slice(0, 4) : [];
      if (rawPhrases.length === 0) {
        return res.status(400).json({ error: 'Incluí al menos una frase para ejecutar la suite QA.' });
      }

      const overrides = normalizeOverrides(body.overrides);
      const style = buildStyleDirective(voice, overrides);

      const results = [];
      for (const item of rawPhrases) {
        const obj = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
        const id = typeof obj.id === 'string' ? obj.id : crypto.randomUUID();
        const label = typeof obj.label === 'string' ? obj.label : 'Frase QA';
        const text = typeof obj.text === 'string' ? obj.text.trim() : '';

        if (!text) {
          results.push({ id, label, text, status: 'error', error: 'Frase vacía.' });
          continue;
        }

        try {
          const { wavBuffer, latencyMs, modelUsed } = await synthesizeSingleSpeech({
            text,
            style,
            voiceName: voice.baseVoice,
            preferLite: true,
          });
          const durationSec = estimateWavDurationSec(wavBuffer.byteLength);
          const clip = await saveClipAudio(wavBuffer, {
            mode: 'qa_batch',
            voiceId: voice.id,
            voiceName: voice.name,
            title: `QA · ${label}`,
            textPreview: text.slice(0, 140),
            durationSec,
            latencyMs,
            model: modelUsed,
          });
          results.push({
            id,
            label,
            text,
            status: 'ok',
            audioUrl: clip.audioUrl,
            durationSec,
            latencyMs,
          });
        } catch (phraseErr) {
          const mapped = mapGeminiError(phraseErr);
          results.push({
            id,
            label,
            text,
            status: 'error',
            error: mapped.message,
          });
        }
      }

      return res.json({ results });
    } catch (err) {
      const mapped = mapGeminiError(err);
      console.error('[POST /api/qa/batch]', err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.get('/api/clips', async (_req, res) => {
    try {
      const clips = await listClips();
      return res.json({ clips });
    } catch (err) {
      console.error('[GET /api/clips]', err);
      return res.status(500).json({ error: 'No se pudo cargar el historial de clips.' });
    }
  });

  app.get('/api/clips/:filename', async (req, res) => {
    try {
      const clipAudio = await readClipAudio(req.params.filename);
      if (!clipAudio) {
        return res.status(404).json({ error: 'Clip de audio no encontrado.' });
      }
      res.setHeader('Content-Type', clipAudio.contentType);
      res.setHeader('Content-Length', String(clipAudio.buffer.byteLength));
      return res.send(clipAudio.buffer);
    } catch (err) {
      console.error('[GET /api/clips/:filename]', err);
      return res.status(500).json({ error: 'Error al leer el clip de audio.' });
    }
  });

  app.delete('/api/clips/:id', async (req, res) => {
    try {
      const deleted = await removeClip(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Clip no encontrado.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/clips/:id]', err);
      return res.status(500).json({ error: 'Error al eliminar el clip.' });
    }
  });

  app.get('/api/samples/:filename', async (req, res) => {
    try {
      const sample = await readSampleAudio(req.params.filename);
      if (!sample) {
        return res.status(404).json({ error: 'Muestra de voz no encontrada.' });
      }
      res.setHeader('Content-Type', sample.contentType);
      res.setHeader('Content-Length', String(sample.buffer.byteLength));
      return res.send(sample.buffer);
    } catch (err) {
      console.error('[GET /api/samples/:filename]', err);
      return res.status(500).json({ error: 'Error al leer la muestra de voz.' });
    }
  });

  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint API no encontrado.' });
  });

  app.use('/v1', (_req, res) => {
    return res.status(404).json({ error: { message: 'Endpoint OpenAI-compatible no encontrado.' } });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) return next(err);
      const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string };
      if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
        return res.status(413).json({
          error:
            'El archivo o payload de audio supera el límite permitido por el servidor (25 MB). Recortá la muestra a 5–15 segundos.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }
      if (err instanceof SyntaxError && (errObj?.status === 400 || errObj?.statusCode === 400)) {
        return res.status(400).json({ error: 'El cuerpo JSON de la solicitud es inválido.', code: 'BAD_JSON' });
      }
      if (req.path.startsWith('/api') || req.path.startsWith('/v1')) {
        console.error('[Express API Error]', err);
        return res.status(errObj?.statusCode || errObj?.status || 500).json({
          error: errObj?.message || 'Error interno del servidor.',
        });
      }
      return next(err);
    }
  );

  return app;
}

async function startServer() {
  const app = createApiApp();
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `VozSur Studio server running on http://0.0.0.0:${PORT} (storage: ${isSupabaseConfigured() ? 'supabase' : 'local'})`
    );
  });
}

function isRunningAsMainModule(): boolean {
  if (typeof process === 'undefined' || !Array.isArray(process.argv) || !process.argv[1]) {
    return false;
  }
  try {
    return (
      fs.realpathSync(path.resolve(process.argv[1])) ===
      fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isRunningAsMainModule()) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
