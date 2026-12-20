import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  BASE_ARGENTINE_VOICES,
  DEFAULT_ELEVENLABS_PRESETS,
  INITIAL_CLONED_TEST_VOICES,
} from '../data/catalog.ts';
import type {
  ArgentineRegion,
  CallCenterDepartment,
  ChatterboxEmotionId,
  ChatterboxMoodId,
  ChatterboxSettings,
  CloningEngine,
  ContextScenarioId,
  ConvaiConversationRecord,
  ElevenLabsModelId,
  ElevenLabsVoicePreset,
  GeminiVoiceName,
  GeneratedClip,
  PersonalityArchetypeId,
  VoiceProfile,
} from '../types/voice.ts';
import { isValidElevenLabsVoiceId, sanitizeId } from '../utils/voiceLogic.ts';

const DATA_ROOT = path.resolve(process.cwd(), 'data');
const CLIPS_DIR = path.resolve(DATA_ROOT, 'clips');
const SAMPLES_DIR = path.resolve(DATA_ROOT, 'samples');
const STORE_FILE = path.resolve(DATA_ROOT, 'store.json');

interface PersistedData {
  clonedVoices: VoiceProfile[];
  clips: GeneratedClip[];
  elevenLabsPresets?: ElevenLabsVoicePreset[];
  convaiConversations?: ConvaiConversationRecord[];
}

interface ClonedVoiceRow {
  id: string;
  name: string;
  role_title: string;
  department: string;
  region: string;
  base_voice: string;
  style_prompt: string;
  traits: unknown;
  sample_transcript: string | null;
  sample_storage_path: string | null;
  profile_config?: unknown;
  created_at: string;
}

interface GeneratedClipRow {
  id: string;
  mode: string;
  voice_id: string;
  voice_name: string;
  title: string;
  text_preview: string;
  storage_path: string;
  duration_sec: number | string;
  latency_ms: number;
  model: string;
  created_at: string;
}

let cachedSupabase: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return false;
  if (url.includes('YOUR_PROJECT_REF') || key.includes('YOUR_SUPABASE')) return false;
  return url.startsWith('https://') || url.startsWith('http://');
}

function getSupabase(): SupabaseClient {
  if (!cachedSupabase) {
    const url = process.env.SUPABASE_URL!.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
    cachedSupabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedSupabase;
}

function getStorageBucket(): string {
  return process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'vozsur-audio';
}

function ensureDirectories(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(SAMPLES_DIR, { recursive: true });
}

function resolveInside(baseDir: string, filename: string): string {
  const safeName = path.basename(filename);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Ruta de archivo fuera del directorio permitido.');
  }
  return resolved;
}

function readLocalStore(): PersistedData {
  ensureDirectories();
  if (!fs.existsSync(STORE_FILE)) {
    const initial: PersistedData = {
      clonedVoices: INITIAL_CLONED_TEST_VOICES,
      clips: [],
    };
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    return {
      clonedVoices: Array.isArray(parsed.clonedVoices)
        ? parsed.clonedVoices
        : INITIAL_CLONED_TEST_VOICES,
      clips: Array.isArray(parsed.clips) ? parsed.clips : [],
      elevenLabsPresets: Array.isArray(parsed.elevenLabsPresets)
        ? parsed.elevenLabsPresets
        : undefined,
      convaiConversations: Array.isArray(parsed.convaiConversations)
        ? parsed.convaiConversations
        : [],
    };
  } catch {
    return {
      clonedVoices: INITIAL_CLONED_TEST_VOICES,
      clips: [],
    };
  }
}

function writeLocalStore(data: PersistedData): void {
  ensureDirectories();
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function extractProfileConfig(voice: VoiceProfile) {
  return {
    cloningEngine: voice.cloningEngine,
    personalityArchetype: voice.personalityArchetype,
    personalityNotes: voice.personalityNotes,
    contextScenario: voice.contextScenario,
    contextNotes: voice.contextNotes,
    emotion: voice.emotion,
    mood: voice.mood,
    chatterboxSettings: voice.chatterboxSettings,
  };
}

function mapClonedRow(row: ClonedVoiceRow, localFallback?: VoiceProfile): VoiceProfile {
  const sampleFilename = row.sample_storage_path ? path.basename(row.sample_storage_path) : null;
  const cfg =
    typeof row.profile_config === 'object' && row.profile_config !== null
      ? (row.profile_config as Record<string, unknown>)
      : {};

  return {
    id: row.id,
    name: row.name,
    roleTitle: row.role_title,
    department: row.department as CallCenterDepartment,
    region: row.region as ArgentineRegion,
    category: 'cloned_test',
    baseVoice: row.base_voice as GeminiVoiceName,
    cloningEngine:
      (cfg.cloningEngine as CloningEngine | undefined) ?? localFallback?.cloningEngine,
    personalityArchetype:
      (cfg.personalityArchetype as PersonalityArchetypeId | undefined) ??
      localFallback?.personalityArchetype,
    personalityNotes:
      (typeof cfg.personalityNotes === 'string' ? cfg.personalityNotes : undefined) ??
      localFallback?.personalityNotes,
    contextScenario:
      (cfg.contextScenario as ContextScenarioId | undefined) ?? localFallback?.contextScenario,
    contextNotes:
      (typeof cfg.contextNotes === 'string' ? cfg.contextNotes : undefined) ??
      localFallback?.contextNotes,
    emotion: (cfg.emotion as ChatterboxEmotionId | undefined) ?? localFallback?.emotion,
    mood: (cfg.mood as ChatterboxMoodId | undefined) ?? localFallback?.mood,
    chatterboxSettings:
      (cfg.chatterboxSettings as ChatterboxSettings | undefined) ?? localFallback?.chatterboxSettings,
    stylePrompt: row.style_prompt,
    traits: Array.isArray(row.traits) ? row.traits.map(String) : ['Perfil clonado'],
    sampleTranscript: row.sample_transcript ?? undefined,
    sampleAudioUrl: sampleFilename
      ? `/api/samples/${sampleFilename}`
      : localFallback?.sampleAudioUrl,
    createdAt: row.created_at,
  };
}

function mapClipRow(row: GeneratedClipRow): GeneratedClip {
  const filename = path.basename(row.storage_path);
  const audioFormat = filename.endsWith('.mp3') ? 'mp3' : 'wav';
  const engine = row.model.startsWith('eleven_')
    ? 'elevenlabs'
    : row.model.startsWith('chatterbox')
      ? 'chatterbox'
      : 'gemini';
  return {
    id: row.id,
    mode: (row.mode === 'dialogue' || row.mode === 'qa_batch' ? row.mode : 'single') as GeneratedClip['mode'],
    engine,
    audioFormat,
    voiceId: row.voice_id,
    voiceName: row.voice_name,
    title: row.title,
    textPreview: row.text_preview,
    audioUrl: `/api/clips/${filename}`,
    durationSec: Number(row.duration_sec) || 0,
    latencyMs: Number(row.latency_ms) || 0,
    model: row.model,
    createdAt: row.created_at,
  };
}

export async function listAllVoices(): Promise<VoiceProfile[]> {
  const localVoices = readLocalStore().clonedVoices;
  const localById = new Map(localVoices.map((v) => [v.id, v]));
  if (!isSupabaseConfigured()) {
    return [...BASE_ARGENTINE_VOICES, ...localVoices];
  }

  const sb = getSupabase();
  const { data, error } = await sb
    .from('cloned_voices')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[Supabase listAllVoices] Fallback a almacenamiento local:', error.message);
    return [...BASE_ARGENTINE_VOICES, ...localVoices];
  }

  const cloned = (data as ClonedVoiceRow[]).map((row) => mapClonedRow(row, localById.get(row.id)));
  const seen = new Set(cloned.map((v) => v.id));
  const mergedCloned = [
    ...cloned,
    ...localVoices.filter((v) => !seen.has(v.id) && v.id !== 'clone-qa-palermo' && v.id !== 'clone-qa-ivr'),
  ];
  return [...BASE_ARGENTINE_VOICES, ...mergedCloned];
}

export async function findVoiceById(id: string): Promise<VoiceProfile | undefined> {
  const safe = sanitizeId(id);
  const voices = await listAllVoices();
  return voices.find((v) => v.id === safe);
}

function addClonedVoiceLocally(voice: VoiceProfile): VoiceProfile {
  const store = readLocalStore();
  store.clonedVoices = [voice, ...store.clonedVoices.filter((v) => v.id !== voice.id)];
  writeLocalStore(store);
  return voice;
}

export async function addClonedVoice(voice: VoiceProfile): Promise<VoiceProfile> {
  if (!isSupabaseConfigured()) {
    return addClonedVoiceLocally(voice);
  }

  const sb = getSupabase();
  const sampleStoragePath = voice.sampleAudioUrl
    ? `samples/${path.basename(voice.sampleAudioUrl)}`
    : null;

  const baseRow = {
    id: voice.id,
    name: voice.name,
    role_title: voice.roleTitle,
    department: voice.department,
    region: voice.region,
    base_voice: voice.baseVoice,
    style_prompt: voice.stylePrompt,
    traits: voice.traits,
    sample_transcript: voice.sampleTranscript ?? null,
    sample_storage_path: sampleStoragePath,
    created_at: voice.createdAt,
  };

  const { error } = await sb.from('cloned_voices').insert({
    ...baseRow,
    profile_config: extractProfileConfig(voice),
  });

  if (error) {
    const missingColumn =
      error.code === '42703' ||
      error.code === 'PGRST204' ||
      error.message.includes('profile_config');

    if (missingColumn) {
      const retry = await sb.from('cloned_voices').insert(baseRow);
      addClonedVoiceLocally(voice);
      if (!retry.error) {
        return voice;
      }
      console.warn(
        '[Supabase addClonedVoice retry] Fallback a almacenamiento local:',
        retry.error.code,
        retry.error.message
      );
      return voice;
    }

    console.warn('[Supabase addClonedVoice] Fallback a almacenamiento local:', error.code, error.message);
    return addClonedVoiceLocally(voice);
  }

  return voice;
}

export async function removeClonedVoice(id: string): Promise<boolean> {
  const safe = sanitizeId(id);
  const isBase = BASE_ARGENTINE_VOICES.some((v) => v.id === safe);
  if (isBase) return false;

  let removedLocally = false;
  const store = readLocalStore();
  const localTarget = store.clonedVoices.find((v) => v.id === safe);
  if (localTarget) {
    if (localTarget.sampleAudioUrl) {
      const sampleName = path.basename(localTarget.sampleAudioUrl);
      try {
        const samplePath = resolveInside(SAMPLES_DIR, sampleName);
        if (fs.existsSync(samplePath)) {
          fs.unlinkSync(samplePath);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    store.clonedVoices = store.clonedVoices.filter((v) => v.id !== safe);
    writeLocalStore(store);
    removedLocally = true;
  }

  if (!isSupabaseConfigured()) {
    return removedLocally;
  }

  const sb = getSupabase();
  const { data: existing } = await sb
    .from('cloned_voices')
    .select('id, sample_storage_path')
    .eq('id', safe)
    .maybeSingle();

  if (!existing) return removedLocally;

  const samplePath = (existing as { sample_storage_path?: string | null }).sample_storage_path;
  if (samplePath) {
    await sb.storage.from(getStorageBucket()).remove([samplePath]);
  }

  const { error } = await sb.from('cloned_voices').delete().eq('id', safe);
  if (error) {
    console.warn('[Supabase removeClonedVoice]', error.message);
    return removedLocally;
  }
  return true;
}

export async function saveReferenceSample(base64: string, mimeType: string): Promise<string> {
  const extMap: Record<string, string> = {
    'audio/wav': 'wav',
    'audio/wave': 'wav',
    'audio/x-wav': 'wav',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
  };
  const ext = extMap[mimeType.toLowerCase()] || 'webm';
  const id = `sample-${crypto.randomUUID()}`;
  const filename = `${id}.${ext}`;
  const buffer = Buffer.from(base64, 'base64');

  if (!isSupabaseConfigured()) {
    ensureDirectories();
    const fullPath = resolveInside(SAMPLES_DIR, filename);
    fs.writeFileSync(fullPath, buffer);
    return `/api/samples/${filename}`;
  }

  const sb = getSupabase();
  const storagePath = `samples/${filename}`;
  const { error } = await sb.storage.from(getStorageBucket()).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: true,
  });

  if (error) {
    console.warn('[Supabase saveReferenceSample] Fallback a disco local:', error.message);
    ensureDirectories();
    const fullPath = resolveInside(SAMPLES_DIR, filename);
    fs.writeFileSync(fullPath, buffer);
    return `/api/samples/${filename}`;
  }

  return `/api/samples/${filename}`;
}

export async function readSampleAudio(
  filename: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[a-zA-Z0-9_-]+\.(wav|mp3|webm|ogg|m4a)$/.test(filename)) {
    return null;
  }
  const ext = path.extname(filename).slice(1).toLowerCase();
  const mimeMap: Record<string, string> = {
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
    webm: 'audio/webm',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';

  if (isSupabaseConfigured()) {
    const sb = getSupabase();
    const { data, error } = await sb.storage
      .from(getStorageBucket())
      .download(`samples/${filename}`);

    if (!error && data) {
      const arr = await data.arrayBuffer();
      return { buffer: Buffer.from(arr), contentType };
    }
  }

  const fullPath = resolveInside(SAMPLES_DIR, filename);
  if (!fs.existsSync(fullPath)) return null;
  return { buffer: fs.readFileSync(fullPath), contentType };
}

function saveClipLocally(
  id: string,
  filename: string,
  audioBuffer: Buffer,
  meta: Omit<GeneratedClip, 'id' | 'audioUrl' | 'createdAt'>,
  format: 'wav' | 'mp3',
  createdAt: string
): GeneratedClip {
  ensureDirectories();
  const fullPath = resolveInside(CLIPS_DIR, filename);
  fs.writeFileSync(fullPath, audioBuffer);

  const clip: GeneratedClip = {
    id,
    ...meta,
    audioFormat: format,
    audioUrl: `/api/clips/${filename}`,
    createdAt,
  };

  const store = readLocalStore();
  store.clips = [clip, ...store.clips.filter((c) => c.id !== id)].slice(0, 40);
  writeLocalStore(store);
  return clip;
}

export async function saveClipAudio(
  audioBuffer: Buffer,
  meta: Omit<GeneratedClip, 'id' | 'audioUrl' | 'createdAt'>,
  format: 'wav' | 'mp3' = 'wav'
): Promise<GeneratedClip> {
  const id = `clip-${crypto.randomUUID()}`;
  const filename = `${id}.${format}`;
  const contentType = format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
  const createdAt = new Date().toISOString();

  if (!isSupabaseConfigured()) {
    return saveClipLocally(id, filename, audioBuffer, meta, format, createdAt);
  }

  try {
    const sb = getSupabase();
    const storagePath = `clips/${filename}`;
    const { error: uploadErr } = await sb.storage
      .from(getStorageBucket())
      .upload(storagePath, audioBuffer, {
        contentType,
        upsert: true,
      });

    if (uploadErr) {
      console.warn('[Supabase saveClipAudio upload] Fallback a disco local:', uploadErr.message);
      return saveClipLocally(id, filename, audioBuffer, meta, format, createdAt);
    }

    const { error: dbErr } = await sb.from('generated_clips').insert({
      id,
      mode: meta.mode,
      voice_id: meta.voiceId,
      voice_name: meta.voiceName,
      title: meta.title,
      text_preview: meta.textPreview,
      storage_path: storagePath,
      duration_sec: Number(meta.durationSec.toFixed(2)) || 0,
      latency_ms: Math.round(meta.latencyMs) || 0,
      model: meta.model,
      created_at: createdAt,
    });

    if (dbErr) {
      console.warn(
        '[Supabase saveClipAudio db] Fallback a disco local:',
        dbErr.code,
        dbErr.message
      );
      return saveClipLocally(id, filename, audioBuffer, meta, format, createdAt);
    }

    return {
      id,
      ...meta,
      audioFormat: format,
      audioUrl: `/api/clips/${filename}`,
      createdAt,
    };
  } catch (err) {
    console.warn('[Supabase saveClipAudio] Excepción, usando disco local:', err);
    return saveClipLocally(id, filename, audioBuffer, meta, format, createdAt);
  }
}

export async function listClips(): Promise<GeneratedClip[]> {
  const localClips = readLocalStore().clips;
  if (!isSupabaseConfigured()) {
    return localClips;
  }

  const sb = getSupabase();
  const { data, error } = await sb
    .from('generated_clips')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) {
    console.warn('[Supabase listClips] Fallback a almacenamiento local:', error.message);
    return localClips;
  }

  const remoteClips = (data as GeneratedClipRow[]).map(mapClipRow);
  const seen = new Set(remoteClips.map((c) => c.id));
  const merged = [...remoteClips, ...localClips.filter((c) => !seen.has(c.id))]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40);
  return merged;
}

export async function readClipAudio(
  filename: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[a-zA-Z0-9_-]+\.(wav|mp3)$/.test(filename)) {
    return null;
  }
  const contentType = filename.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';

  if (isSupabaseConfigured()) {
    const sb = getSupabase();
    const { data, error } = await sb.storage
      .from(getStorageBucket())
      .download(`clips/${filename}`);

    if (!error && data) {
      const arr = await data.arrayBuffer();
      return { buffer: Buffer.from(arr), contentType };
    }
  }

  const fullPath = resolveInside(CLIPS_DIR, filename);
  if (!fs.existsSync(fullPath)) return null;
  return { buffer: fs.readFileSync(fullPath), contentType };
}

export async function removeClip(id: string): Promise<boolean> {
  const safe = sanitizeId(id);

  let removedLocally = false;
  const store = readLocalStore();
  if (store.clips.some((c) => c.id === safe)) {
    for (const ext of ['wav', 'mp3'] as const) {
      try {
        const clipPath = resolveInside(CLIPS_DIR, `${safe}.${ext}`);
        if (fs.existsSync(clipPath)) {
          fs.unlinkSync(clipPath);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    store.clips = store.clips.filter((c) => c.id !== safe);
    writeLocalStore(store);
    removedLocally = true;
  }

  if (!isSupabaseConfigured()) {
    return removedLocally;
  }

  const sb = getSupabase();
  const { data: existing } = await sb
    .from('generated_clips')
    .select('id, storage_path')
    .eq('id', safe)
    .maybeSingle();

  if (!existing) return removedLocally;

  const storagePath = (existing as { storage_path?: string }).storage_path;
  if (storagePath) {
    await sb.storage.from(getStorageBucket()).remove([storagePath]);
  }

  const { error } = await sb.from('generated_clips').delete().eq('id', safe);
  if (error) {
    console.warn('[Supabase removeClip]', error.message);
    return removedLocally;
  }
  return true;
}

const ELEVENLABS_PRESETS_STORAGE_PATH = 'config/elevenlabs-presets.json';
const ALLOWED_ELEVENLABS_MODELS: ReadonlySet<string> = new Set([
  'eleven_multilingual_v2',
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
  'eleven_v4',
]);

let cachedRemotePresets: { presets: ElevenLabsVoicePreset[]; loadedAt: number } | null = null;

function buildEnvOverriddenDefaultPresets(): ElevenLabsVoicePreset[] {
  const envMap: Record<number, string | undefined> = {
    1: process.env.ELEVENLABS_VOICE_VALERIA?.trim(),
    2: process.env.ELEVENLABS_VOICE_BARBIE?.trim(),
    3: process.env.ELEVENLABS_VOICE_NAVY?.trim(),
    4: process.env.ELEVENLABS_VOICE_MELISA?.trim(),
    5: process.env.ELEVENLABS_VOICE_CAMI?.trim(),
    6: process.env.ELEVENLABS_VOICE_CAROL?.trim(),
  };

  return DEFAULT_ELEVENLABS_PRESETS.map((def) => {
    const envVoiceId = envMap[def.slot];
    if (envVoiceId && isValidElevenLabsVoiceId(envVoiceId)) {
      return {
        ...def,
        voiceId: envVoiceId,
      };
    }
    return { ...def };
  });
}

export function normalizeElevenLabsPresetsList(
  raw: unknown,
  base: ElevenLabsVoicePreset[] = buildEnvOverriddenDefaultPresets()
): ElevenLabsVoicePreset[] {
  const list = Array.isArray(raw) ? raw : [];
  return base.map((def) => {
    const match = list.find(
      (item): item is Partial<ElevenLabsVoicePreset> =>
        typeof item === 'object' && item !== null && (item as { slot?: unknown }).slot === def.slot
    );
    if (!match) return { ...def };

    const candidateVoiceId =
      typeof match.voiceId === 'string' ? match.voiceId.trim().slice(0, 64) : '';
    const modelId: ElevenLabsModelId =
      typeof match.modelId === 'string' && ALLOWED_ELEVENLABS_MODELS.has(match.modelId)
        ? (match.modelId as ElevenLabsModelId)
        : def.modelId;

    return {
      slot: def.slot,
      label:
        typeof match.label === 'string' && match.label.trim()
          ? match.label.trim().slice(0, 60)
          : def.label,
      voiceId: isValidElevenLabsVoiceId(candidateVoiceId) ? candidateVoiceId : def.voiceId,
      modelId,
      notes: typeof match.notes === 'string' ? match.notes.slice(0, 200) : def.notes,
      updatedAt:
        typeof match.updatedAt === 'string' && match.updatedAt.trim()
          ? match.updatedAt
          : def.updatedAt,
    };
  });
}

export async function listElevenLabsPresets(): Promise<ElevenLabsVoicePreset[]> {
  const base = buildEnvOverriddenDefaultPresets();
  const localSaved = readLocalStore().elevenLabsPresets;

  if (!isSupabaseConfigured()) {
    return localSaved ? normalizeElevenLabsPresetsList(localSaved, base) : base;
  }

  if (cachedRemotePresets && Date.now() - cachedRemotePresets.loadedAt < 15_000) {
    return normalizeElevenLabsPresetsList(cachedRemotePresets.presets, base);
  }

  try {
    const sb = getSupabase();
    const { data, error } = await sb.storage
      .from(getStorageBucket())
      .download(ELEVENLABS_PRESETS_STORAGE_PATH);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text) as unknown;
      const normalized = normalizeElevenLabsPresetsList(parsed, base);
      cachedRemotePresets = { presets: normalized, loadedAt: Date.now() };
      return normalized;
    }
  } catch {
    // Fallback cleanly to local or env defaults without failing
  }

  return localSaved ? normalizeElevenLabsPresetsList(localSaved, base) : base;
}

export async function saveServerElevenLabsPresets(
  incoming: unknown
): Promise<ElevenLabsVoicePreset[]> {
  const current = await listElevenLabsPresets();
  const normalized = normalizeElevenLabsPresetsList(incoming, current);

  const store = readLocalStore();
  store.elevenLabsPresets = normalized;
  writeLocalStore(store);

  if (isSupabaseConfigured()) {
    try {
      const sb = getSupabase();
      const payload = Buffer.from(JSON.stringify(normalized, null, 2), 'utf8');
      const { error } = await sb.storage
        .from(getStorageBucket())
        .upload(ELEVENLABS_PRESETS_STORAGE_PATH, payload, {
          contentType: 'application/json',
          upsert: true,
        });
      if (error) {
        console.warn('[Supabase saveElevenLabsPresets] Solo guardado local:', error.message);
      } else {
        cachedRemotePresets = { presets: normalized, loadedAt: Date.now() };
      }
    } catch (err) {
      console.warn('[Supabase saveElevenLabsPresets] Excepción, usando almacenamiento local:', err);
    }
  }

  return normalized;
}

const CONVAI_HISTORY_STORAGE_PATH = 'config/convai-conversations.json';
const MAX_CONVAI_HISTORY = 50;

export async function listConvaiConversations(): Promise<ConvaiConversationRecord[]> {
  const localHistory = readLocalStore().convaiConversations ?? [];
  if (!isSupabaseConfigured()) {
    return localHistory.slice(0, MAX_CONVAI_HISTORY);
  }

  try {
    const sb = getSupabase();
    const { data, error } = await sb.storage
      .from(getStorageBucket())
      .download(CONVAI_HISTORY_STORAGE_PATH);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) {
        const remote = parsed as ConvaiConversationRecord[];
        const seen = new Set(remote.map((r) => r.id));
        return [...remote, ...localHistory.filter((l) => !seen.has(l.id))]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, MAX_CONVAI_HISTORY);
      }
    }
  } catch {
    // Fallback cleanly to local history
  }

  return localHistory.slice(0, MAX_CONVAI_HISTORY);
}

export async function saveConvaiConversation(
  record: ConvaiConversationRecord
): Promise<ConvaiConversationRecord> {
  const current = await listConvaiConversations();
  const next = [record, ...current.filter((item) => item.id !== record.id)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_CONVAI_HISTORY);

  const store = readLocalStore();
  store.convaiConversations = next;
  writeLocalStore(store);

  if (isSupabaseConfigured()) {
    try {
      const sb = getSupabase();
      const payload = Buffer.from(JSON.stringify(next, null, 2), 'utf8');
      const { error } = await sb.storage
        .from(getStorageBucket())
        .upload(CONVAI_HISTORY_STORAGE_PATH, payload, {
          contentType: 'application/json',
          upsert: true,
        });
      if (error) {
        console.warn('[Supabase saveConvaiConversation] Solo guardado local:', error.message);
      }
    } catch (err) {
      console.warn('[Supabase saveConvaiConversation] Excepción, usando local:', err);
    }
  }

  return record;
}

export async function removeConvaiConversation(id: string): Promise<boolean> {
  const safe = sanitizeId(id);
  const current = await listConvaiConversations();
  const next = current.filter((item) => item.id !== safe);
  if (next.length === current.length) return false;

  const store = readLocalStore();
  store.convaiConversations = next;
  writeLocalStore(store);

  if (isSupabaseConfigured()) {
    try {
      const sb = getSupabase();
      const payload = Buffer.from(JSON.stringify(next, null, 2), 'utf8');
      await sb.storage
        .from(getStorageBucket())
        .upload(CONVAI_HISTORY_STORAGE_PATH, payload, {
          contentType: 'application/json',
          upsert: true,
        });
    } catch (err) {
      console.warn('[Supabase removeConvaiConversation]', err);
    }
  }

  return true;
}

