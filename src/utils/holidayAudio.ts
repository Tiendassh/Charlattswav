import { Mp3Encoder } from '@breezystack/lamejs';
import type { HolidayMusicStyle } from './holidayGreeting';

const TARGET_SAMPLE_RATE = 44100;
const MP3_BITRATE_KBPS = 128;
const ENCODER_BLOCK_SIZE = 1152;

function clampSample(sample: number): number {
  if (sample > 1) return 1;
  if (sample < -1) return -1;
  return sample;
}

function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = clampSample(samples[i]);
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[idx + 1] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function mixToMono(audioBuffer: AudioBuffer): Float32Array {
  const len = audioBuffer.length;
  const channels = audioBuffer.numberOfChannels;
  const mono = new Float32Array(len);
  if (channels === 1) {
    mono.set(audioBuffer.getChannelData(0));
    return mono;
  }
  for (let c = 0; c < channels; c++) {
    const data = audioBuffer.getChannelData(c);
    for (let i = 0; i < len; i++) {
      mono[i] += data[i] / channels;
    }
  }
  return mono;
}

export function encodeMonoPcmToMp3(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
  kbps = MP3_BITRATE_KBPS
): Blob {
  const normalized =
    sampleRate === TARGET_SAMPLE_RATE
      ? samples
      : resampleLinear(samples, sampleRate, TARGET_SAMPLE_RATE);

  const pcm16 = floatToInt16(normalized);
  const encoder = new Mp3Encoder(1, TARGET_SAMPLE_RATE, kbps);
  const mp3Parts: BlobPart[] = [];

  for (let i = 0; i < pcm16.length; i += ENCODER_BLOCK_SIZE) {
    const chunk = pcm16.subarray(i, i + ENCODER_BLOCK_SIZE);
    const encoded = encoder.encodeBuffer(chunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Parts.push(new Uint8Array(flushed));
  }

  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Generates an original, warm, royalty-free holiday instrumental track in mono PCM.
 */
export function synthesizeHolidayMusicPcm(
  durationSec: number,
  style: Exclude<HolidayMusicStyle, 'none'>,
  sampleRate = TARGET_SAMPLE_RATE
): Float32Array {
  const totalSamples = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
  const out = new Float32Array(totalSamples);

  const isNavidad = style === 'navidad_calida';
  const bpm = isNavidad ? 92 : 104;
  const beatSec = 60 / bpm;

  // Original festive chord progressions (MIDI note numbers)
  const chords = isNavidad
    ? [
        [60, 64, 67, 71], // Cmaj7
        [55, 59, 62, 67], // G
        [57, 60, 64, 67], // Am7
        [53, 57, 60, 64], // Fmaj7
        [50, 53, 57, 60], // Dm7
        [55, 59, 62, 65], // G7
        [60, 64, 67, 72], // C
        [55, 59, 62, 67], // G
      ]
    : [
        [53, 57, 60, 64], // Fmaj7
        [60, 64, 67, 72], // C
        [50, 53, 57, 60], // Dm7
        [58, 62, 65, 69], // Bbmaj7
        [55, 58, 62, 65], // Gm7
        [60, 64, 67, 70], // C7
        [53, 57, 60, 65], // F
        [60, 64, 67, 70], // C7
      ];

  const melodySteps = isNavidad
    ? [
        76, 79, 76, 72,
        74, 79, 74, 71,
        72, 76, 79, 76,
        77, 76, 72, 69,
        74, 77, 74, 72,
        79, 74, 71, 74,
        76, 79, 84, 79,
        74, 71, 67, 71,
      ]
    : [
        77, 81, 84, 81,
        79, 84, 79, 76,
        74, 77, 81, 77,
        74, 77, 82, 77,
        79, 82, 79, 74,
        76, 79, 84, 79,
        81, 77, 72, 77,
        79, 76, 72, 76,
      ];

  const chordBeats = 4;
  const chordDurSec = chordBeats * beatSec;

  // Warm electric-piano / pad chords
  for (let startSec = 0; startSec < durationSec; startSec += chordDurSec) {
    const chordIdx = Math.floor(startSec / chordDurSec) % chords.length;
    const notes = chords[chordIdx];
    const startSample = Math.floor(startSec * sampleRate);
    const endSample = Math.min(totalSamples, Math.floor((startSec + chordDurSec + 0.4) * sampleRate));

    for (let i = startSample; i < endSample; i++) {
      const t = (i - startSample) / sampleRate;
      const env =
        Math.min(1, t / 0.18) *
        Math.exp(-t * 0.52) *
        (i > endSample - sampleRate * 0.35 ? Math.max(0, (endSample - i) / (sampleRate * 0.35)) : 1);

      let sum = 0;
      for (let n = 0; n < notes.length; n++) {
        const freq = midiToFreq(notes[n]);
        sum += Math.sin(2 * Math.PI * freq * t) * 0.72;
        sum += Math.sin(2 * Math.PI * freq * 2 * t) * 0.12;
      }
      // Gentle bass anchor
      const bassFreq = midiToFreq(notes[0] - 12);
      sum += Math.sin(2 * Math.PI * bassFreq * t) * 0.45;
      out[i] += sum * env * 0.085;
    }
  }

  // Celesta / music-box holiday bell melody
  const stepSec = beatSec;
  for (let step = 0; step * stepSec < durationSec; step++) {
    const midi = melodySteps[step % melodySteps.length];
    const startSample = Math.floor(step * stepSec * sampleRate);
    const bellLenSec = isNavidad ? 1.5 : 1.1;
    const endSample = Math.min(totalSamples, Math.floor((step * stepSec + bellLenSec) * sampleRate));
    const freq = midiToFreq(midi);

    for (let i = startSample; i < endSample; i++) {
      const t = (i - startSample) / sampleRate;
      const env = Math.min(1, t / 0.012) * Math.exp(-t * (isNavidad ? 3.2 : 3.8));
      const chime =
        Math.sin(2 * Math.PI * freq * t) * 0.78 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.22 +
        Math.sin(2 * Math.PI * freq * 3 * t) * 0.07;
      out[i] += chime * env * 0.14;
    }

    // Subtle soft sparkle chime every 2 beats
    if (step % 2 === 0) {
      const shimmerFreq = midiToFreq(midi + 12);
      const shimmerEnd = Math.min(totalSamples, Math.floor((step * stepSec + 0.5) * sampleRate));
      for (let i = startSample; i < shimmerEnd; i++) {
        const t = (i - startSample) / sampleRate;
        const env = Math.min(1, t / 0.006) * Math.exp(-t * 9.5);
        out[i] += Math.sin(2 * Math.PI * shimmerFreq * t) * env * 0.032;
      }
    }
  }

  // Smooth fade-in and fade-out + gentle peak limiting
  const fadeInSamples = Math.min(totalSamples, Math.floor(sampleRate * 0.8));
  const fadeOutSamples = Math.min(totalSamples, Math.floor(sampleRate * 2.2));
  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    let gain = 1;
    if (i < fadeInSamples) gain *= i / Math.max(1, fadeInSamples);
    if (i > totalSamples - fadeOutSamples) {
      gain *= (totalSamples - i) / Math.max(1, fadeOutSamples);
    }
    const v = out[i] * gain;
    out[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }

  if (peak > 0.001) {
    const norm = 0.78 / peak;
    for (let i = 0; i < totalSamples; i++) {
      out[i] *= norm;
    }
  }

  return out;
}

export function generateHolidayMusicMp3Blob(
  style: Exclude<HolidayMusicStyle, 'none'>,
  durationSec = 28
): Blob {
  const pcm = synthesizeHolidayMusicPcm(durationSec, style, TARGET_SAMPLE_RATE);
  return encodeMonoPcmToMp3(pcm, TARGET_SAMPLE_RATE, MP3_BITRATE_KBPS);
}

async function decodeAudioUrlToMono44k(audioUrl: string): Promise<Float32Array> {
  const res = await fetch(audioUrl);
  if (!res.ok) {
    throw new Error(`No se pudo cargar el audio para convertir a MP3 (HTTP ${res.status}).`);
  }
  const arrayBuffer = await res.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Tu navegador no admite decodificación de audio para convertir a MP3.');
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const mono = mixToMono(decoded);
    return resampleLinear(mono, decoded.sampleRate, TARGET_SAMPLE_RATE);
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export async function convertAudioUrlToMp3Blob(audioUrl: string): Promise<Blob> {
  const res = await fetch(audioUrl);
  if (!res.ok) {
    throw new Error(`No se pudo descargar el audio (HTTP ${res.status}).`);
  }
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const isAlreadyMp3 =
    contentType.includes('audio/mpeg') ||
    contentType.includes('audio/mp3') ||
    audioUrl.toLowerCase().endsWith('.mp3');

  if (isAlreadyMp3) {
    const rawBlob = await res.blob();
    return new Blob([rawBlob], { type: 'audio/mpeg' });
  }

  const mono = await decodeAudioUrlToMono44k(audioUrl);
  return encodeMonoPcmToMp3(mono, TARGET_SAMPLE_RATE, MP3_BITRATE_KBPS);
}

export async function mixVoiceWithHolidayMusicToMp3(params: {
  voiceAudioUrl: string;
  musicStyle: HolidayMusicStyle;
  musicVolume?: number;
}): Promise<Blob> {
  if (params.musicStyle === 'none') {
    return convertAudioUrlToMp3Blob(params.voiceAudioUrl);
  }

  const voiceMono = await decodeAudioUrlToMono44k(params.voiceAudioUrl);
  const introSamples = Math.floor(TARGET_SAMPLE_RATE * 1.1);
  const outroSamples = Math.floor(TARGET_SAMPLE_RATE * 2.6);
  const totalSamples = introSamples + voiceMono.length + outroSamples;
  const totalSec = totalSamples / TARGET_SAMPLE_RATE;

  const musicMono = synthesizeHolidayMusicPcm(totalSec, params.musicStyle, TARGET_SAMPLE_RATE);
  const baseMusicGain = Math.min(0.45, Math.max(0.05, params.musicVolume ?? 0.18));
  const introOutroGain = Math.min(0.55, baseMusicGain * 2.1);

  const mixed = new Float32Array(totalSamples);
  let peak = 0;

  for (let i = 0; i < totalSamples; i++) {
    let musicGain = baseMusicGain;
    if (i < introSamples) {
      musicGain = introOutroGain;
    } else if (i < introSamples + TARGET_SAMPLE_RATE * 0.4) {
      const p = (i - introSamples) / (TARGET_SAMPLE_RATE * 0.4);
      musicGain = introOutroGain + (baseMusicGain - introOutroGain) * p;
    } else if (i >= introSamples + voiceMono.length) {
      const p = Math.min(1, (i - (introSamples + voiceMono.length)) / (TARGET_SAMPLE_RATE * 0.5));
      musicGain = baseMusicGain + (introOutroGain - baseMusicGain) * p;
    }

    const voiceSample =
      i >= introSamples && i < introSamples + voiceMono.length ? voiceMono[i - introSamples] : 0;

    const sample = voiceSample * 0.96 + (musicMono[i] ?? 0) * musicGain;
    mixed[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  if (peak > 0.96) {
    const scale = 0.95 / peak;
    for (let i = 0; i < totalSamples; i++) {
      mixed[i] *= scale;
    }
  }

  return encodeMonoPcmToMp3(mixed, TARGET_SAMPLE_RATE, MP3_BITRATE_KBPS);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
}
