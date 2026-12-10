import { GoogleGenAI } from '@google/genai';
import { getChatterboxStatus, getChatterboxUrl } from './chatterboxClient.ts';
import { getConfiguredElevenLabsApiKey } from './elevenlabsClient.ts';

export interface ServiceProbeResult {
  configured: boolean;
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  detail: string;
  meta?: Record<string, unknown>;
}

export interface ServicesHealthReport {
  ok: boolean;
  checkedAt: string;
  services: {
    gemini: ServiceProbeResult;
    elevenlabs: ServiceProbeResult;
    chatterbox: ServiceProbeResult;
  };
}

export function extractSafeElevenLabsError(
  status: number,
  rawBody: string
): { detail: string; errorStatus?: string } {
  try {
    const parsed = JSON.parse(rawBody) as {
      detail?: { status?: unknown; message?: unknown } | string;
    };
    if (typeof parsed.detail === 'object' && parsed.detail !== null) {
      const errStatus =
        typeof parsed.detail.status === 'string' ? parsed.detail.status : undefined;
      const msg =
        typeof parsed.detail.message === 'string' ? parsed.detail.message.slice(0, 180) : '';
      return {
        errorStatus: errStatus,
        detail: msg || (errStatus ? `ElevenLabs: ${errStatus}` : `HTTP ${status}`),
      };
    }
    if (typeof parsed.detail === 'string') {
      return { detail: parsed.detail.slice(0, 180) };
    }
  } catch {
    // Ignore non-JSON body
  }
  return { detail: `HTTP ${status} desde ElevenLabs.` };
}

export async function probeGeminiHealth(): Promise<ServiceProbeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      configured: false,
      ok: false,
      httpStatus: 500,
      latencyMs: 0,
      detail: 'Falta GEMINI_API_KEY en variables de entorno.',
    };
  }

  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    await ai.models.get({ model: 'gemini-4-hydrogen' });
    return {
      configured: true,
      ok: true,
      httpStatus: 200,
      latencyMs: Date.now() - startedAt,
      detail: 'Conexión OK con Gemini API.',
      meta: { model: 'gemini-4-hydrogen' },
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const httpStatus = raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')
      ? 403
      : raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')
        ? 429
        : raw.includes('404')
          ? 404
          : 502;
    return {
      configured: true,
      ok: false,
      httpStatus,
      latencyMs: Date.now() - startedAt,
      detail:
        httpStatus === 403
          ? 'GEMINI_API_KEY inválida o sin permisos.'
          : httpStatus === 429
            ? 'Cuota de Gemini agotada (429).'
            : 'Error al consultar Gemini API.',
    };
  }
}

export async function probeElevenLabsHealth(
  fetchFn: typeof fetch = fetch
): Promise<ServiceProbeResult> {
  const apiKey = getConfiguredElevenLabsApiKey();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      httpStatus: 500,
      latencyMs: 0,
      detail: 'Falta ELEVENLABS_API_KEY en variables de entorno.',
      meta: {
        state: 'missing_key',
        canSynthesize: false,
        canListVoices: false,
      },
    };
  }

  const startedAt = Date.now();

  try {
    const res = await fetchFn('https://api.elevenlabs.io/v1/voices', {
      method: 'GET',
      headers: {
        'xi-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { voices?: unknown[] };
      return {
        configured: true,
        ok: true,
        httpStatus: 200,
        latencyMs: Date.now() - startedAt,
        detail: 'Conexión OK con ElevenLabs API (síntesis y listado de voces habilitados).',
        meta: {
          state: 'connected',
          canSynthesize: true,
          canListVoices: true,
          voicesCount: Array.isArray(data.voices) ? data.voices.length : 0,
        },
      };
    }

    const body = await res.text().catch(() => '');
    const parsed = extractSafeElevenLabsError(res.status, body);

    if ((res.status === 401 || res.status === 403) && parsed.errorStatus === 'missing_permissions') {
      const modelsRes = await fetchFn('https://api.elevenlabs.io/v1/models', {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (modelsRes.ok) {
        return {
          configured: true,
          ok: true,
          httpStatus: 200,
          latencyMs: Date.now() - startedAt,
          detail:
            'Clave ELEVENLABS_API_KEY válida para síntesis TTS, pero sin permiso voices_read para listar voces de la cuenta.',
          meta: {
            state: 'missing_voices_read',
            scopedKey: true,
            missingVoicesRead: true,
            canSynthesize: true,
            canListVoices: false,
          },
        };
      }
      return {
        configured: true,
        ok: false,
        httpStatus: modelsRes.status,
        latencyMs: Date.now() - startedAt,
        detail: 'ELEVENLABS_API_KEY inválida o sin permisos.',
        meta: {
          state: 'invalid_key',
          canSynthesize: false,
          canListVoices: false,
        },
      };
    }

    return {
      configured: true,
      ok: false,
      httpStatus: res.status,
      latencyMs: Date.now() - startedAt,
      detail: parsed.detail,
      meta: {
        state: res.status === 401 || res.status === 403 ? 'invalid_key' : 'error',
        ...(parsed.errorStatus ? { errorStatus: parsed.errorStatus } : {}),
        canSynthesize: false,
        canListVoices: false,
      },
    };
  } catch (err) {
    const isTimeout =
      err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      configured: true,
      ok: false,
      httpStatus: isTimeout ? 504 : 502,
      latencyMs: Date.now() - startedAt,
      detail: isTimeout ? 'Timeout consultando ElevenLabs.' : 'Error de red con ElevenLabs.',
      meta: {
        state: isTimeout ? 'timeout' : 'network_error',
        canSynthesize: false,
        canListVoices: false,
      },
    };
  }
}

export async function probeChatterboxHealth(): Promise<ServiceProbeResult> {
  const status = getChatterboxStatus();
  if (!status.configured) {
    return {
      configured: false,
      ok: false,
      httpStatus: 503,
      latencyMs: 0,
      detail: 'Falta CHATTERBOX_API_URL o REPLICATE_API_TOKEN en variables de entorno.',
      meta: { backend: 'unconfigured' },
    };
  }

  const startedAt = Date.now();

  if (status.backend === 'self_hosted') {
    const baseUrl = getChatterboxUrl()!;
    const token = process.env.CHATTERBOX_API_TOKEN?.trim();
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

    try {
      const modelRes = await fetch(`${baseUrl}/api/model-info`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(6_000),
      });

      if (modelRes.ok) {
        const info = (await modelRes.json().catch(() => ({}))) as Record<string, unknown>;
        return {
          configured: true,
          ok: true,
          httpStatus: 200,
          latencyMs: Date.now() - startedAt,
          detail: 'Chatterbox TTS Server conectado.',
          meta: {
            backend: 'self_hosted',
            flavor: 'chatterbox_tts_server',
            device: info.device ?? 'unknown',
            type: info.type ?? 'unknown',
            loaded: Boolean(info.loaded),
          },
        };
      }

      if (modelRes.status === 404) {
        const healthRes = await fetch(`${baseUrl}/health`, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(6_000),
        });
        if (healthRes.ok) {
          const info = (await healthRes.json().catch(() => ({}))) as Record<string, unknown>;
          return {
            configured: true,
            ok: true,
            httpStatus: 200,
            latencyMs: Date.now() - startedAt,
            detail: 'Microservicio VozSur Chatterbox conectado.',
            meta: {
              backend: 'self_hosted',
              flavor: 'vozsur_microservice',
              device: info.device ?? 'unknown',
            },
          };
        }
        return {
          configured: true,
          ok: false,
          httpStatus: healthRes.status,
          latencyMs: Date.now() - startedAt,
          detail: `Chatterbox respondió HTTP ${healthRes.status} en /health.`,
          meta: { backend: 'self_hosted' },
        };
      }

      return {
        configured: true,
        ok: false,
        httpStatus: modelRes.status,
        latencyMs: Date.now() - startedAt,
        detail: `Chatterbox o túnel respondió HTTP ${modelRes.status}.`,
        meta: { backend: 'self_hosted' },
      };
    } catch (err) {
      const isTimeout =
        err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return {
        configured: true,
        ok: false,
        httpStatus: isTimeout ? 504 : 502,
        latencyMs: Date.now() - startedAt,
        detail: isTimeout
          ? 'Timeout conectando al túnel/PC de Chatterbox (puede estar apagado, cambiado de URL o saturado en CPU).'
          : 'No se pudo conectar al servidor Chatterbox configurado.',
        meta: { backend: 'self_hosted' },
      };
    }
  }

  const replicateToken = process.env.REPLICATE_API_TOKEN!.trim();
  try {
    const res = await fetch('https://api.replicate.com/v1/account', {
      method: 'GET',
      headers: { Authorization: `Bearer ${replicateToken}` },
      signal: AbortSignal.timeout(8_000),
    });
    return {
      configured: true,
      ok: res.ok,
      httpStatus: res.status,
      latencyMs: Date.now() - startedAt,
      detail: res.ok ? 'Replicate conectado.' : `Replicate respondió HTTP ${res.status}.`,
      meta: { backend: 'replicate' },
    };
  } catch {
    return {
      configured: true,
      ok: false,
      httpStatus: 502,
      latencyMs: Date.now() - startedAt,
      detail: 'No se pudo conectar con Replicate.',
      meta: { backend: 'replicate' },
    };
  }
}

export async function checkAllServicesHealth(deps?: {
  fetchFn?: typeof fetch;
  probeGemini?: () => Promise<ServiceProbeResult>;
  probeChatterbox?: () => Promise<ServiceProbeResult>;
}): Promise<ServicesHealthReport> {
  const [gemini, elevenlabs, chatterbox] = await Promise.all([
    deps?.probeGemini ? deps.probeGemini() : probeGeminiHealth(),
    probeElevenLabsHealth(deps?.fetchFn),
    deps?.probeChatterbox ? deps.probeChatterbox() : probeChatterboxHealth(),
  ]);

  return {
    ok: gemini.ok && elevenlabs.ok && chatterbox.ok,
    checkedAt: new Date().toISOString(),
    services: {
      gemini,
      elevenlabs,
      chatterbox,
    },
  };
}
