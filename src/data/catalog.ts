import type {
  CallScriptTemplate,
  ChatterboxEmotionId,
  ChatterboxMoodId,
  ContextScenarioId,
  ElevenLabsVoicePreset,
  PersonalityArchetypeId,
  PromptConfiguratorState,
  VoiceIntentionOption,
  VoiceProfile,
} from '../types/voice';

export const BASE_ARGENTINE_VOICES: VoiceProfile[] = [
  {
    id: 'valentina-ar',
    name: 'Valentina Gómez',
    roleTitle: 'Atención al Cliente y Fidelización',
    department: 'Atención al Cliente',
    region: 'Buenos Aires (Rioplatense)',
    category: 'base_ar',
    baseVoice: 'Kore',
    avatarUrl: '/src/assets/images/avatar_valentina_ar_1795624207524.jpg',
    stylePrompt:
      'Warm, empathetic 28-year-old Argentine woman from Buenos Aires. Natural porteña cadence, reassuring smile in voice, crisp articulation for customer care.',
    traits: ['Voseo cálido', 'Timbre medio', 'Empatía alta'],
    createdAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'camila-ar',
    name: 'Camila Pereyra',
    roleTitle: 'Gestión de Cobranzas y Acuerdos',
    department: 'Cobranzas',
    region: 'Buenos Aires (Rioplatense)',
    category: 'base_ar',
    baseVoice: 'Zephyr',
    avatarUrl: '/src/assets/images/avatar_camila_ar_1795624207775.jpg',
    stylePrompt:
      'Composed, articulate 32-year-old Argentine woman. Polite firmness, zero harshness, balanced breath control ideal for payment agreements and verification.',
    traits: ['Dicción firme', 'Trato cordial', 'Claridad numérica'],
    createdAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'lucia-ar',
    name: 'Lucía Ferreyra',
    roleTitle: 'Ventas Consultivas y Onboarding',
    department: 'Ventas Consultivas',
    region: 'Córdoba',
    category: 'base_ar',
    baseVoice: 'Zephyr',
    avatarUrl: '/src/assets/images/avatar_lucia_ar_1795624208441.jpg',
    stylePrompt:
      'Bright, engaging 26-year-old Argentine woman with gentle Cordobesa melodic intonation. Upbeat, persuasive yet sincere tone for inbound sales.',
    traits: ['Sonrisa audible', 'Ritmo ágil', 'Tonada cordobesa'],
    createdAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'sofia-ar',
    name: 'Sofía Benítez',
    roleTitle: 'Mesa de Ayuda y Soporte Técnico',
    department: 'Mesa de Ayuda Técnica',
    region: 'Rosario',
    category: 'base_ar',
    baseVoice: 'Kore',
    avatarUrl: '/src/assets/images/avatar_sofia_ar_1795624208868.jpg',
    stylePrompt:
      'Patient, structured 34-year-old Argentine woman from Rosario. Measured pauses when dictating codes, URLs, or step-by-step troubleshooting instructions.',
    traits: ['Ritmo pausado', 'Paciente', 'Precisión técnica'],
    createdAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'julieta-misiones-ar',
    name: 'Julieta Acosta',
    roleTitle: 'Retención y Atención Cercana (NEA)',
    department: 'Retención y Fidelización',
    region: 'Posadas (Misiones)',
    category: 'base_ar',
    baseVoice: 'Kore',
    avatarUrl: '/src/assets/images/avatar_julieta_misiones_1795625437424.jpg',
    stylePrompt:
      'Warm, calm 27-year-old Argentine woman from Posadas, Misiones. Soft melodic NEA Litoral inflection, gentle approachable smile, soothing cadence ideal for retention and empathetic customer care.',
    traits: ['Tonada misionera', 'Trato sereno', 'Empatía cercana'],
    createdAt: '2026-01-15T10:00:00.000Z',
  },
];

export const INITIAL_CLONED_TEST_VOICES: VoiceProfile[] = [
  {
    id: 'clone-qa-palermo',
    name: 'Agustina (Clon QA · Palermo)',
    roleTitle: 'Perfil Clonado de Prueba — Retención',
    department: 'Retención y Fidelización',
    region: 'Buenos Aires (Rioplatense)',
    category: 'cloned_test',
    baseVoice: 'Kore',
    stylePrompt:
      'Cloned test persona modeled on a soft-spoken 30-year-old female supervisor from Palermo. Intimate microphone proximity, calm de-escalation inflection, smooth Rioplatense voseo.',
    traits: ['Perfil de prueba', 'Desescalamiento', 'Baja sibilancia'],
    sampleTranscript:
      'Hola, quedate tranquilo que lo revisamos juntos ahora mismo para darte una solución.',
    createdAt: '2026-02-10T14:30:00.000Z',
  },
  {
    id: 'clone-qa-ivr',
    name: 'Micaela (Clon QA · IVR Bancario)',
    roleTitle: 'Perfil Clonado de Prueba — IVR & Validación',
    department: 'Atención al Cliente',
    region: 'Buenos Aires (Rioplatense)',
    category: 'cloned_test',
    baseVoice: 'Zephyr',
    stylePrompt:
      'Cloned test persona modeled on an Argentine institutional IVR announcer. Neutral-warm tone, crisp enunciation of digits and menu options, studio clarity.',
    traits: ['Perfil de prueba', 'Lectura de dígitos', 'IVR'],
    sampleTranscript:
      'Bienvenido al centro de atención. Por favor, ingresá los ocho dígitos de tu DNI seguidos de numeral.',
    createdAt: '2026-02-14T09:15:00.000Z',
  },
];

export const CALL_CENTER_TEMPLATES: CallScriptTemplate[] = [
  {
    id: 'tpl-bienvenida-ivr',
    title: 'Bienvenida IVR y Validación DNI',
    department: 'Atención al Cliente',
    mode: 'single',
    text: 'Hola, gracias por comunicarte con Atención al Cliente. <breath> Soy Valentina. Para agilizar tu consulta, ¿me decís tu nombre y los últimos cuatro números de tu DNI?',
  },
  {
    id: 'tpl-retencion',
    title: 'Retención con Beneficio Comercial',
    department: 'Retención y Fidelización',
    mode: 'single',
    text: 'Entiendo perfectamente tu punto, Martín. <breath> Antes de avanzar con la baja, te cuento que tenés disponible una bonificación del cuarenta por ciento por seis meses sin permanencia. ¿Querés que la activemos ahora?',
  },
  {
    id: 'tpl-cobranza',
    title: 'Acuerdo de Pago Amigable',
    department: 'Cobranzas',
    mode: 'single',
    text: 'Buenos días, ¿hablo con Carolina? Te llamo desde el área de gestión de cuentas. Notamos un saldo pendiente de la factura de este mes y queríamos ofrecerte abonarlo en dos cuotas sin interés desde la app.',
  },
  {
    id: 'tpl-soporte',
    title: 'Guía de Reinicio Técnico',
    department: 'Mesa de Ayuda Técnica',
    mode: 'single',
    text: 'Quedate tranquila que lo resolvemos en un minuto. <breath> Fijate en la parte trasera del módem, presioná el botón gris durante diez segundos y contame qué color toma la luz principal.',
  },
  {
    id: 'tpl-dual-llamada',
    title: 'Llamada Entrante: Consulta de Facturación',
    department: 'Atención al Cliente',
    mode: 'dialogue',
    text: '',
    dialogueLines: [
      {
        speaker: 'Agente',
        text: 'Buenas tardes, gracias por llamar a Soporte. <breath> Mi nombre es Valentina, ¿en qué te puedo ayudar hoy?',
      },
      {
        speaker: 'Cliente',
        text: 'Hola Valentina, ¿qué tal? Mirá, me llegó un cargo extra en la factura de este mes y no entiendo de qué es.',
      },
      {
        speaker: 'Agente',
        text: '|mhm| Claro, te entiendo. Quedate tranquilo que ya mismo lo reviso en tu cuenta. ¿Me pasás tu número de DNI, por favor?',
      },
      {
        speaker: 'Cliente',
        text: 'Sí, |dale| es treinta y cuatro millones doscientos diez mil ciento ochenta.',
      },
      {
        speaker: 'Agente',
        text: 'Perfecto, ahí lo encontré. <breath> Efectivamente fue un error de bonificación que ya te estoy reintegrando en el acto.',
      },
    ],
  },
];

export const BATCH_QA_PHRASES = [
  {
    id: 'qa-saludo',
    label: 'Saludo y apertura',
    text: 'Hola, buenas tardes. Gracias por comunicarte con nuestro centro de atención, ¿con quién tengo el gusto de hablar?',
  },
  {
    id: 'qa-dni',
    label: 'Confirmación numérica',
    text: 'Perfecto, me confirmás entonces tu DNI treinta y cinco millones ochocientos cuarenta mil doscientos nueve, ¿es correcto?',
  },
  {
    id: 'qa-empatia',
    label: 'Contención y empatía',
    text: 'Entiendo tu molestia y te pido disculpas por la demora. Quedate tranquilo que me ocupo personalmente de dejarlo resuelto hoy.',
  },
  {
    id: 'qa-cierre',
    label: 'Cierre de llamada',
    text: 'Tu número de gestión es el cuatro ocho nueve dos. ¿Te puedo ayudar con algo más antes de finalizar la llamada? Que tengas un excelente día.',
  },
];

export const VOICE_INTENTIONS: VoiceIntentionOption[] = [
  {
    id: 'atencion_empatica',
    label: 'Contención y Empatía',
    badge: 'Retención',
    description: 'Calma tensiones en reclamos, baja la fricción y transmite cercanía genuina.',
    promptFragment:
      'Empathetic de-escalation intention: soothing, attentive vocal warmth that validates the customer calmly without sounding scripted.',
    recommendedPace: 'pausado',
    recommendedWarmth: 'calida',
    elevenLabsDefaults: {
      stability: 0.58,
      similarityBoost: 0.78,
      style: 0.35,
      useSpeakerBoost: true,
    },
  },
  {
    id: 'cobranza_firme',
    label: 'Cobranza y Acuerdos',
    badge: 'Gestión Mora',
    description: 'Firmeza cordial y segura para negociar cuotas, fechas de pago y montos.',
    promptFragment:
      'Polite assertive collection intention: composed, respectful authority with crisp articulation on amounts and payment dates.',
    recommendedPace: 'natural',
    recommendedWarmth: 'formal',
    elevenLabsDefaults: {
      stability: 0.72,
      similarityBoost: 0.8,
      style: 0.2,
      useSpeakerBoost: true,
    },
  },
  {
    id: 'venta_consultiva',
    label: 'Venta Consultiva',
    badge: 'Comercial',
    description: 'Sonrisa audible, dinamismo natural y persuasión amable para ofrecer planes.',
    promptFragment:
      'Consultative sales intention: upbeat audible smile, inviting inflection, persuasive yet authentic conversational rhythm.',
    recommendedPace: 'agil',
    recommendedWarmth: 'calida',
    elevenLabsDefaults: {
      stability: 0.45,
      similarityBoost: 0.75,
      style: 0.55,
      useSpeakerBoost: true,
    },
  },
  {
    id: 'soporte_guiado',
    label: 'Soporte Paso a Paso',
    badge: 'Mesa Técnica',
    description: 'Pausas claras al dictar instrucciones, dígitos, códigos o reinicios.',
    promptFragment:
      'Structured technical support intention: patient instructional pacing, deliberate micro-pauses before codes, digits, and action steps.',
    recommendedPace: 'pausado',
    recommendedWarmth: 'equilibrada',
    elevenLabsDefaults: {
      stability: 0.68,
      similarityBoost: 0.82,
      style: 0.18,
      useSpeakerBoost: true,
    },
  },
  {
    id: 'ivr_institucional',
    label: 'IVR / Locución Neutra',
    badge: 'Automático',
    description: 'Cadencia estable e institucional para menús telefónicos y validación de DNI.',
    promptFragment:
      'Institutional IVR announcer intention: consistent level cadence, neutral clarity on menu digits and legal disclosures.',
    recommendedPace: 'natural',
    recommendedWarmth: 'formal',
    elevenLabsDefaults: {
      stability: 0.82,
      similarityBoost: 0.8,
      style: 0.1,
      useSpeakerBoost: true,
    },
  },
  {
    id: 'urgencia_resolutiva',
    label: 'Resolución Ágil',
    badge: 'Prioridad',
    description: 'Transmite eficiencia inmediata y seguridad en gestiones urgentes o fraudes.',
    promptFragment:
      'Decisive high-priority resolution intention: focused, reassuring confidence that conveys immediate action without rushing intelligibility.',
    recommendedPace: 'agil',
    recommendedWarmth: 'equilibrada',
    elevenLabsDefaults: {
      stability: 0.62,
      similarityBoost: 0.78,
      style: 0.3,
      useSpeakerBoost: true,
    },
  },
];

export const DEFAULT_ELEVENLABS_PRESETS: ElevenLabsVoicePreset[] = [
  {
    slot: 1,
    label: 'Valeria · ElevenLabs',
    voiceId: '9oPKasc15pfAbMr7N6Gs',
    modelId: 'eleven_multilingual_v2',
    notes: 'Preset 1 · Voz Valeria configurada para atención y contención en ElevenLabs.',
    updatedAt: '2026-11-26T00:00:00.000Z',
  },
  {
    slot: 2,
    label: 'Barbie · ElevenLabs',
    voiceId: 'mPteaOsPT4FrQ0lJIVEm',
    modelId: 'eleven_multilingual_v2',
    notes: 'Preset 2 · Voz Barbie configurada para gestión comercial, cobranzas o IVR.',
    updatedAt: '2026-11-26T00:00:00.000Z',
  },
  {
    slot: 3,
    label: 'Navy · ElevenLabs',
    voiceId: '6IZ0Ae2RE8wd443OMsV2',
    modelId: 'eleven_flash_v2_5',
    notes: 'Preset 3 · Voz Navy configurada para respuestas ágiles y baja latencia.',
    updatedAt: '2026-11-26T00:00:00.000Z',
  },
  {
    slot: 4,
    label: 'Melisa · ElevenLabs',
    voiceId: '4wDRKlxcHNOFO5kBvE81',
    modelId: 'eleven_multilingual_v2',
    notes: 'Preset 4 · Operadora de call center Melisa para atención y soporte delivery.',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    slot: 5,
    label: 'Cami · ElevenLabs',
    voiceId: 'IJwM6jaXXaJ834MtUle6',
    modelId: 'eleven_multilingual_v2',
    notes: 'Preset 5 · Voz Cami configurada en ElevenLabs para atención y pruebas.',
    updatedAt: '2026-12-04T00:00:00.000Z',
  },
  {
    slot: 6,
    label: 'Carol · ElevenLabs',
    voiceId: 'GKTNWksJIXAi8F1P2Wfo',
    modelId: 'eleven_v4',
    notes: 'Preset 6 · Voz Carol configurada en ElevenLabs con soporte expresivo eleven_v4.',
    updatedAt: '2026-12-11T00:00:00.000Z',
  },
];

// IDs semilla pertenecientes a la configuración histórica previa al cambio de cuenta.
// Se mantienen solo como referencia inicial hasta que el usuario sincronice y reasigne
// los voice_id reales de su cuenta actual de ElevenLabs.
export const LEGACY_ELEVENLABS_SEED_IDS: ReadonlySet<string> = new Set([
  '9oPKasc15pfAbMr7N6Gs',
  'mPteaOsPT4FrQ0lJIVEm',
  '6IZ0Ae2RE8wd443OMsV2',
  '4wDRKlxcHNOFO5kBvE81',
  'IJwM6jaXXaJ834MtUle6',
  'EXAVITQu4vr4xnSDxMaL',
  '21m00Tcm4TlvDq8ikWAM',
  'XB0fDUnXU5powFXDhCwa',
]);

export const PROMPT_NEED_SCENARIOS: Array<{
  id: string;
  label: string;
  defaultGoal: string;
  defaultAudience: string;
}> = [
  {
    id: 'reclamo_facturacion',
    label: 'Reclamo y Desescalamiento',
    defaultGoal: 'Contener al cliente ante un cargo inesperado, validar DNI y confirmar reintegro sin fricción.',
    defaultAudience: 'Cliente molesto o ansioso que llama por segunda vez',
  },
  {
    id: 'cobranza_preventiva',
    label: 'Cobranza y Acuerdos de Pago',
    defaultGoal: 'Informar saldo vencido con respeto y cerrar compromiso de pago en cuotas desde la app.',
    defaultAudience: 'Titular de cuenta con mora temprana (5 a 20 días)',
  },
  {
    id: 'venta_upsell',
    label: 'Venta Consultiva / Retención',
    defaultGoal: 'Presentar bonificación comercial o mejora de plan destacando ahorro mensual concreto.',
    defaultAudience: 'Cliente actual evaluando cambiar o dar de baja su servicio',
  },
  {
    id: 'soporte_tecnico',
    label: 'Mesa de Ayuda y Validación',
    defaultGoal: 'Guiar reinicio de equipo o validación de cuenta paso a paso confirmando cada paso.',
    defaultAudience: 'Usuario no técnico que necesita instrucciones simples y pausadas',
  },
  {
    id: 'ivr_menu',
    label: 'IVR y Derivación Automática',
    defaultGoal: 'Dar bienvenida institucional, solicitar DNI y orientar opciones numéricas con máxima claridad.',
    defaultAudience: 'Llamante entrante desde telefonía móvil o línea fija SIP',
  },
  {
    id: 'personalizado',
    label: 'Necesidad Personalizada',
    defaultGoal: '',
    defaultAudience: '',
  },
];

export const PROMPT_SPEECH_RULES: Array<{ id: string; label: string; directive: string }> = [
  {
    id: 'voseo_ar',
    label: 'Usar voseo argentino natural',
    directive: 'Use authentic Argentine voseo (vos, decime, quedate tranquilo) without slang.',
  },
  {
    id: 'digitos_claros',
    label: 'Pausar al dictar DNI, montos y códigos',
    directive: 'Articulate numbers, DNI digits, prices, and confirmation codes with slight deliberate pauses.',
  },
  {
    id: 'cero_tecnicismos',
    label: 'Lenguaje claro sin tecnicismos',
    directive: 'Keep phrasing simple, everyday, and free of corporate jargon.',
  },
  {
    id: 'cierre_gestion',
    label: 'Cerrar confirmando próximo paso',
    directive: 'Close with reassuring certainty and clear next-step confirmation.',
  },
];

export const DEFAULT_PROMPT_CONFIGURATOR_STATE: PromptConfiguratorState = {
  needPreset: 'reclamo_facturacion',
  goal: 'Contener al cliente ante un cargo inesperado, validar DNI y confirmar reintegro sin fricción.',
  audienceProfile: 'Cliente molesto o ansioso que llama por segunda vez',
  speechRules: ['voseo_ar', 'digitos_claros', 'cierre_gestion'],
  extraNotes: '',
  customPrompt: '',
};

export const CHATTERBOX_PERSONALITY_ARCHETYPES: Array<{
  id: PersonalityArchetypeId;
  label: string;
  description: string;
  promptHint: string;
  baseTemperature: number;
}> = [
  {
    id: 'empatica_contenedora',
    label: 'Empática y Contenedora',
    description: 'Escucha activa, trato sereno y cercanía genuina para bajar tensión.',
    promptHint: 'Warm empathetic listener, gentle reassurance, smooth cadence',
    baseTemperature: 0.72,
  },
  {
    id: 'comercial_entusiasta',
    label: 'Comercial y Persuasiva',
    description: 'Sonrisa audible, agilidad natural y energía positiva en cada frase.',
    promptHint: 'Upbeat persuasive communicator, audible smile, engaging rhythm',
    baseTemperature: 0.85,
  },
  {
    id: 'ejecutiva_firme',
    label: 'Ejecutiva Firme y Clara',
    description: 'Seguridad, precisión en cifras y autoridad cordial sin dureza.',
    promptHint: 'Confident composed executive, crisp diction, polite authority',
    baseTemperature: 0.58,
  },
  {
    id: 'tecnica_paciente',
    label: 'Técnica Paciente',
    description: 'Didáctica y ordenada; marca pausas claras al guiar pasos o códigos.',
    promptHint: 'Methodical patient specialist, measured pauses, clear instructions',
    baseTemperature: 0.52,
  },
  {
    id: 'cercana_conversacional',
    label: 'Cercana y Conversacional',
    description: 'Naturalidad espontánea, habla cotidiana y tono relajado.',
    promptHint: 'Natural conversational voice, relaxed spontaneous inflection',
    baseTemperature: 0.82,
  },
  {
    id: 'narrativa_roleplay',
    label: 'Expresiva / Personaje',
    description: 'Matices dramáticos e inflexiones abiertas para pruebas narrativas y SillyTavern.',
    promptHint: 'Expressive character voice, dynamic emotional range, rich storytelling',
    baseTemperature: 0.94,
  },
];

export const CHATTERBOX_CONTEXT_SCENARIOS: Array<{
  id: ContextScenarioId;
  label: string;
  description: string;
  promptHint: string;
  baseCfgWeight: number;
}> = [
  {
    id: 'atencion_reclamos',
    label: 'Atención y Reclamos',
    description: 'Contención en llamadas de soporte o facturación sensible.',
    promptHint: 'Customer care de-escalation call context',
    baseCfgWeight: 0.5,
  },
  {
    id: 'venta_fidelizacion',
    label: 'Ventas y Fidelización',
    description: 'Presentación de beneficios, upgrades y retención comercial.',
    promptHint: 'Consultative retention and commercial offer context',
    baseCfgWeight: 0.45,
  },
  {
    id: 'cobranza_acuerdos',
    label: 'Cobranzas y Acuerdos',
    description: 'Negociación respetuosa de cuotas, vencimientos y confirmaciones.',
    promptHint: 'Respectful payment agreement and verification context',
    baseCfgWeight: 0.58,
  },
  {
    id: 'soporte_paso_a_paso',
    label: 'Soporte Paso a Paso',
    description: 'Instrucciones técnicas, dictado de códigos y diagnósticos.',
    promptHint: 'Step-by-step guided technical support context',
    baseCfgWeight: 0.62,
  },
  {
    id: 'ivr_validacion',
    label: 'IVR y Validación',
    description: 'Locución estable para menús automáticos y lectura de DNI.',
    promptHint: 'Automated IVR menu and identity validation context',
    baseCfgWeight: 0.68,
  },
  {
    id: 'roleplay_sillytavern',
    label: 'SillyTavern / Diálogo Libre',
    description: 'Conversación abierta con matices emocionales y respuesta fluida.',
    promptHint: 'Interactive character dialogue and SillyTavern TTS context',
    baseCfgWeight: 0.4,
  },
  {
    id: 'presentacion_institucional',
    label: 'Demo y Presentación de Proyecto',
    description: 'Locución cuidada para aprobaciones, demos y videos de producto.',
    promptHint: 'Polished executive project demo and approval presentation context',
    baseCfgWeight: 0.55,
  },
];

export const CHATTERBOX_EMOTIONS: Array<{
  id: ChatterboxEmotionId;
  label: string;
  description: string;
  exaggeration: number;
  cfgDelta: number;
}> = [
  { id: 'neutral', label: 'Neutral / Equilibrada', description: 'Tono limpio sin exageración emocional.', exaggeration: 0.48, cfgDelta: 0 },
  { id: 'alegre', label: 'Alegre / Amable', description: 'Sonrisa audible y calidez positiva.', exaggeration: 0.68, cfgDelta: -0.04 },
  { id: 'empatica', label: 'Empática / Contenedora', description: 'Suavidad afectiva que acompaña al interlocutor.', exaggeration: 0.62, cfgDelta: 0.02 },
  { id: 'calma', label: 'Calma / Serena', description: 'Cadencia tranquila que transmite paz y control.', exaggeration: 0.36, cfgDelta: 0.08 },
  { id: 'entusiasta', label: 'Entusiasta / Motivadora', description: 'Alta vitalidad y énfasis dinámico.', exaggeration: 0.88, cfgDelta: -0.08 },
  { id: 'firme', label: 'Firme / Segura', description: 'Convicción clara y postura decidida.', exaggeration: 0.58, cfgDelta: 0.08 },
  { id: 'comprensiva', label: 'Comprensiva / Suave', description: 'Cercanía delicada ante situaciones difíciles.', exaggeration: 0.54, cfgDelta: 0.04 },
  { id: 'seria', label: 'Seria / Formal', description: 'Sobriedad institucional sin inflexiones alegres.', exaggeration: 0.32, cfgDelta: 0.12 },
  { id: 'sorprendida', label: 'Sorprendida / Expresiva', description: 'Inflexión ascendente y reacción viva.', exaggeration: 0.96, cfgDelta: -0.1 },
  { id: 'melancolica', label: 'Melancólica / Reflexiva', description: 'Aire suave, pausado y ligeramente nostálgico.', exaggeration: 0.42, cfgDelta: 0.06 },
];

export const CHATTERBOX_MOODS: Array<{
  id: ChatterboxMoodId;
  label: string;
  description: string;
  exaggerationDelta: number;
  temperatureDelta: number;
  cfgDelta: number;
}> = [
  { id: 'equilibrado', label: 'Equilibrado', description: 'Balance estable entre naturalidad y claridad.', exaggerationDelta: 0, temperatureDelta: 0, cfgDelta: 0 },
  { id: 'optimista', label: 'Optimista y Luminoso', description: 'Anima la frase con apertura y energía cordial.', exaggerationDelta: 0.12, temperatureDelta: 0.08, cfgDelta: -0.04 },
  { id: 'paciente', label: 'Paciente y Pausado', description: 'Ritmo sereno con respiración amplia.', exaggerationDelta: -0.08, temperatureDelta: -0.1, cfgDelta: 0.1 },
  { id: 'urgente', label: 'Urgente / Enérgico', description: 'Mayor velocidad e intensidad resolutiva.', exaggerationDelta: 0.18, temperatureDelta: 0.06, cfgDelta: -0.12 },
  { id: 'cercano', label: 'Cercano y Confiado', description: 'Calidez cotidiana como hablando cara a cara.', exaggerationDelta: 0.06, temperatureDelta: 0.08, cfgDelta: -0.03 },
  { id: 'reflexivo', label: 'Reflexivo / Íntimo', description: 'Volumen contenido y matiz introspectivo.', exaggerationDelta: -0.05, temperatureDelta: -0.05, cfgDelta: 0.06 },
  { id: 'profesional', label: 'Profesional / Corporativo', description: 'Estabilidad limpia para presentaciones y QA.', exaggerationDelta: -0.1, temperatureDelta: -0.12, cfgDelta: 0.1 },
  { id: 'distendido', label: 'Distendido / Creativo', description: 'Mayor espontaneidad prosódica para pruebas libres.', exaggerationDelta: 0.14, temperatureDelta: 0.14, cfgDelta: -0.06 },
];
