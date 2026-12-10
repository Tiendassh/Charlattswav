import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSafeElevenLabsError } from './servicesHealth.ts';

test('extractSafeElevenLabsError parses structured ElevenLabs JSON errors without leaking headers', () => {
  const missingPerm = extractSafeElevenLabsError(
    401,
    JSON.stringify({
      detail: {
        status: 'missing_permissions',
        message: 'This API key does not have permission voices_read',
      },
    })
  );
  assert.equal(missingPerm.errorStatus, 'missing_permissions');
  assert.match(missingPerm.detail, /voices_read/);

  const invalidKey = extractSafeElevenLabsError(
    401,
    JSON.stringify({
      detail: {
        status: 'invalid_api_key',
        message: 'Invalid API key',
      },
    })
  );
  assert.equal(invalidKey.errorStatus, 'invalid_api_key');
  assert.equal(invalidKey.detail, 'Invalid API key');

  const nonJson = extractSafeElevenLabsError(502, 'Bad Gateway');
  assert.equal(nonJson.detail, 'HTTP 502 desde ElevenLabs.');
});

import { probeElevenLabsHealth } from './servicesHealth.ts';

function withEnv(key: string | undefined, fn: () => Promise<void>) {
  const prev = process.env.ELEVENLABS_API_KEY;
  if (key === undefined) {
    delete process.env.ELEVENLABS_API_KEY;
  } else {
    process.env.ELEVENLABS_API_KEY = key;
  }
  return fn().finally(() => {
    if (prev === undefined) {
      delete process.env.ELEVENLABS_API_KEY;
    } else {
      process.env.ELEVENLABS_API_KEY = prev;
    }
  });
}

test('probeElevenLabsHealth differentiates missing key, invalid key, missing voices_read, and full access without leaking key', async () => {
  const secretKey = 'sk_test_super_secret_key_12345';

  // 1. Missing key
  await withEnv(undefined, async () => {
    const res = await probeElevenLabsHealth();
    assert.equal(res.configured, false);
    assert.equal(res.ok, false);
    assert.equal(res.meta?.state, 'missing_key');
    assert.equal(res.meta?.canSynthesize, false);
    assert.equal(res.meta?.canListVoices, false);
  });

  // 2. Key valid for TTS (/v1/models 200) but missing voices_read (/v1/voices 401 missing_permissions)
  await withEnv(secretKey, async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/v1/voices')) {
        return new Response(
          JSON.stringify({
            detail: { status: 'missing_permissions', message: 'Missing voices_read' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/v1/models')) {
        return new Response(JSON.stringify([{ model_id: 'eleven_multilingual_v2' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const res = await probeElevenLabsHealth(mockFetch);
    assert.equal(res.configured, true);
    assert.equal(res.ok, true);
    assert.equal(res.httpStatus, 200);
    assert.equal(res.meta?.state, 'missing_voices_read');
    assert.equal(res.meta?.canSynthesize, true);
    assert.equal(res.meta?.canListVoices, false);
    assert.equal(JSON.stringify(res).includes(secretKey), false);
  });

  // 3. Invalid key
  await withEnv(secretKey, async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ detail: { status: 'invalid_api_key', message: 'Invalid API key' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    const res = await probeElevenLabsHealth(mockFetch);
    assert.equal(res.configured, true);
    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, 401);
    assert.equal(res.meta?.state, 'invalid_key');
    assert.equal(res.meta?.canSynthesize, false);
    assert.equal(JSON.stringify(res).includes(secretKey), false);
  });

  // 4. Full connected account
  await withEnv(secretKey, async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ voices: [{ voice_id: 'v1', name: 'Nueva Voz' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const res = await probeElevenLabsHealth(mockFetch);
    assert.equal(res.configured, true);
    assert.equal(res.ok, true);
    assert.equal(res.meta?.state, 'connected');
    assert.equal(res.meta?.canSynthesize, true);
    assert.equal(res.meta?.canListVoices, true);
    assert.equal(res.meta?.voicesCount, 1);
  });
});
