import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Volume2 } from 'lucide-react';
import { formatDuration } from '../utils/voiceLogic';

interface AudioPlayerBarProps {
  src: string;
  title: string;
  subtitle?: string;
  durationSec?: number;
  latencyMs?: number;
  autoPlay?: boolean;
  formatLabel?: string;
  downloadExt?: 'mp3' | 'wav';
}

export function AudioPlayerBar({
  src,
  title,
  subtitle,
  durationSec,
  latencyMs,
  autoPlay = false,
  formatLabel,
  downloadExt,
}: AudioPlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec ?? 0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  useEffect(() => {
    setCurrentTime(0);
    setTotalDuration(durationSec ?? 0);
    setIsPlaying(false);
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    if (autoPlay) {
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [src, durationSec, autoPlay]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }

  function handleSeek(value: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  }

  const effectiveDuration = totalDuration > 0 ? totalDuration : durationSec || 1;
  const progressPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));
  const resolvedExt = downloadExt ?? (src.toLowerCase().endsWith('.mp3') ? 'mp3' : 'wav');
  const resolvedFormatLabel =
    formatLabel ?? (resolvedExt === 'mp3' ? 'MP3 44.1kHz' : 'WAV 24kHz');

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? `Pausar ${title}` : `Reproducir ${title}`}
            className="w-10 h-10 rounded-lg bg-blue-600 text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 flex items-center justify-center shrink-0 transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {subtitle && <span className="truncate">{subtitle}</span>}
              {typeof latencyMs === 'number' && latencyMs > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{latencyMs} ms</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{resolvedFormatLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-lg p-1"
            role="group"
            aria-label="Velocidad de reproducción"
          >
            {[0.85, 1, 1.15].map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackRate(rate)}
                className={`px-2 py-1 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  playbackRate === rate
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          <a
            href={src}
            download={`${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${resolvedExt}`}
            aria-label={`Descargar audio de ${title}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{resolvedExt.toUpperCase()}</span>
          </a>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <Volume2 className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
        <div className="relative flex-1 flex items-center">
          <input
            type="range"
            min={0}
            max={effectiveDuration}
            step={0.05}
            value={currentTime}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Progreso de reproducción"
            className="w-full accent-blue-600 cursor-pointer h-1.5"
          />
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
          {formatDuration(currentTime)} / {formatDuration(totalDuration || durationSec || 0)}
        </span>
      </div>

      <div
        className="mt-2 h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
        aria-hidden="true"
      >
        <div
          className="h-full bg-blue-600 transition-all duration-150"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
