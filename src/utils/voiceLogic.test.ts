import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatterboxProfileSummary,
  buildConfiguredPrompt,
  buildCurlSnippet,
  buildExportConfigFilename,
  buildExportConfigPayload,
  buildNodeSnippet,
  buildSillyTavernVoiceMap,
  buildStyleDirective,
  computeChatterboxSettingsFromProfile,
  deriveProfileNameFromWavFilename,
  estimateMp3DurationSec,
  estimateWavDurationSec,
  formatDuration,
  isValidElevenLabsVoiceId,
  isValidGeminiVoice,
  isWavAudioFile,
  normalizeChatterboxSettings,
  resolveSillyTavernVoice,
  sanitizeId,
  validateChatterboxTtsInput,
  validateCloneProfileInput,
  validateDialogueInput,
  validateElevenLabsTtsInput,
  validateSingleTtsInput,
  validateWavOnlyCloneInput,
} from './voiceLogic';

test('buildStyleDirective includes Argentine Rioplatense inflection and overrides', () => {
  const result = buildStyleDirective(
    {
      region: 'Buenos Aires (Rioplatense)',
      department: 'Cobranzas',
      stylePrompt: 'Clear diction, calm confidence.',
    },
    {
      pace: 'pausado',
      warmth: 'equilibrada',
      environment: 'telefonia_sip',
      customDirection: 'Soften closing phrase.',
    }
  );

  assert.match(result, /Rioplatense/);
  assert.match(result, /Cobranzas/);
  assert.match(result, /Clear diction/);
  assert.match(result, /VoIP telephony/);
  assert.match(result, /Soften closing phrase/);
  assert.equal(result.includes('..'), false);
});

test('buildStyleDirective supports Posadas (Misiones) regional inflection', () => {
  const result = buildStyleDirective(
    {
      region: 'Posadas (Misiones)',
      department: 'Retención y Fidelización',
      stylePrompt: 'Soft melodic NEA cadence',
    },
    {
      pace: 'natural',
      warmth: 'calida',
      environment: 'estudio',
    }
  );
  assert.match(result, /Posadas, Misiones NEA/);
  assert.match(result, /Soft melodic NEA cadence/);
});

test('validateSingleTtsInput rejects empty text, missing voice, and oversized payloads', () => {
  assert.equal(validateSingleTtsInput('', 'valentina-ar').valid, false);
  assert.equal(validateSingleTtsInput('Hola, ¿cómo estás?', '').valid, false);
  assert.equal(validateSingleTtsInput('a'.repeat(4001), 'valentina-ar').valid, false);
  assert.equal(validateSingleTtsInput('Hola, te llamo desde soporte.', 'valentina-ar').valid, true);
});

test('validateDialogueInput enforces both Agente and Cliente lines', () => {
  assert.equal(
    validateDialogueInput([{ speaker: 'Agente', text: 'Hola!' }], 'valentina-ar').valid,
    false
  );
  assert.equal(
    validateDialogueInput(
      [
        { speaker: 'Agente', text: 'Hola, soy Valentina.' },
        { speaker: 'Agente', text: '¿Con quién hablo?' },
      ],
      'valentina-ar'
    ).valid,
    false
  );
  assert.equal(
    validateDialogueInput(
      [
        { speaker: 'Agente', text: 'Buenas tardes, ¿hablo con Martín?' },
        { speaker: 'Cliente', text: 'Sí, |mhm| decime.' },
      ],
      'valentina-ar'
    ).valid,
    true
  );
});

test('validateCloneProfileInput validates name and either sample or description', () => {
  assert.equal(
    validateCloneProfileInput({
      name: 'A',
      department: 'Ventas Consultivas',
      styleDescription: 'Voz cálida porteña',
      hasAudioSample: false,
    }).valid,
    false
  );
  assert.equal(
    validateCloneProfileInput({
      name: 'Mora QA',
      department: 'Ventas Consultivas',
      styleDescription: 'corta',
      hasAudioSample: false,
    }).valid,
    false
  );
  assert.equal(
    validateCloneProfileInput({
      name: 'Mora QA',
      department: 'Ventas Consultivas',
      styleDescription: '',
      hasAudioSample: true,
    }).valid,
    true
  );
});

test('estimateWavDurationSec computes 24kHz 16-bit mono WAV duration accurately', () => {
  assert.equal(estimateWavDurationSec(44), 0);
  // 48,000 bytes PCM = 1.0 second
  assert.equal(estimateWavDurationSec(44 + 48000), 1.0);
  // 120,000 bytes PCM = 2.5 seconds
  assert.equal(estimateWavDurationSec(44 + 120000), 2.5);
  assert.equal(formatDuration(2.5), '2.5 s');
});

test('sanitizeId and isValidGeminiVoice prevent unsafe inputs', () => {
  assert.equal(sanitizeId('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeId('clip_123-abc'), 'clip_123-abc');
  assert.equal(isValidGeminiVoice('Kore'), true);
  assert.equal(isValidGeminiVoice('Zephyr'), true);
  assert.equal(isValidGeminiVoice('UnknownVoice'), false);
});

test('integration snippet builders include active voice and endpoint', () => {
  const curl = buildCurlSnippet({
    origin: 'https://vozsur.example',
    voiceId: 'camila-ar',
    text: 'Hola "Martín", te llamo por tu plan.',
    pace: 'natural',
    warmth: 'calida',
    environment: 'estudio',
  });
  assert.match(curl, /https:\/\/vozsur\.example\/api\/tts\/single/);
  assert.match(curl, /camila-ar/);

  const node = buildNodeSnippet({
    origin: 'https://vozsur.example',
    voiceId: 'camila-ar',
    text: 'Hola Martín',
    pace: 'natural',
    warmth: 'calida',
    environment: 'estudio',
  });
  assert.match(node, /fetch\("https:\/\/vozsur\.example\/api\/tts\/single"/);
});

test('buildExportConfigPayload and buildExportConfigFilename produce valid export JSON structure', () => {
  const payload = buildExportConfigPayload({
    voice: {
      id: 'julieta-misiones-ar',
      name: 'Julieta Acosta',
      roleTitle: 'Retención y Atención Cercana (NEA)',
      department: 'Retención y Fidelización',
      region: 'Posadas (Misiones)',
      category: 'base_ar',
      baseVoice: 'Kore',
      stylePrompt: 'Warm melodic NEA cadence.',
      traits: ['Tonada misionera', 'Trato sereno'],
      createdAt: '2026-01-15T10:00:00.000Z',
    },
    scriptText: '  Hola, ¿cómo estás? Te llamo desde Posadas.  ',
    overrides: {
      pace: 'pausado',
      warmth: 'calida',
      environment: 'telefonia_sip',
      customDirection: '  Enfatizar claridad  ',
    },
    endpointOrigin: 'https://voz.tudominio.com/',
    exportedAt: '2026-11-25T12:00:00.000Z',
  });

  assert.equal(payload.schemaVersion, '1.0');
  assert.equal(payload.endpoint, 'https://voz.tudominio.com/api/tts/single');
  assert.equal(payload.voice.id, 'julieta-misiones-ar');
  assert.equal(payload.voice.region, 'Posadas (Misiones)');
  assert.equal(payload.script.text, 'Hola, ¿cómo estás? Te llamo desde Posadas.');
  assert.equal(payload.script.characterCount, payload.script.text.length);
  assert.equal(payload.prosody.pace, 'pausado');
  assert.equal(payload.prosody.customDirection, 'Enfatizar claridad');
  assert.match(payload.resolvedStyleDirective, /Posadas, Misiones NEA/);
  assert.equal(payload.requestPayload.voiceId, 'julieta-misiones-ar');
  assert.equal(payload.requestPayload.overrides.environment, 'telefonia_sip');

  assert.equal(
    buildExportConfigFilename('julieta-misiones-ar', '2026-11-25T12:00:00.000Z'),
    'vozsur-config-julieta-misiones-ar-2026-11-25.json'
  );
  assert.equal(
    buildExportConfigFilename('../bad/id', '2026-11-25T12:00:00.000Z'),
    'vozsur-config-badid-2026-11-25.json'
  );
});

test('ElevenLabs voiceId validation, TTS input validation, and MP3 duration estimation', () => {
  assert.equal(isValidElevenLabsVoiceId('EXAVITQu4vr4xnSDxMaL'), true);
  assert.equal(isValidElevenLabsVoiceId('../etc/passwd'), false);
  assert.equal(isValidElevenLabsVoiceId('short'), false);

  assert.equal(validateElevenLabsTtsInput('', 'EXAVITQu4vr4xnSDxMaL').valid, false);
  assert.equal(validateElevenLabsTtsInput('Hola desde Buenos Aires', 'bad').valid, false);
  assert.equal(validateElevenLabsTtsInput('Hola desde Buenos Aires', 'EXAVITQu4vr4xnSDxMaL').valid, true);

  assert.equal(estimateMp3DurationSec(0), 0);
  assert.equal(estimateMp3DurationSec(32000), 2.0);
});

test('buildConfiguredPrompt and buildStyleDirective include voice intention and rules', () => {
  const prompt = buildConfiguredPrompt({
    voiceName: 'Valentina Gómez',
    region: 'Posadas (Misiones)',
    department: 'Cobranzas',
    intentionId: 'cobranza_firme',
    needPreset: 'cobranza_preventiva',
    goal: 'Acordar cuota sin interés',
    audienceProfile: 'Titular con mora temprana',
    speechRules: ['voseo_ar', 'digitos_claros'],
    extraNotes: 'Pronunciar pesos argentinos claros',
  });

  assert.match(prompt, /Valentina Gómez/);
  assert.match(prompt, /Cobranza y Acuerdos/);
  assert.match(prompt, /Acordar cuota sin interés/);
  assert.match(prompt, /Argentine voseo/);
  assert.match(prompt, /DNI digits/);
  assert.equal(prompt.includes('..'), false);

  const directive = buildStyleDirective(
    {
      region: 'Buenos Aires (Rioplatense)',
      department: 'Atención al Cliente',
      stylePrompt: 'Warm porteña voice.',
    },
    {
      pace: 'pausado',
      warmth: 'calida',
      environment: 'telefonia_sip',
      intentionId: 'atencion_empatica',
      configuredPrompt: prompt,
    }
  );
  assert.match(directive, /Empathetic de-escalation intention/);
  assert.match(directive, /Acordar cuota sin interés/);
  assert.equal(directive.includes('..'), false);
});

test('buildExportConfigPayload includes ElevenLabs preset and intention when engine=elevenlabs', () => {
  const exported = buildExportConfigPayload({
    voice: {
      id: 'valentina-ar',
      name: 'Valentina Gómez',
      roleTitle: 'Atención al Cliente',
      department: 'Atención al Cliente',
      region: 'Buenos Aires (Rioplatense)',
      category: 'base_ar',
      baseVoice: 'Kore',
      stylePrompt: 'Warm porteña voice.',
      traits: ['Voseo cálido'],
      createdAt: '2026-01-15T10:00:00.000Z',
    },
    scriptText: 'Hola, gracias por comunicarte.',
    overrides: {
      pace: 'natural',
      warmth: 'equilibrada',
      environment: 'telefonia_sip',
      intentionId: 'venta_consultiva',
      configuredPrompt: 'Custom prompt directive.',
    },
    engine: 'elevenlabs',
    elevenLabsPreset: {
      slot: 1,
      label: 'Preset 1 · Atención',
      voiceId: 'EXAVITQu4vr4xnSDxMaL',
      modelId: 'eleven_multilingual_v2',
      notes: 'Test note',
      updatedAt: '2026-11-25T00:00:00.000Z',
    },
    elevenLabsSettings: {
      stability: 0.5,
      similarityBoost: 0.8,
      style: 0.4,
      useSpeakerBoost: true,
    },
  });

  assert.equal(exported.engine, 'elevenlabs');
  assert.match(exported.endpoint, /\/api\/tts\/elevenlabs$/);
  assert.equal(exported.elevenLabs?.voiceId, 'EXAVITQu4vr4xnSDxMaL');
  assert.equal(exported.intention?.id, 'venta_consultiva');
  assert.equal(exported.configuredPrompt, 'Custom prompt directive.');
  assert.equal(exported.requestPayload.voiceId, 'EXAVITQu4vr4xnSDxMaL');
  assert.equal(exported.requestPayload.modelId, 'eleven_multilingual_v2');
});

test('resolveSillyTavernVoice maps Valeria/Barbie/Navy presets, custom IDs, and Argentine profiles', () => {
  const valeria = resolveSillyTavernVoice('valeria');
  assert.equal(valeria.engine, 'elevenlabs');
  assert.equal(valeria.voiceId, '9oPKasc15pfAbMr7N6Gs');

  const barbie = resolveSillyTavernVoice('preset-2');
  assert.equal(barbie.engine, 'elevenlabs');
  assert.equal(barbie.voiceId, 'mPteaOsPT4FrQ0lJIVEm');

  const navy = resolveSillyTavernVoice('6IZ0Ae2RE8wd443OMsV2');
  assert.equal(navy.engine, 'elevenlabs');
  assert.equal(navy.voiceId, '6IZ0Ae2RE8wd443OMsV2');

  const melisa = resolveSillyTavernVoice('melisa');
  assert.equal(melisa.engine, 'elevenlabs');
  assert.equal(melisa.voiceId, '4wDRKlxcHNOFO5kBvE81');

  const melisaSlot = resolveSillyTavernVoice('preset-4');
  assert.equal(melisaSlot.engine, 'elevenlabs');
  assert.equal(melisaSlot.voiceId, '4wDRKlxcHNOFO5kBvE81');

  const cami = resolveSillyTavernVoice('cami');
  assert.equal(cami.engine, 'elevenlabs');
  assert.equal(cami.voiceId, 'IJwM6jaXXaJ834MtUle6');

  const camiSlot = resolveSillyTavernVoice('preset-5');
  assert.equal(camiSlot.engine, 'elevenlabs');
  assert.equal(camiSlot.voiceId, 'IJwM6jaXXaJ834MtUle6');

  const julieta = resolveSillyTavernVoice('julieta-misiones');
  assert.equal(julieta.engine, 'gemini');
  assert.equal(julieta.voiceId, 'julieta-misiones');

  const openaiFallback = resolveSillyTavernVoice('nova', 'elevenlabs');
  assert.equal(openaiFallback.engine, 'elevenlabs');
  assert.equal(openaiFallback.voiceId, '9oPKasc15pfAbMr7N6Gs');

  const voiceMap = buildSillyTavernVoiceMap([
    {
      slot: 1,
      label: 'Valeria',
      voiceId: '9oPKasc15pfAbMr7N6Gs',
      modelId: 'eleven_multilingual_v2',
      notes: '',
      updatedAt: '',
    },
    {
      slot: 2,
      label: 'Barbie',
      voiceId: 'mPteaOsPT4FrQ0lJIVEm',
      modelId: 'eleven_multilingual_v2',
      notes: '',
      updatedAt: '',
    },
    {
      slot: 3,
      label: 'Navy',
      voiceId: '6IZ0Ae2RE8wd443OMsV2',
      modelId: 'eleven_flash_v2_5',
      notes: '',
      updatedAt: '',
    },
    {
      slot: 4,
      label: 'Melisa',
      voiceId: '4wDRKlxcHNOFO5kBvE81',
      modelId: 'eleven_multilingual_v2',
      notes: '',
      updatedAt: '',
    },
    {
      slot: 5,
      label: 'Cami',
      voiceId: 'IJwM6jaXXaJ834MtUle6',
      modelId: 'eleven_multilingual_v2',
      notes: '',
      updatedAt: '',
    },
  ]);
  assert.match(voiceMap, /Valeria: 9oPKasc15pfAbMr7N6Gs/);
  assert.match(voiceMap, /Barbie: mPteaOsPT4FrQ0lJIVEm/);
  assert.match(voiceMap, /Navy: 6IZ0Ae2RE8wd443OMsV2/);
  assert.match(voiceMap, /Melisa: 4wDRKlxcHNOFO5kBvE81/);
  assert.match(voiceMap, /Cami: IJwM6jaXXaJ834MtUle6/);

  const customPresets = [
    {
      slot: 1 as const,
      label: 'Valeria · Nueva Cuenta',
      voiceId: 'newValeriaId11111',
      modelId: 'eleven_multilingual_v2' as const,
      notes: '',
      updatedAt: '',
    },
    {
      slot: 5 as const,
      label: 'Cami · Nueva Cuenta',
      voiceId: 'newCamiId55555555',
      modelId: 'eleven_flash_v2_5' as const,
      notes: '',
      updatedAt: '',
    },
  ];
  const resolvedNewCami = resolveSillyTavernVoice('cami', undefined, customPresets);
  assert.equal(resolvedNewCami.engine, 'elevenlabs');
  if (resolvedNewCami.engine === 'elevenlabs') {
    assert.equal(resolvedNewCami.voiceId, 'newCamiId55555555');
    assert.equal(resolvedNewCami.modelId, 'eleven_flash_v2_5');
  }

  const invalidExplicitEleven = resolveSillyTavernVoice('bad', 'eleven_multilingual_v2', customPresets);
  assert.equal(invalidExplicitEleven.engine, 'elevenlabs');
  if (invalidExplicitEleven.engine === 'elevenlabs') {
    assert.equal(invalidExplicitEleven.invalidVoiceId, true);
  }

  const carol = resolveSillyTavernVoice('carol');
  assert.equal(carol.engine, 'elevenlabs');
  if (carol.engine === 'elevenlabs') {
    assert.equal(carol.voiceId, 'GKTNWksJIXAi8F1P2Wfo');
    assert.equal(carol.modelId, 'eleven_v4');
  }
});

test('WAV-only profile helpers validate .wav files and derive clean profile names', () => {
  assert.equal(isWavAudioFile('muestra_valeria.wav', 'audio/wav'), true);
  assert.equal(isWavAudioFile('AUDIO.WAV', 'audio/x-wav'), true);
  assert.equal(isWavAudioFile('grabacion.wav', ''), true);
  assert.equal(isWavAudioFile('muestra.mp3', 'audio/mpeg'), false);
  assert.equal(isWavAudioFile('muestra.wav', 'audio/mpeg'), false);
  assert.equal(isWavAudioFile('nota.webm', 'audio/webm'), false);

  assert.equal(deriveProfileNameFromWavFilename('voz_valeria_prueba.wav'), 'Voz Valeria Prueba (WAV)');
  assert.equal(deriveProfileNameFromWavFilename('audio.wav'), 'Audio (WAV)');
  assert.equal(deriveProfileNameFromWavFilename('C:\\temp\\mi-locutora.wav'), 'Mi Locutora (WAV)');

  assert.equal(
    validateWavOnlyCloneInput({
      filename: 'audio.wav',
      mimeType: 'audio/wav',
      hasAudioSample: false,
    }).valid,
    false
  );
  assert.equal(
    validateWavOnlyCloneInput({
      filename: 'audio.mp3',
      mimeType: 'audio/mpeg',
      hasAudioSample: true,
    }).valid,
    false
  );
  assert.equal(
    validateWavOnlyCloneInput({
      filename: 'audio.wav',
      mimeType: 'audio/wav',
      hasAudioSample: true,
    }).valid,
    true
  );
});

test('Chatterbox settings computation, normalization, profile summary, and TTS validation work properly', () => {
  const calmSettings = computeChatterboxSettingsFromProfile({
    personalityArchetype: 'tecnica_paciente',
    contextScenario: 'soporte_paso_a_paso',
    emotion: 'calma',
    mood: 'paciente',
    language: 'es',
  });
  assert.equal(calmSettings.language, 'es');
  assert.ok(calmSettings.exaggeration >= 0.25 && calmSettings.exaggeration <= 0.4);
  assert.ok(calmSettings.cfgWeight >= 0.65 && calmSettings.cfgWeight <= 1.0);
  assert.ok(calmSettings.temperature <= 0.5);

  const energeticSettings = computeChatterboxSettingsFromProfile({
    personalityArchetype: 'narrativa_roleplay',
    contextScenario: 'roleplay_sillytavern',
    emotion: 'entusiasta',
    mood: 'urgente',
    language: 'es',
    seed: 42,
  });
  assert.ok(energeticSettings.exaggeration >= 1.0);
  assert.ok(energeticSettings.temperature >= 0.95);
  assert.equal(energeticSettings.seed, 42);

  const clamped = normalizeChatterboxSettings({
    exaggeration: 9.5,
    cfgWeight: -2,
    temperature: 0.01,
    language: 'pt',
  });
  assert.equal(clamped.exaggeration, 2.0);
  assert.equal(clamped.cfgWeight, 0.0);
  assert.equal(clamped.temperature, 0.1);
  assert.equal(clamped.language, 'pt');

  const summary = buildChatterboxProfileSummary({
    name: 'Valeria Clone',
    department: 'Atención al Cliente',
    region: 'Buenos Aires (Rioplatense)',
    personalityArchetype: 'empatica_contenedora',
    personalityNotes: 'Voz cercana para demos del proyecto',
    contextScenario: 'presentacion_institucional',
    contextNotes: 'Aprobación ejecutiva',
    emotion: 'alegre',
    mood: 'optimista',
  });
  assert.match(summary.stylePrompt, /Chatterbox zero-shot voice clone/);
  assert.match(summary.stylePrompt, /Valeria Clone/);
  assert.match(summary.stylePrompt, /Aprobación ejecutiva/);
  assert.equal(summary.traits[0], 'Chatterbox Zero-Shot');

  assert.equal(validateChatterboxTtsInput('', 'clone-1').valid, false);
  assert.equal(validateChatterboxTtsInput('Hola', '').valid, false);
  assert.equal(validateChatterboxTtsInput('Hola desde Argentina', 'clone-1').valid, true);

  const cbExport = buildExportConfigPayload({
    voice: {
      id: 'clone-demo-cb',
      name: 'Valeria Clone',
      roleTitle: 'Perfil Chatterbox WAV',
      department: 'Atención al Cliente',
      region: 'Buenos Aires (Rioplatense)',
      category: 'cloned_test',
      baseVoice: 'Kore',
      cloningEngine: 'chatterbox',
      personalityArchetype: 'empatica_contenedora',
      contextScenario: 'presentacion_institucional',
      emotion: 'alegre',
      mood: 'optimista',
      chatterboxSettings: calmSettings,
      stylePrompt: summary.stylePrompt,
      traits: summary.traits,
      createdAt: '2026-11-29T00:00:00.000Z',
    },
    scriptText: 'Hola, probando clonación con Chatterbox.',
    overrides: {
      pace: 'natural',
      warmth: 'equilibrada',
      environment: 'estudio',
    },
    endpointOrigin: 'https://vozsur.onrender.com',
    engine: 'chatterbox',
  });
  assert.equal(cbExport.engine, 'chatterbox');
  assert.equal(cbExport.endpoint, 'https://vozsur.onrender.com/api/tts/chatterbox');
  assert.equal(cbExport.voice.emotion, 'alegre');
  assert.equal(cbExport.requestPayload.emotion, 'alegre');
  assert.equal(cbExport.chatterbox?.language, 'es');
});

