import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApiApp, type ServerAppDeps } from '../../server.ts';
import { DEFAULT_ELEVENLABS_PRESETS } from '../data/catalog.ts';
import type { ConvaiConversationRecord, ElevenLabsVoicePreset } from '../types/voice.ts';

async function withTestServer(
  deps: ServerAppDeps,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = createApiApp(deps);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

async function withEnvOverrides(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void>
): Promise<void> {
  const previous = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    previous.set(k, process.env[k]);
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of previous.entries()) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

const okGeminiProbe = async () => ({
  configured: true,
  ok: true,
  httpStatus: 200,
  latencyMs: 10,
  detail: 'OK mocked',
});

const okChatterboxProbe = async () => ({
  configured: true,
  ok: true,
  httpStatus: 200,
  latencyMs: 12,
  detail: 'OK mocked',
});

test('GET /api/health never reveals API keys or tokens', async () => {
  const secretEl = 'sk_secret_eleven_999888777';
  const secretToken = 'vozsur_bearer_secret_12345';

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: secretEl,
      VOZSUR_API_TOKEN: secretToken,
    },
    async () => {
      await withTestServer({}, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.equal(res.status, 200);
        const text = await res.text();
        const body = JSON.parse(text) as { ok: boolean; elevenlabsConfigured: boolean };
        assert.equal(body.ok, true);
        assert.equal(body.elevenlabsConfigured, true);
        assert.equal(text.includes(secretEl), false);
        assert.equal(text.includes(secretToken), false);
      });
    }
  );
});

test('ElevenLabs voice listing works with valid key and returns real voice_ids in /api/elevenlabs/voices and /v1/audio/voices', async () => {
  let memoryPresets: ElevenLabsVoicePreset[] = DEFAULT_ELEVENLABS_PRESETS.map((p) => ({
    ...p,
    voiceId: p.slot === 5 ? 'newCamiVoiceId2026abc' : p.voiceId,
  }));

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === 'https://api.elevenlabs.io/v1/voices') {
      return new Response(
        JSON.stringify({
          voices: [
            {
              voice_id: 'newCamiVoiceId2026abc',
              name: 'Cami Nueva Cuenta',
              category: 'cloned',
              labels: { accent: 'argentine', language: 'es' },
            },
            {
              voice_id: 'newValeriaId2026xyz',
              name: 'Valeria Nueva',
              category: 'premade',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_valid_new_account_key_12345',
      VOZSUR_API_TOKEN: undefined,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          getElevenLabsPresets: async () => memoryPresets,
          saveElevenLabsPresets: async (next) => {
            memoryPresets = next as ElevenLabsVoicePreset[];
            return memoryPresets;
          },
          probeGemini: okGeminiProbe,
          probeChatterbox: okChatterboxProbe,
          listVoicesFn: async () => [],
        },
        async (baseUrl) => {
          const elRes = await fetch(`${baseUrl}/api/elevenlabs/voices`);
          assert.equal(elRes.status, 200);
          const elData = (await elRes.json()) as {
            configured: boolean;
            canListVoices: boolean;
            voices: Array<{ voiceId: string; name: string }>;
          };
          assert.equal(elData.configured, true);
          assert.equal(elData.canListVoices, true);
          assert.equal(elData.voices.length, 2);
          assert.equal(elData.voices[0].voiceId, 'newCamiVoiceId2026abc');

          const v1Res = await fetch(`${baseUrl}/v1/audio/voices`);
          assert.equal(v1Res.status, 200);
          const v1Data = (await v1Res.json()) as {
            elevenlabsCatalogStatus: string;
            voices: Array<{
              id: string;
              voiceId?: string;
              source?: string;
              inAccount?: boolean | null;
            }>;
          };
          assert.equal(v1Data.elevenlabsCatalogStatus, 'ok');
          const camiPreset = v1Data.voices.find((v) => v.id === 'cami');
          assert.equal(camiPreset?.voiceId, 'newCamiVoiceId2026abc');
          assert.equal(camiPreset?.inAccount, true);
          const valeriaPreset = v1Data.voices.find((v) => v.id === 'valeria');
          assert.equal(valeriaPreset?.inAccount, false);
          assert.ok(
            v1Data.voices.some(
              (v) => v.source === 'account' && v.voiceId === 'newValeriaId2026xyz'
            )
          );
        }
      );
    }
  );
});

test('Key without voices_read explains differentiated permission in /api/elevenlabs/voices and /api/health/services', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === 'https://api.elevenlabs.io/v1/voices') {
      return new Response(
        JSON.stringify({
          detail: {
            status: 'missing_permissions',
            message: 'This API key does not have permission voices_read',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === 'https://api.elevenlabs.io/v1/models') {
      return new Response(JSON.stringify([{ model_id: 'eleven_multilingual_v2' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected upstream URL: ${url}`);
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_scoped_tts_only_123456',
      VOZSUR_API_TOKEN: undefined,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          probeGemini: okGeminiProbe,
          probeChatterbox: okChatterboxProbe,
          getElevenLabsPresets: async () => DEFAULT_ELEVENLABS_PRESETS,
          listVoicesFn: async () => [],
        },
        async (baseUrl) => {
          const listRes = await fetch(`${baseUrl}/api/elevenlabs/voices`);
          assert.equal(listRes.status, 403);
          const listData = (await listRes.json()) as {
            canListVoices: boolean;
            missingPermission: string;
            code: string;
            error: string;
          };
          assert.equal(listData.canListVoices, false);
          assert.equal(listData.missingPermission, 'voices_read');
          assert.equal(listData.code, 'ELEVENLABS_MISSING_VOICES_READ');
          assert.match(listData.error, /voices_read/);

          const healthRes = await fetch(`${baseUrl}/api/health/services`);
          assert.equal(healthRes.status, 200);
          const healthData = (await healthRes.json()) as {
            services: {
              elevenlabs: {
                ok: boolean;
                meta: { state: string; canSynthesize: boolean; canListVoices: boolean };
              };
            };
          };
          assert.equal(healthData.services.elevenlabs.ok, true);
          assert.equal(healthData.services.elevenlabs.meta.state, 'missing_voices_read');
          assert.equal(healthData.services.elevenlabs.meta.canSynthesize, true);
          assert.equal(healthData.services.elevenlabs.meta.canListVoices, false);

          const v1VoicesRes = await fetch(`${baseUrl}/v1/audio/voices`);
          assert.equal(v1VoicesRes.status, 200);
          const v1VoicesData = (await v1VoicesRes.json()) as {
            elevenlabsCatalogStatus: string;
          };
          assert.equal(v1VoicesData.elevenlabsCatalogStatus, 'missing_voices_read');
        }
      );
    }
  );
});

test('POST /v1/audio/speech synthesizes with reassigned voice_id and returns playable audio/mpeg bytes', async () => {
  const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x11, 0x22, 0x33]);
  let memoryPresets: ElevenLabsVoicePreset[] = DEFAULT_ELEVENLABS_PRESETS.map((p) => ({ ...p }));
  let capturedUrl = '';
  let capturedKeyHeader = '';

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const headers = new Headers(init?.headers);
    capturedKeyHeader = headers.get('xi-api-key') ?? '';
    return new Response(fakeMp3, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_new_account_tts_999999',
      VOZSUR_API_TOKEN: undefined,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          getElevenLabsPresets: async () => memoryPresets,
          saveElevenLabsPresets: async (next) => {
            memoryPresets = next as ElevenLabsVoicePreset[];
            return memoryPresets;
          },
          probeGemini: okGeminiProbe,
          probeChatterbox: okChatterboxProbe,
        },
        async (baseUrl) => {
          // Reassign Cami (slot 5) via PUT /api/elevenlabs/presets
          const putRes = await fetch(`${baseUrl}/api/elevenlabs/presets`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              slot: 5,
              label: 'Cami · Cuenta Nueva',
              voiceId: 'newCamiRealVoice2026',
              modelId: 'eleven_flash_v2_5',
            }),
          });
          assert.equal(putRes.status, 200);

          const speechRes = await fetch(`${baseUrl}/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input: 'Hola, probando voz Cami en SillyTavern.',
              voice: 'cami',
              model: 'eleven_multilingual_v2',
            }),
          });
          assert.equal(speechRes.status, 200);
          assert.equal(speechRes.headers.get('content-type'), 'audio/mpeg');
          const bytes = Buffer.from(await speechRes.arrayBuffer());
          assert.deepEqual(bytes, fakeMp3);
          assert.equal(
            capturedUrl,
            'https://api.elevenlabs.io/v1/text-to-speech/newCamiRealVoice2026?output_format=mp3_44100_128'
          );
          assert.equal(capturedKeyHeader, 'sk_new_account_tts_999999');
        }
      );
    }
  );
});

test('POST /v1/audio/speech fails explicitly on missing/unauthorized voice_id without falling back to Gemini or Chatterbox', async () => {
  const oldCamiId = 'IJwM6jaXXaJ834MtUle6';
  let calledUrl = '';

  const mockFetch: typeof fetch = async (input) => {
    calledUrl = String(input);
    return new Response(
      JSON.stringify({
        detail: {
          status: 'voice_not_found',
          message: 'A voice for the voice_id IJwM6jaXXaJ834MtUle6 was not found.',
        },
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_new_account_key_123456',
      GEMINI_API_KEY: undefined,
      VOZSUR_API_TOKEN: undefined,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          getElevenLabsPresets: async () => DEFAULT_ELEVENLABS_PRESETS,
          probeGemini: okGeminiProbe,
          probeChatterbox: okChatterboxProbe,
        },
        async (baseUrl) => {
          const res = await fetch(`${baseUrl}/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input: 'Probando voz vieja sin reasignar.',
              voice: 'cami',
              model: 'eleven_multilingual_v2',
            }),
          });
          assert.equal(res.status, 404);
          assert.match(calledUrl, new RegExp(`/text-to-speech/${oldCamiId}`));
          const data = (await res.json()) as {
            error: { message: string; code: string; voice_id: string };
          };
          assert.equal(data.error.code, 'ELEVENLABS_VOICE_NOT_FOUND');
          assert.equal(data.error.voice_id, oldCamiId);
          assert.match(data.error.message, /IJwM6jaXXaJ834MtUle6/);
          assert.match(data.error.message, /Prompts & ElevenLabs|PUT \/api\/elevenlabs\/presets/);
        }
      );
    }
  );
});

test('/v1/audio/speech and /v1/audio/voices enforce VOZSUR_API_TOKEN Bearer auth cleanly without leaking token', async () => {
  const token = 'super-secret-sillytavern-token-2026';
  const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x03]);

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/v1/voices')) {
      return new Response(JSON.stringify({ voices: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(fakeMp3, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_new_account_key_auth_1234',
      VOZSUR_API_TOKEN: token,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          getElevenLabsPresets: async () => DEFAULT_ELEVENLABS_PRESETS,
          listVoicesFn: async () => [],
        },
        async (baseUrl) => {
          // 1. Missing token -> 401
          const noAuthSpeech = await fetch(`${baseUrl}/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ input: 'Hola', voice: 'valeria' }),
          });
          assert.equal(noAuthSpeech.status, 401);
          assert.equal((await noAuthSpeech.text()).includes(token), false);

          // 2. Wrong token -> 401
          const wrongAuthVoices = await fetch(`${baseUrl}/v1/audio/voices`, {
            headers: { Authorization: 'Bearer wrong-token' },
          });
          assert.equal(wrongAuthVoices.status, 401);
          assert.equal((await wrongAuthVoices.text()).includes(token), false);

          // 3. Valid Bearer token -> 200
          const validVoices = await fetch(`${baseUrl}/v1/audio/voices`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          assert.equal(validVoices.status, 200);

          const validSpeech = await fetch(`${baseUrl}/v1/audio/speech`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ input: 'Hola', voice: 'valeria' }),
          });
          assert.equal(validSpeech.status, 200);
          assert.equal(validSpeech.headers.get('content-type'), 'audio/mpeg');
          assert.deepEqual(Buffer.from(await validSpeech.arrayBuffer()), fakeMp3);
        }
      );
    }
  );
});

test('POST /v1/audio/speech resolves Carol (slot 6) to GKTNWksJIXAi8F1P2Wfo with model eleven_v4', async () => {
  const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x99]);
  let capturedUrl = '';
  let capturedModelId = '';

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { model_id?: string };
    capturedModelId = parsedBody.model_id ?? '';
    return new Response(fakeMp3, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: 'sk_new_account_carol_123456',
      VOZSUR_API_TOKEN: undefined,
    },
    async () => {
      await withTestServer(
        {
          fetchFn: mockFetch,
          getElevenLabsPresets: async () => DEFAULT_ELEVENLABS_PRESETS,
        },
        async (baseUrl) => {
          const speechRes = await fetch(`${baseUrl}/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input: '[soft] Just an open window and a cold cup of coffee.',
              voice: 'carol',
            }),
          });
          assert.equal(speechRes.status, 200);
          assert.equal(speechRes.headers.get('content-type'), 'audio/mpeg');
          assert.equal(
            capturedUrl,
            'https://api.elevenlabs.io/v1/text-to-speech/GKTNWksJIXAi8F1P2Wfo?output_format=mp3_44100_128'
          );
          assert.equal(capturedModelId, 'eleven_v4');
          assert.deepEqual(Buffer.from(await speechRes.arrayBuffer()), fakeMp3);
        }
      );
    }
  );
});

test('GET /api/health reports elevenlabsAgentConfigured without leaking agent id or API key', async () => {
  const secretKey = 'sk_secret_convai_key_000111';
  const agentId = 'agent_secret_test_id_2026';

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: secretKey,
      ELEVENLABS_AGENT_ID: agentId,
    },
    async () => {
      await withTestServer({}, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.equal(res.status, 200);
        const raw = await res.text();
        const body = JSON.parse(raw) as {
          ok: boolean;
          elevenlabsConfigured: boolean;
          elevenlabsAgentConfigured: boolean;
        };
        assert.equal(body.ok, true);
        assert.equal(body.elevenlabsConfigured, true);
        assert.equal(body.elevenlabsAgentConfigured, true);
        assert.equal(raw.includes(secretKey), false);
        assert.equal(raw.includes(agentId), false);
      });
    }
  );
});

test('GET /api/elevenlabs/conversation-token returns ephemeral token with no-store header and never leaks API key', async () => {
  const secretKey = 'sk_convai_server_only_key_999';
  const agentId = 'agent_01delivery2026abc';
  const ephemeralToken = 'rtc_ephemeral_token_xyz_123';
  let capturedUrl = '';
  let capturedKey = '';

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedKey = new Headers(init?.headers).get('xi-api-key') ?? '';
    return new Response(JSON.stringify({ token: ephemeralToken }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await withEnvOverrides(
    {
      ELEVENLABS_API_KEY: secretKey,
      ELEVENLABS_AGENT_ID: agentId,
    },
    async () => {
      await withTestServer({ fetchFn: mockFetch }, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 200);
        assert.match(res.headers.get('cache-control') ?? '', /no-store/);
        const raw = await res.text();
        assert.equal(raw.includes(secretKey), false);
        const body = JSON.parse(raw) as {
          ok: boolean;
          agentId: string;
          token: string;
          transport: string;
        };
        assert.equal(body.ok, true);
        assert.equal(body.agentId, agentId);
        assert.equal(body.token, ephemeralToken);
        assert.equal(body.transport, 'webrtc');
        assert.equal(
          capturedUrl,
          `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`
        );
        assert.equal(capturedKey, secretKey);
      });
    }
  );
});

test('GET /api/elevenlabs/conversation-token returns clear errors for missing key, missing/invalid agent, permission denied, and missing agent', async () => {
  // 1. Missing ELEVENLABS_API_KEY -> 503
  await withEnvOverrides(
    { ELEVENLABS_API_KEY: undefined, ELEVENLABS_AGENT_ID: 'agent_valid_test_1234' },
    async () => {
      await withTestServer({}, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 503);
        const body = (await res.json()) as { ok: boolean; code: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'MISSING_ELEVENLABS_KEY');
      });
    }
  );

  // 2. Missing ELEVENLABS_AGENT_ID -> 400
  await withEnvOverrides(
    { ELEVENLABS_API_KEY: 'sk_test_123456', ELEVENLABS_AGENT_ID: undefined },
    async () => {
      await withTestServer({}, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 400);
        const body = (await res.json()) as { ok: boolean; code: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'MISSING_AGENT_ID');

        // 3. Invalid agentId override -> 400
        const badRes = await fetch(
          `${baseUrl}/api/elevenlabs/conversation-token?agentId=not_an_agent`
        );
        assert.equal(badRes.status, 400);
        const badBody = (await badRes.json()) as { ok: boolean; code: string };
        assert.equal(badBody.ok, false);
        assert.equal(badBody.code, 'INVALID_AGENT_ID');
      });
    }
  );

  // 4. Upstream 403 missing convai_write -> 403
  await withEnvOverrides(
    { ELEVENLABS_API_KEY: 'sk_test_no_convai', ELEVENLABS_AGENT_ID: 'agent_valid_test_1234' },
    async () => {
      const fetch403: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            detail: { status: 'missing_permissions', message: 'Missing convai_write' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      await withTestServer({ fetchFn: fetch403 }, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 403);
        const body = (await res.json()) as { ok: boolean; code: string; error: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'ELEVENLABS_MISSING_CONVAI_PERMISSION');
        assert.match(body.error, /convai_write/);
      });

      // 5. Upstream 401 invalid_api_key -> 401
      const fetch401Invalid: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            detail: { status: 'invalid_api_key', message: 'Invalid API key' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      await withTestServer({ fetchFn: fetch401Invalid }, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 401);
        const body = (await res.json()) as { ok: boolean; code: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'ELEVENLABS_INVALID_API_KEY');
      });

      // 6. Upstream 404 agent not found -> 404
      const fetch404: typeof fetch = async () =>
        new Response(JSON.stringify({ detail: { message: 'Agent not found' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      await withTestServer({ fetchFn: fetch404 }, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 404);
        const body = (await res.json()) as { ok: boolean; code: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'ELEVENLABS_AGENT_NOT_FOUND');
      });

      // 7. Upstream 200 with empty token -> 502
      const fetchEmpty: typeof fetch = async () =>
        new Response(JSON.stringify({ token: '   ' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      await withTestServer({ fetchFn: fetchEmpty }, async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/elevenlabs/conversation-token`);
        assert.equal(res.status, 502);
        const body = (await res.json()) as { ok: boolean; code: string };
        assert.equal(body.ok, false);
        assert.equal(body.code, 'ELEVENLABS_EMPTY_TOKEN');
      });
    }
  );
});

test('POST, GET, and DELETE /api/elevenlabs/conversations validate, sanitize, and manage history', async () => {
  const memory: ConvaiConversationRecord[] = [];
  const deps: ServerAppDeps = {
    listConvaiConversationsFn: async () => [...memory],
    saveConvaiConversationFn: async (record) => {
      const idx = memory.findIndex((item) => item.id === record.id);
      if (idx >= 0) memory[idx] = record;
      else memory.unshift(record);
      return record;
    },
    removeConvaiConversationFn: async (id) => {
      const idx = memory.findIndex((item) => item.id === id);
      if (idx === -1) return false;
      memory.splice(idx, 1);
      return true;
    },
  };

  await withEnvOverrides({ ELEVENLABS_AGENT_ID: 'agent_history_test_123' }, async () => {
    await withTestServer(deps, async (baseUrl) => {
      // 1. Missing conversationId -> 400
      const invalidRes = await fetch(`${baseUrl}/api/elevenlabs/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: 'agent_history_test_123', transcript: [] }),
      });
      assert.equal(invalidRes.status, 400);

      // 2. Valid POST -> 201 with sanitized transcript
      const createRes = await fetch(`${baseUrl}/api/elevenlabs/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: 'conv_abc123',
          agentId: 'agent_history_test_123',
          connectionMode: 'webrtc',
          scenarioId: 'pedido_demorado',
          orderCode: 'VS-1042',
          durationSec: 47.8,
          status: 'completed',
          transcript: [
            { id: 't1', kind: 'user', text: 'Hola, mi pedido está demorado', timestampSec: 2 },
            { id: 't2', kind: 'unexpected', text: '   ', timestampSec: 3 },
            { id: 't3', kind: 'unexpected', text: 'Ya reviso tu orden VS-1042.', timestampSec: 5 },
          ],
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        ok: boolean;
        conversation: ConvaiConversationRecord;
      };
      assert.equal(created.ok, true);
      assert.equal(created.conversation.conversationId, 'conv_abc123');
      assert.equal(created.conversation.durationSec, 48);
      assert.equal(created.conversation.transcript.length, 2);
      assert.equal(created.conversation.transcript[1].kind, 'agent');

      // 3. GET lists saved conversation
      const listRes = await fetch(`${baseUrl}/api/elevenlabs/conversations`);
      assert.equal(listRes.status, 200);
      const listData = (await listRes.json()) as {
        ok: boolean;
        conversations: ConvaiConversationRecord[];
      };
      assert.equal(listData.ok, true);
      assert.equal(listData.conversations.length, 1);

      // 4. DELETE existing -> 200, missing -> 404
      const delRes = await fetch(`${baseUrl}/api/elevenlabs/conversations/conv_abc123`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);

      const delMissing = await fetch(`${baseUrl}/api/elevenlabs/conversations/no_existe`, {
        method: 'DELETE',
      });
      assert.equal(delMissing.status, 404);
    });
  });
});

