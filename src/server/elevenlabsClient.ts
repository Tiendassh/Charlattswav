import type {
  ElevenLabsAccountVoice,
  ElevenLabsModelId,
  ElevenLabsVoiceSettings,
} from '../types/voice.ts';
import { isValidElevenLabsVoiceId } from '../utils/voiceLogic.ts';

const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1';

const ALLOWED_MODELS: ReadonlySet<string> = new Set([
  'eleven_multilingual_v2',
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
  'eleven_v4',
]);

export function getConfiguredElevenLabsApiKey(): string | null {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) return null;
  if (key === 'MY_ELEVENLABS_API_KEY' || key.includes('YOUR_ELEVENLABS')) return null;
  if (key.length < 12) return null;
  return key;
}

export function isElevenLabsConfigured(): boolean {
  return Boolean(getConfiguredElevenLabsApiKey());
}

function getElevenLabsApiKey(): string {
  const key = getConfiguredElevenLabsApiKey();
  if (!key) {
    throw Object.assign(
      new Error(
        'Falta configurar ELEVENLABS_API_KEY en el entorno del servidor (Render Environment / .env).'
      ),
      { statusCode: 500, code: 'MISSING_ELEVENLABS_KEY' }
    );
  }
  return key;
}

export interface ElevenLabsParsedError {
  errorStatus?: string;
  message: string;
}

export function parseElevenLabsErrorBody(rawBody: string, httpStatus: number): ElevenLabsParsedError {
  try {
    const parsed = JSON.parse(rawBody) as {
      detail?: { status?: unknown; message?: unknown } | string;
    };
    if (typeof parsed.detail === 'object' && parsed.detail !== null) {
      const errorStatus =
        typeof parsed.detail.status === 'string' ? parsed.detail.status : undefined;
      const message =
        typeof parsed.detail.message === 'string'
          ? parsed.detail.message.slice(0, 220)
          : errorStatus || `HTTP ${httpStatus}`;
      return { errorStatus, message };
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      return { message: parsed.detail.trim().slice(0, 220) };
    }
  } catch {
    // Ignore non-JSON body
  }
  return { message: rawBody.slice(0, 180) || `HTTP ${httpStatus}` };
}

function clampUnit(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

export function normalizeElevenLabsSettings(raw: unknown): ElevenLabsVoiceSettings {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    stability: clampUnit(obj.stability, 0.58),
    similarityBoost: clampUnit(obj.similarityBoost, 0.78),
    style: clampUnit(obj.style, 0.35),
    useSpeakerBoost: typeof obj.useSpeakerBoost === 'boolean' ? obj.useSpeakerBoost : true,
  };
}

export function normalizeElevenLabsModel(raw: unknown): ElevenLabsModelId {
  return typeof raw === 'string' && ALLOWED_MODELS.has(raw)
    ? (raw as ElevenLabsModelId)
    : 'eleven_multilingual_v2';
}

export async function synthesizeElevenLabsSpeech(
  params: {
    text: string;
    voiceId: string;
    modelId: ElevenLabsModelId;
    settings: ElevenLabsVoiceSettings;
    presetLabel?: string;
  },
  fetchFn: typeof fetch = fetch
): Promise<{ mp3Buffer: Buffer; latencyMs: number }> {
  const apiKey = getElevenLabsApiKey();
  const cleanVoiceId = params.voiceId.trim();
  const labelHint = params.presetLabel ? ` (${params.presetLabel})` : '';
  if (!isValidElevenLabsVoiceId(cleanVoiceId)) {
    throw Object.assign(
      new Error(
        `El Voice ID "${cleanVoiceId || '(vacío)'}"${labelHint} de ElevenLabs no es válido. Asigná un voice_id real desde "Prompts & ElevenLabs" o PUT /api/elevenlabs/presets.`
      ),
      {
        statusCode: 400,
        code: 'INVALID_VOICE_ID',
        voiceId: cleanVoiceId,
      }
    );
  }

  const startedAt = Date.now();
  const url = `${ELEVENLABS_BASE_URL}/text-to-speech/${encodeURIComponent(cleanVoiceId)}?output_format=mp3_44100_128`;

  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: params.text.trim(),
      model_id: params.modelId,
      voice_settings: {
        stability: params.settings.stability,
        similarity_boost: params.settings.similarityBoost,
        style: params.settings.style,
        use_speaker_boost: params.settings.useSpeakerBoost,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const parsed = parseElevenLabsErrorBody(errText, res.status);
    const errStatus = parsed.errorStatus ?? '';

    if (res.status === 404 || errStatus === 'voice_not_found') {
      throw Object.assign(
        new Error(
          `El Voice ID "${cleanVoiceId}"${labelHint} no existe en la cuenta actual de ElevenLabs (puede pertenecer a la cuenta anterior). Sincronizá las voces de tu cuenta nueva en "Prompts & ElevenLabs" y reasigná ese slot o envialo vía PUT /api/elevenlabs/presets.`
        ),
        {
          statusCode: 404,
          code: 'ELEVENLABS_VOICE_NOT_FOUND',
          voiceId: cleanVoiceId,
          presetLabel: params.presetLabel,
        }
      );
    }

    if (res.status === 401 || res.status === 403) {
      if (errStatus === 'invalid_api_key') {
        throw Object.assign(
          new Error(
            'La clave ELEVENLABS_API_KEY es inválida o fue revocada. Actualizala en las variables de entorno de Render con la clave de tu cuenta nueva.'
          ),
          { statusCode: 401, code: 'ELEVENLABS_INVALID_API_KEY' }
        );
      }

      if (errStatus === 'missing_permissions' && /text_to_speech/i.test(parsed.message)) {
        throw Object.assign(
          new Error(
            'La clave ELEVENLABS_API_KEY no tiene permiso de síntesis (text_to_speech) en ElevenLabs.'
          ),
          { statusCode: 403, code: 'ELEVENLABS_MISSING_TTS_PERMISSION' }
        );
      }

      throw Object.assign(
        new Error(
          `No estás autorizado a usar el Voice ID "${cleanVoiceId}"${labelHint} en la cuenta actual de ElevenLabs (${errStatus || `HTTP ${res.status}`}). Reasignalo por una voz disponible de tu cuenta actual en "Prompts & ElevenLabs" o vía PUT /api/elevenlabs/presets.`
        ),
        {
          statusCode: 403,
          code: 'ELEVENLABS_VOICE_UNAUTHORIZED',
          voiceId: cleanVoiceId,
          presetLabel: params.presetLabel,
        }
      );
    }

    if (res.status === 429) {
      throw Object.assign(
        new Error('Se alcanzó el límite de cuota o concurrencia de ElevenLabs.'),
        { statusCode: 429, code: 'ELEVENLABS_QUOTA', voiceId: cleanVoiceId }
      );
    }

    throw Object.assign(
      new Error(
        `Error de ElevenLabs (${res.status}) al usar "${cleanVoiceId}"${labelHint}: ${parsed.message}`
      ),
      {
        statusCode: res.status >= 400 ? res.status : 502,
        code: 'ELEVENLABS_ERROR',
        voiceId: cleanVoiceId,
      }
    );
  }

  const arrayBuffer = await res.arrayBuffer();
  return {
    mp3Buffer: Buffer.from(arrayBuffer),
    latencyMs: Date.now() - startedAt,
  };
}

export async function listElevenLabsAccountVoices(
  fetchFn: typeof fetch = fetch
): Promise<ElevenLabsAccountVoice[]> {
  const apiKey = getElevenLabsApiKey();
  const res = await fetchFn(`${ELEVENLABS_BASE_URL}/voices`, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const parsed = parseElevenLabsErrorBody(errText, res.status);
    if ((res.status === 401 || res.status === 403) && parsed.errorStatus === 'missing_permissions') {
      throw Object.assign(
        new Error(
          'La clave ELEVENLABS_API_KEY no tiene permiso voices_read para listar las voces de la cuenta. La síntesis TTS puede seguir funcionando si ingresás un voice_id válido manualmente o si habilitás voices_read en ElevenLabs.'
        ),
        {
          statusCode: 403,
          code: 'ELEVENLABS_MISSING_VOICES_READ',
          missingPermission: 'voices_read',
        }
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw Object.assign(
        new Error(
          'La clave ELEVENLABS_API_KEY es inválida o fue rechazada por ElevenLabs. Verificá la variable ELEVENLABS_API_KEY en Render.'
        ),
        {
          statusCode: res.status,
          code: 'ELEVENLABS_INVALID_API_KEY',
        }
      );
    }
    throw Object.assign(
      new Error(`No se pudo obtener el catálogo de voces desde ElevenLabs (${parsed.message}).`),
      { statusCode: res.status >= 400 ? res.status : 502, code: 'ELEVENLABS_LIST_ERROR' }
    );
  }

  const data = (await res.json()) as {
    voices?: Array<{
      voice_id?: string;
      name?: string;
      category?: string;
      labels?: Record<string, string>;
      preview_url?: string;
    }>;
  };

  return (data.voices ?? [])
    .filter((v): v is { voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string } =>
      Boolean(v.voice_id && v.name)
    )
    .slice(0, 100)
    .map((v) => ({
      voiceId: v.voice_id,
      name: v.name,
      category: v.category ?? 'custom',
      accent: v.labels?.accent,
      language: v.labels?.language,
      previewUrl: v.preview_url,
    }));
}

export const DEFAULT_ELEVENLABS_AGENT_ID = 'agent_3701m91zqcmde6w90mdfx47r22x3';

export function normalizeElevenLabsAgentId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^agent_[a-zA-Z0-9_-]{6,80}$/.test(trimmed)) return null;
  return trimmed;
}

export function getConfiguredElevenLabsAgentId(): string | null {
  const raw = process.env.ELEVENLABS_AGENT_ID?.trim();
  if (!raw) return null;
  return normalizeElevenLabsAgentId(raw);
}

export async function getConvaiConversationToken(
  agentId: string | undefined,
  fetchFn: typeof fetch = fetch
): Promise<{
  ok: true;
  agentId: string;
  token: string;
  transport: 'webrtc';
}> {
  const rawAgent =
    typeof agentId === 'string' && agentId.trim()
      ? agentId.trim()
      : process.env.ELEVENLABS_AGENT_ID?.trim() || '';

  const cleanAgentId = normalizeElevenLabsAgentId(rawAgent);
  if (!cleanAgentId) {
    throw Object.assign(
      new Error(
        rawAgent
          ? 'El Agent ID de ElevenLabs no es válido (debe comenzar con "agent_").'
          : 'Falta configurar ELEVENLABS_AGENT_ID en el entorno del servidor (Render / .env).'
      ),
      { statusCode: 400, code: rawAgent ? 'INVALID_AGENT_ID' : 'MISSING_AGENT_ID' }
    );
  }

  const apiKey = getConfiguredElevenLabsApiKey();
  if (!apiKey) {
    throw Object.assign(
      new Error(
        'Falta configurar ELEVENLABS_API_KEY en el servidor (Render / .env) para generar el token WebRTC.'
      ),
      { statusCode: 503, code: 'MISSING_ELEVENLABS_KEY' }
    );
  }

  const url = `${ELEVENLABS_BASE_URL}/convai/conversation/token?agent_id=${encodeURIComponent(cleanAgentId)}`;
  const res = await fetchFn(url, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const parsed = parseElevenLabsErrorBody(errText, res.status);
    const errStatus = parsed.errorStatus ?? '';

    if (res.status === 404) {
      throw Object.assign(
        new Error(
          `No se encontró el agente "${cleanAgentId}" en ElevenLabs. Verificá ELEVENLABS_AGENT_ID.`
        ),
        { statusCode: 404, code: 'ELEVENLABS_AGENT_NOT_FOUND' }
      );
    }

    if (res.status === 401 || res.status === 403) {
      if (errStatus === 'invalid_api_key') {
        throw Object.assign(
          new Error(
            'La clave ELEVENLABS_API_KEY es inválida o fue revocada en ElevenLabs.'
          ),
          { statusCode: 401, code: 'ELEVENLABS_INVALID_API_KEY' }
        );
      }

      throw Object.assign(
        new Error(
          'La clave ELEVENLABS_API_KEY no tiene permiso para iniciar llamadas con Agents (habilitá convai_write en ElevenLabs).'
        ),
        { statusCode: 403, code: 'ELEVENLABS_MISSING_CONVAI_PERMISSION' }
      );
    }

    throw Object.assign(
      new Error(
        `No se pudo obtener el token de conversación desde ElevenLabs (${parsed.message}).`
      ),
      { statusCode: 502, code: 'ELEVENLABS_TOKEN_ERROR' }
    );
  }

  const data = (await res.json()) as { token?: unknown };
  const token = typeof data.token === 'string' && data.token.trim() ? data.token.trim() : '';
  if (!token) {
    throw Object.assign(
      new Error('ElevenLabs no devolvió un token WebRTC válido para este agente.'),
      { statusCode: 502, code: 'ELEVENLABS_EMPTY_TOKEN' }
    );
  }

  return {
    ok: true,
    agentId: cleanAgentId,
    token,
    transport: 'webrtc',
  };
}

export async function getConvaiSignedUrl(
  agentId: string,
  fetchFn: typeof fetch = fetch
): Promise<{
  ok: true;
  agentId: string;
  signedUrl: string | null;
  fallbackToPublicAgent: boolean;
  reason?: string;
}> {
  const cleanAgentId = normalizeElevenLabsAgentId(agentId);
  if (!cleanAgentId) {
    throw Object.assign(
      new Error('El Agent ID de ElevenLabs no es válido (debe empezar con "agent_").'),
      { statusCode: 400, code: 'INVALID_AGENT_ID' }
    );
  }

  const apiKey = getConfiguredElevenLabsApiKey();
  if (!apiKey) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: 'missing_api_key',
    };
  }

  const url = `${ELEVENLABS_BASE_URL}/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(cleanAgentId)}`;
  const res = await fetchFn(url, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });

  if (res.status === 401 || res.status === 403) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: 'missing_convai_permission',
    };
  }

  if (res.status === 404) {
    throw Object.assign(
      new Error(`No se encontró el agente "${cleanAgentId}" en ElevenLabs.`),
      { statusCode: 404, code: 'ELEVENLABS_AGENT_NOT_FOUND' }
    );
  }

  if (!res.ok) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: `http_${res.status}`,
    };
  }

  const data = (await res.json()) as { signed_url?: string };
  const signedUrl = typeof data.signed_url === 'string' && data.signed_url.trim()
    ? data.signed_url.trim()
    : null;

  return {
    ok: true,
    agentId: cleanAgentId,
    signedUrl,
    fallbackToPublicAgent: !signedUrl,
  };
}


