import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Building2,
  Check,
  Contact,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Music,
  Pause,
  Play,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  ElevenLabsPresetSlot,
  ElevenLabsVoicePreset,
  ElevenLabsVoiceSettings,
  GeneratedClip,
  ProsodyOverrides,
  TtsEngine,
  VoiceProfile,
} from '../types/voice';
import {
  addSavedHolidayBusiness,
  buildContactSummaryText,
  buildHolidayClipTitle,
  buildHolidayGreetingText,
  buildHolidayVCard,
  buildSafeDownloadFilename,
  buildWhatsAppShareUrl,
  hasContactCardDetails,
  HOLIDAY_GREETING_TEMPLATES,
  HOLIDAY_MUSIC_OPTIONS,
  HOLIDAY_OCCASION_LABELS,
  HOLIDAY_SENDER_STORAGE_KEY,
  loadHolidayContactCard,
  loadSavedHolidayBusinesses,
  removeSavedHolidayBusiness,
  sanitizeGreetingField,
  saveHolidayContactCard,
  type HolidayContactCard,
  type HolidayMusicStyle,
  type HolidayOccasion,
} from '../utils/holidayGreeting';
import {
  convertAudioUrlToMp3Blob,
  generateHolidayMusicMp3Blob,
  mixVoiceWithHolidayMusicToMp3,
  triggerBlobDownload,
} from '../utils/holidayAudio';
import { fetchApiJson } from '../utils/safeFetch';
import {
  computeChatterboxSettingsFromProfile,
  validateChatterboxTtsInput,
  validateElevenLabsTtsInput,
  validateSingleTtsInput,
} from '../utils/voiceLogic';
import { AudioPlayerBar } from './AudioPlayerBar';
import { VoiceAvatar } from './VoiceAvatar';

interface HolidayGreetingViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  onSelectVoice: (id: string) => void;
  engine: TtsEngine;
  onChangeEngine: (next: TtsEngine) => void;
  elevenLabsPresets: ElevenLabsVoicePreset[];
  activeElevenLabsSlot: ElevenLabsPresetSlot;
  onSelectElevenLabsSlot: (slot: ElevenLabsPresetSlot) => void;
  elevenLabsSettings: ElevenLabsVoiceSettings;
  overrides: ProsodyOverrides;
  elevenlabsConfigured: boolean;
  chatterboxConfigured: boolean;
  onClipGenerated: (clip: GeneratedClip) => void;
  onOpenPromptsTab: () => void;
}

type OccasionFilter = 'all' | HolidayOccasion;

export function HolidayGreetingView({
  voices,
  selectedVoiceId,
  onSelectVoice,
  engine,
  onChangeEngine,
  elevenLabsPresets,
  activeElevenLabsSlot,
  onSelectElevenLabsSlot,
  elevenLabsSettings,
  overrides,
  elevenlabsConfigured,
  chatterboxConfigured,
  onClipGenerated,
  onOpenPromptsTab,
}: HolidayGreetingViewProps) {
  const storage = typeof window !== 'undefined' ? window.localStorage : null;

  const [occasionFilter, setOccasionFilter] = useState<OccasionFilter>('all');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    HOLIDAY_GREETING_TEMPLATES[0].id
  );
  const [businessName, setBusinessName] = useState<string>('');
  const [senderName, setSenderName] = useState<string>(() => {
    if (!storage) return '';
    try {
      return storage.getItem(HOLIDAY_SENDER_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [customNote, setCustomNote] = useState<string>('');
  const [isManuallyEdited, setIsManuallyEdited] = useState(false);

  const [greetingText, setGreetingText] = useState<string>(() =>
    buildHolidayGreetingText({
      templateId: HOLIDAY_GREETING_TEMPLATES[0].id,
      businessName: '',
      senderName:
        storage?.getItem(HOLIDAY_SENDER_STORAGE_KEY) ?? '',
      customNote: '',
    })
  );

  const [savedBusinesses, setSavedBusinesses] = useState<string[]>(() =>
    loadSavedHolidayBusinesses(storage)
  );
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [musicStyle, setMusicStyle] = useState<HolidayMusicStyle>('navidad_calida');
  const [musicVolumePct, setMusicVolumePct] = useState<number>(18);
  const [includeMusicInGreeting, setIncludeMusicInGreeting] = useState<boolean>(true);
  const [includeContactInMessage, setIncludeContactInMessage] = useState<boolean>(true);
  const [contactCard, setContactCard] = useState<HolidayContactCard>(() =>
    loadHolidayContactCard(storage)
  );

  const [copied, setCopied] = useState(false);
  const [isAdapting, setIsAdapting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [busyTask, setBusyTask] = useState<
    null | 'greeting_mp3' | 'music_mp3' | 'bundle' | 'whatsapp'
  >(null);
  const [shareStatusMsg, setShareStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [latestClip, setLatestClip] = useState<GeneratedClip | null>(null);
  const [mixedPreviewUrl, setMixedPreviewUrl] = useState<string | null>(null);
  const [isPreviewingMusic, setIsPreviewingMusic] = useState(false);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicPreviewUrlRef = useRef<string | null>(null);
  const musicPreviewStyleRef = useRef<HolidayMusicStyle | null>(null);
  const mp3CacheRef = useRef<{ key: string; blob: Blob } | null>(null);

  const activeTemplate =
    HOLIDAY_GREETING_TEMPLATES.find((t) => t.id === selectedTemplateId) ??
    HOLIDAY_GREETING_TEMPLATES[0];

  const filteredTemplates = useMemo(() => {
    if (occasionFilter === 'all') return HOLIDAY_GREETING_TEMPLATES;
    return HOLIDAY_GREETING_TEMPLATES.filter((t) => t.occasion === occasionFilter);
  }, [occasionFilter]);

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const activePreset =
    elevenLabsPresets.find((p) => p.slot === activeElevenLabsSlot) ?? elevenLabsPresets[0];
  const clonedChatterboxVoices = voices.filter(
    (v) => v.category === 'cloned_test' && Boolean(v.sampleAudioUrl)
  );
  const activeClonedVoice =
    selectedVoice?.category === 'cloned_test' && selectedVoice.sampleAudioUrl
      ? selectedVoice
      : clonedChatterboxVoices[0] ?? selectedVoice;

  useEffect(() => {
    if (!storage) return;
    try {
      storage.setItem(HOLIDAY_SENDER_STORAGE_KEY, senderName);
    } catch {
      // Ignore storage quota errors
    }
  }, [senderName, storage]);

  useEffect(() => {
    saveHolidayContactCard(contactCard, storage);
  }, [contactCard, storage]);

  useEffect(() => {
    if (isManuallyEdited) return;
    setGreetingText(
      buildHolidayGreetingText({
        templateId: selectedTemplateId,
        businessName,
        senderName,
        customNote,
      })
    );
  }, [selectedTemplateId, businessName, senderName, customNote, isManuallyEdited]);

  useEffect(() => {
    mp3CacheRef.current = null;
    setMixedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [latestClip?.audioUrl, musicStyle, musicVolumePct, includeMusicInGreeting]);

  useEffect(() => {
    if (musicAudioRef.current) {
      musicAudioRef.current.pause();
    }
    setIsPreviewingMusic(false);
    if (musicPreviewUrlRef.current && musicPreviewStyleRef.current !== musicStyle) {
      URL.revokeObjectURL(musicPreviewUrlRef.current);
      musicPreviewUrlRef.current = null;
      musicPreviewStyleRef.current = null;
    }
  }, [musicStyle]);

  useEffect(() => {
    return () => {
      if (musicAudioRef.current) {
        musicAudioRef.current.pause();
      }
      if (musicPreviewUrlRef.current) {
        URL.revokeObjectURL(musicPreviewUrlRef.current);
      }
      if (mixedPreviewUrl) {
        URL.revokeObjectURL(mixedPreviewUrl);
      }
    };
  }, [mixedPreviewUrl]);

  function handleSelectTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    setIsManuallyEdited(false);
    setErrorMsg(null);
    setGreetingText(
      buildHolidayGreetingText({
        templateId,
        businessName,
        senderName,
        customNote,
      })
    );
  }

  function handleRefillFromFields() {
    setIsManuallyEdited(false);
    setErrorMsg(null);
    setGreetingText(
      buildHolidayGreetingText({
        templateId: selectedTemplateId,
        businessName,
        senderName,
        customNote,
      })
    );
  }

  function handleSaveCurrentBusiness() {
    const clean = sanitizeGreetingField(businessName, 100);
    if (!clean) {
      setErrorMsg('Escribí primero el nombre del negocio para guardarlo en tu lista rápida.');
      return;
    }
    setErrorMsg(null);
    setBusinessName(clean);
    setSavedBusinesses((prev) => addSavedHolidayBusiness(prev, clean, storage));
  }

  function handleSelectSavedBusiness(name: string) {
    setBusinessName(name);
    setIsManuallyEdited(false);
    setErrorMsg(null);
  }

  function handleDeleteSavedBusiness(name: string) {
    setSavedBusinesses((prev) => removeSavedHolidayBusiness(prev, name, storage));
  }

  function getEffectiveContact(): HolidayContactCard {
    return {
      ...contactCard,
      company: contactCard.company.trim() || senderName.trim(),
    };
  }

  function buildFullShareMessage(): string {
    const base = greetingText.trim();
    if (!includeContactInMessage) return base;
    const summary = buildContactSummaryText(getEffectiveContact(), senderName);
    return summary ? `${base}\n\n${summary}` : base;
  }

  async function ensureGreetingMp3Blob(): Promise<Blob> {
    if (!latestClip?.audioUrl) {
      throw new Error('Primero generá el audio del saludo para poder descargarlo o reenviarlo en MP3.');
    }
    const useMusic = includeMusicInGreeting && musicStyle !== 'none';
    const cacheKey = `${latestClip.audioUrl}|${useMusic ? musicStyle : 'none'}|${musicVolumePct}`;
    if (mp3CacheRef.current?.key === cacheKey) {
      return mp3CacheRef.current.blob;
    }

    const blob = useMusic
      ? await mixVoiceWithHolidayMusicToMp3({
          voiceAudioUrl: latestClip.audioUrl,
          musicStyle,
          musicVolume: musicVolumePct / 100,
        })
      : await convertAudioUrlToMp3Blob(latestClip.audioUrl);

    mp3CacheRef.current = { key: cacheKey, blob };
    if (useMusic) {
      const previewUrl = URL.createObjectURL(blob);
      setMixedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return previewUrl;
      });
    }
    return blob;
  }

  function getOrCreateMusicBlob(style: Exclude<HolidayMusicStyle, 'none'>): Blob {
    return generateHolidayMusicMp3Blob(style, 28);
  }

  function createContactVCardBlob(): Blob {
    const vcard = buildHolidayVCard(getEffectiveContact(), senderName);
    return new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
  }

  function getBundleFilenames() {
    const label = sanitizeGreetingField(businessName, 60) || 'negocio';
    const senderLabel =
      sanitizeGreetingField(contactCard.company || senderName || contactCard.fullName, 50) ||
      'comercial';
    const musicLabel = musicStyle === 'brindis_2027' ? 'brindis-2027' : 'navidad-calida';
    return {
      greeting: buildSafeDownloadFilename('saludo-fiestas', label, 'mp3'),
      music: buildSafeDownloadFilename('musica-fiestas', musicLabel, 'mp3'),
      contact: buildSafeDownloadFilename('contacto', senderLabel, 'vcf'),
    };
  }

  async function handleToggleMusicPreview() {
    if (musicStyle === 'none') return;
    setErrorMsg(null);
    const el = musicAudioRef.current;
    if (!el) return;

    if (isPreviewingMusic) {
      el.pause();
      setIsPreviewingMusic(false);
      return;
    }

    if (!musicPreviewUrlRef.current || musicPreviewStyleRef.current !== musicStyle) {
      const blob = getOrCreateMusicBlob(musicStyle);
      if (musicPreviewUrlRef.current) {
        URL.revokeObjectURL(musicPreviewUrlRef.current);
      }
      musicPreviewUrlRef.current = URL.createObjectURL(blob);
      musicPreviewStyleRef.current = musicStyle;
      el.src = musicPreviewUrlRef.current;
    }

    try {
      await el.play();
      setIsPreviewingMusic(true);
    } catch {
      setIsPreviewingMusic(false);
      setErrorMsg('No se pudo reproducir la vista previa de la música.');
    }
  }

  async function handleDownloadGreetingMp3() {
    setErrorMsg(null);
    setShareStatusMsg(null);
    setBusyTask('greeting_mp3');
    try {
      const blob = await ensureGreetingMp3Blob();
      const { greeting } = getBundleFilenames();
      triggerBlobDownload(blob, greeting);
      setShareStatusMsg(`Audio del saludo descargado como ${greeting}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo exportar el saludo en MP3.');
    } finally {
      setBusyTask(null);
    }
  }

  function handleDownloadMusicMp3() {
    setErrorMsg(null);
    setShareStatusMsg(null);
    const targetStyle = musicStyle === 'none' ? 'navidad_calida' : musicStyle;
    setBusyTask('music_mp3');
    try {
      const blob = getOrCreateMusicBlob(targetStyle);
      const filename = buildSafeDownloadFilename(
        'musica-fiestas',
        targetStyle === 'brindis_2027' ? 'brindis-2027' : 'navidad-calida',
        'mp3'
      );
      triggerBlobDownload(blob, filename);
      setShareStatusMsg(`Música festiva descargada como ${filename}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo generar la música MP3.');
    } finally {
      setBusyTask(null);
    }
  }

  function handleDownloadContactVCard() {
    setErrorMsg(null);
    setShareStatusMsg(null);
    const blob = createContactVCardBlob();
    const { contact } = getBundleFilenames();
    triggerBlobDownload(blob, contact);
    setShareStatusMsg(`Tarjeta de contacto descargada como ${contact}.`);
  }

  async function handleDownloadAllThree() {
    setErrorMsg(null);
    setShareStatusMsg(null);
    setBusyTask('bundle');
    try {
      const files = getBundleFilenames();
      const targetMusicStyle = musicStyle === 'none' ? 'navidad_calida' : musicStyle;
      const musicFilename = buildSafeDownloadFilename(
        'musica-fiestas',
        targetMusicStyle === 'brindis_2027' ? 'brindis-2027' : 'navidad-calida',
        'mp3'
      );

      if (latestClip) {
        const greetingBlob = await ensureGreetingMp3Blob();
        triggerBlobDownload(greetingBlob, files.greeting);
        await new Promise((r) => window.setTimeout(r, 350));
      }

      const musicBlob = getOrCreateMusicBlob(targetMusicStyle);
      triggerBlobDownload(musicBlob, musicFilename);
      await new Promise((r) => window.setTimeout(r, 350));

      const contactBlob = createContactVCardBlob();
      triggerBlobDownload(contactBlob, files.contact);

      setShareStatusMsg(
        latestClip
          ? 'Se descargaron los 3 archivos: saludo MP3, música MP3 y contacto (.vcf).'
          : 'Se descargaron la música MP3 y el contacto (.vcf). Generá el audio del saludo para descargar también el MP3 de voz.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron descargar todos los archivos.');
    } finally {
      setBusyTask(null);
    }
  }

  async function handleShareMp3ToWhatsApp() {
    setErrorMsg(null);
    setShareStatusMsg(null);
    setBusyTask('whatsapp');
    const shareText = buildFullShareMessage();
    const filesInfo = getBundleFilenames();

    try {
      const filesToShare: File[] = [];

      if (latestClip) {
        const greetingBlob = await ensureGreetingMp3Blob();
        filesToShare.push(
          new File([greetingBlob], filesInfo.greeting, { type: 'audio/mpeg' })
        );
      }

      const targetMusicStyle = musicStyle === 'none' ? null : musicStyle;
      if (targetMusicStyle && !includeMusicInGreeting) {
        const musicBlob = getOrCreateMusicBlob(targetMusicStyle);
        filesToShare.push(new File([musicBlob], filesInfo.music, { type: 'audio/mpeg' }));
      }

      if (hasContactCardDetails(getEffectiveContact())) {
        const vcardBlob = createContactVCardBlob();
        filesToShare.push(
          new File([vcardBlob], filesInfo.contact, { type: 'text/vcard' })
        );
      }

      const canNativeShareFiles =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        filesToShare.length > 0 &&
        navigator.canShare({ files: filesToShare });

      if (canNativeShareFiles) {
        try {
          await navigator.share({
            title: buildHolidayClipTitle(businessName, activeTemplate.occasion),
            text: shareText,
            files: filesToShare,
          });
          setShareStatusMsg(
            'Hoja de compartir abierta con el MP3 listo para elegir WhatsApp y enviarlo.'
          );
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
          // Fall through to automatic download + WhatsApp chat link
        }
      }

      // Desktop / iframe fallback: download the real MP3 (+ vCard if filled) & prepare chat link
      if (latestClip) {
        const greetingBlob = await ensureGreetingMp3Blob();
        triggerBlobDownload(greetingBlob, filesInfo.greeting);
      } else {
        const fallbackStyle = musicStyle === 'none' ? 'navidad_calida' : musicStyle;
        const musicBlob = getOrCreateMusicBlob(fallbackStyle);
        triggerBlobDownload(musicBlob, filesInfo.music);
      }

      if (hasContactCardDetails(getEffectiveContact())) {
        await new Promise((r) => window.setTimeout(r, 300));
        triggerBlobDownload(createContactVCardBlob(), filesInfo.contact);
      }

      try {
        await navigator.clipboard.writeText(shareText);
      } catch {
        // Ignore clipboard restrictions
      }

      setShareStatusMsg(
        latestClip
          ? `Descargamos ${filesInfo.greeting}${hasContactCardDetails(getEffectiveContact()) ? ` y ${filesInfo.contact}` : ''} y copiamos el texto. Tocá "Abrir chat en WhatsApp" y adjuntá el MP3 descargado (WhatsApp Web no permite que un sitio adjunte archivos automáticamente por URL).`
          : 'Descargamos la música MP3 porque todavía no generaste la voz del saludo. Tocá "Abrir chat en WhatsApp" para enviar el mensaje y adjuntar el archivo.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo preparar el archivo MP3 para WhatsApp.'
      );
    } finally {
      setBusyTask(null);
    }
  }

  async function handleCopyText() {
    const text = buildFullShareMessage();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles. Seleccioná el texto manualmente.');
    }
  }

  async function handlePolishTextWithAi() {
    if (!greetingText.trim()) {
      setErrorMsg('Escribí o elegí un saludo antes de adaptarlo.');
      return;
    }
    setErrorMsg(null);
    setIsAdapting(true);
    try {
      const result = await fetchApiJson<{ adaptedText?: string; error?: string }>(
        '/api/scripts/adapt',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: greetingText,
            department: 'Saludo comercial de Navidad y Año Nuevo entre negocios',
            includeMarkers: false,
          }),
        }
      );
      if (!result.ok || !result.data?.adaptedText) {
        throw new Error(result.error || 'No se pudo pulir el saludo.');
      }
      setIsManuallyEdited(true);
      setGreetingText(result.data.adaptedText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al adaptar el saludo.');
    } finally {
      setIsAdapting(false);
    }
  }

  async function handleGenerateGreetingAudio() {
    setErrorMsg(null);
    const clipTitle = buildHolidayClipTitle(businessName, activeTemplate.occasion);
    const cleanBusiness = sanitizeGreetingField(businessName, 100);

    if (engine === 'elevenlabs') {
      const check = validateElevenLabsTtsInput(greetingText, activePreset?.voiceId ?? '');
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá la voz de ElevenLabs y el texto del saludo.');
        return;
      }

      setIsGenerating(true);
      try {
        const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string }>(
          '/api/tts/elevenlabs',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              voiceId: activePreset.voiceId,
              voiceLabel: activePreset.label,
              text: greetingText,
              title: clipTitle,
              modelId: activePreset.modelId,
              voiceSettings: elevenLabsSettings,
            }),
          }
        );
        if (!result.ok || !result.data?.clip) {
          throw new Error(result.error || 'No se pudo generar el audio con ElevenLabs.');
        }
        setLatestClip(result.data.clip);
        onClipGenerated(result.data.clip);
        if (cleanBusiness) {
          setSavedBusinesses((prev) => addSavedHolidayBusiness(prev, cleanBusiness, storage));
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Error al sintetizar el saludo con ElevenLabs.'
        );
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    if (engine === 'chatterbox') {
      const targetVoiceId = activeClonedVoice?.id ?? '';
      const check = validateChatterboxTtsInput(greetingText, targetVoiceId);
      if (!check.valid) {
        setErrorMsg(check.error ?? 'Revisá la voz clonada y el texto del saludo.');
        return;
      }

      setIsGenerating(true);
      try {
        const cbSettings =
          activeClonedVoice?.chatterboxSettings ??
          computeChatterboxSettingsFromProfile({
            personalityArchetype: activeClonedVoice?.personalityArchetype ?? 'comercial_entusiasta',
            contextScenario: 'venta_fidelizacion',
            emotion: 'alegre',
            mood: 'optimista',
            language: 'es',
          });

        const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string }>(
          '/api/tts/chatterbox',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              voiceId: targetVoiceId,
              text: greetingText,
              title: clipTitle,
              personalityArchetype:
                activeClonedVoice?.personalityArchetype ?? 'comercial_entusiasta',
              contextScenario: 'venta_fidelizacion',
              emotion: 'alegre',
              mood: 'optimista',
              chatterboxSettings: cbSettings,
            }),
          }
        );
        if (!result.ok || !result.data?.clip) {
          throw new Error(result.error || 'No se pudo generar el audio con Chatterbox.');
        }
        setLatestClip(result.data.clip);
        onClipGenerated(result.data.clip);
        if (cleanBusiness) {
          setSavedBusinesses((prev) => addSavedHolidayBusiness(prev, cleanBusiness, storage));
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Error al sintetizar el saludo con Chatterbox.'
        );
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    const check = validateSingleTtsInput(greetingText, selectedVoice?.id ?? '');
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Revisá la voz y el texto del saludo.');
      return;
    }

    setIsGenerating(true);
    try {
      const result = await fetchApiJson<{ clip?: GeneratedClip; error?: string }>(
        '/api/tts/single',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            voiceId: selectedVoice.id,
            text: greetingText,
            title: clipTitle,
            overrides: {
              ...overrides,
              warmth: 'calida',
              pace: 'natural',
            },
          }),
        }
      );
      if (!result.ok || !result.data?.clip) {
        throw new Error(result.error || 'No se pudo sintetizar el saludo con Gemini.');
      }
      setLatestClip(result.data.clip);
      onClipGenerated(result.data.clip);
      if (cleanBusiness) {
        setSavedBusinesses((prev) => addSavedHolidayBusiness(prev, cleanBusiness, storage));
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al sintetizar el saludo.'
      );
    } finally {
      setIsGenerating(false);
    }
  }

  const shareMessage = buildFullShareMessage();
  const whatsappUrl = buildWhatsAppShareUrl(shareMessage, recipientPhone);
  const effectiveAudioSrc = mixedPreviewUrl ?? latestClip?.audioUrl ?? '';
  const hasContactData = hasContactCardDetails(getEffectiveContact());

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Column: Business Inputs + Template + Editable Greeting */}
        <section className="lg:col-span-8 space-y-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Saludo de Navidad y Año Nuevo para Negocios
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Ingresá el nombre del comercio o empresa de tu red de trabajo, personalizá el saludo y envialo por texto o nota de voz.
              </p>
            </div>

            <div
              className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0"
              role="group"
              aria-label="Filtrar ocasión del saludo"
            >
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'fiestas_combo', label: 'Navidad + 2027' },
                  { id: 'navidad', label: 'Navidad' },
                  { id: 'ano_nuevo', label: 'Año Nuevo' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOccasionFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    occasionFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Target Business + Sender Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="holiday-business-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Nombre del negocio destinatario
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <Building2
                    className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="holiday-business-name"
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Ej: Panadería La Espiga, Estudio Norte..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveCurrentBusiness}
                  title="Guardar negocio en lista rápida"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Guardar</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="holiday-sender-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Tu nombre o tu empresa (firma opcional)
              </label>
              <input
                id="holiday-sender-name"
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Ej: Carlos de Distribuidora Sur"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="holiday-custom-note"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Mención o agradecimiento específico (opcional)
            </label>
            <input
              id="holiday-custom-note"
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Ej: Gracias por confiar en nuestros envíos y atención durante todo el año"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Saved Businesses Quick Picker */}
          {savedBusinesses.length > 0 && (
            <div className="space-y-2 pt-1">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Negocios guardados ({savedBusinesses.length})
              </span>
              <div className="flex flex-wrap gap-2">
                {savedBusinesses.map((name) => {
                  const isActive =
                    businessName.trim().toLowerCase() === name.trim().toLowerCase();
                  return (
                    <div
                      key={name}
                      className={`inline-flex items-center rounded-lg border text-xs transition-colors ${
                        isActive
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectSavedBusiness(name)}
                        className="px-2.5 py-1.5 font-medium whitespace-nowrap hover:underline"
                      >
                        {name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedBusiness(name)}
                        aria-label={`Quitar ${name} de la lista`}
                        className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Template Selector */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Plantilla base de saludo
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredTemplates.map((tpl) => {
                const isSelected = tpl.id === selectedTemplateId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl.id)}
                    aria-pressed={isSelected}
                    className={`text-left rounded-lg border p-3 transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tpl.title}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                        {HOLIDAY_OCCASION_LABELS[tpl.occasion]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {tpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Editable Greeting Textarea */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="holiday-greeting-text"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Texto del saludo (se rellena con el negocio y podés editarlo)
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {greetingText.length} / 4000 caracteres
              </span>
            </div>

            <textarea
              id="holiday-greeting-text"
              rows={6}
              value={greetingText}
              onChange={(e) => {
                setIsManuallyEdited(true);
                setGreetingText(e.target.value);
              }}
              placeholder="Escribí acá tu saludo de Navidad y Año Nuevo..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRefillFromFields}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {isManuallyEdited ? 'Rellenar con los datos actuales' : 'Restaurar plantilla'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handlePolishTextWithAi}
                  disabled={isAdapting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {isAdapting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isAdapting ? 'Adaptando...' : 'Pulir tono argentino'}</span>
                </button>
              </div>

              {isManuallyEdited && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Edición manual activa
                </span>
              )}
            </div>
          </div>

          {/* Holiday Music & Contact Card (.vcf) Configuration */}
          <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <audio
              ref={musicAudioRef}
              onEnded={() => setIsPreviewingMusic(false)}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Música festiva y exportación MP3
                </span>
              </div>
              {musicStyle !== 'none' && (
                <button
                  type="button"
                  onClick={handleToggleMusicPreview}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {isPreviewingMusic ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{isPreviewingMusic ? 'Pausar música' : 'Escuchar música'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {HOLIDAY_MUSIC_OPTIONS.map((opt) => {
                const isSelected = musicStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMusicStyle(opt.id)}
                    aria-pressed={isSelected}
                    className={`text-left rounded-lg border p-2.5 transition-colors ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {opt.label}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {opt.description}
                    </span>
                  </button>
                );
              })}
            </div>

            {musicStyle !== 'none' && (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeMusicInGreeting}
                    onChange={(e) => setIncludeMusicInGreeting(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                  />
                  <span>Mezclar música de fondo dentro del saludo MP3</span>
                </label>

                <div className="flex items-center gap-2.5 min-w-0">
                  <label
                    htmlFor="holiday-music-volume"
                    className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
                  >
                    Volumen música:
                  </label>
                  <input
                    id="holiday-music-volume"
                    type="range"
                    min={8}
                    max={40}
                    step={2}
                    value={musicVolumePct}
                    onChange={(e) => setMusicVolumePct(Number(e.target.value))}
                    className="w-28 accent-blue-600 cursor-pointer"
                  />
                  <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 w-9 text-right">
                    {musicVolumePct}%
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Contact Card (.vcf) + Optional WhatsApp Number */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Contact className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Tarjeta de contacto (.vcf) y destinatario WhatsApp
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeContactInMessage}
                  onChange={(e) => setIncludeContactInMessage(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
                <span>Sumar contacto al mensaje</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                aria-label="Tu nombre completo para la tarjeta de contacto"
                value={contactCard.fullName}
                onChange={(e) =>
                  setContactCard((prev) => ({ ...prev, fullName: e.target.value }))
                }
                placeholder="Tu nombre (ej: Francisco Otero)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="tel"
                aria-label="Tu WhatsApp o teléfono de contacto"
                value={contactCard.phone}
                onChange={(e) =>
                  setContactCard((prev) => ({ ...prev, phone: e.target.value }))
                }
                placeholder="Tu WhatsApp / Tel (ej: +54 9 11 5555-1234)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="email"
                aria-label="Tu correo electrónico"
                value={contactCard.email}
                onChange={(e) =>
                  setContactCard((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="Email comercial (opcional)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                aria-label="Sitio web o red social"
                value={contactCard.website}
                onChange={(e) =>
                  setContactCard((prev) => ({ ...prev, website: e.target.value }))
                }
                placeholder="Web o Instagram (opcional)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="holiday-recipient-whatsapp"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                WhatsApp de quien consulta (opcional — si lo dejás vacío elegís cualquier chat)
              </label>
              <input
                id="holiday-recipient-whatsapp"
                type="tel"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="Ej: +54 9 11 4444-8888"
                className="w-full sm:max-w-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {shareStatusMsg && (
            <div
              role="status"
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-900 dark:text-emerald-200"
            >
              <span>{shareStatusMsg}</span>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Abrir chat en WhatsApp</span>
              </a>
            </div>
          )}

          {/* Action Row: Generate Audio + Share MP3 via WhatsApp + Copy */}
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleGenerateGreetingAudio}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
              <span>{isGenerating ? 'Generando audio...' : 'Generar Audio del Saludo'}</span>
            </button>

            <button
              type="button"
              onClick={handleShareMp3ToWhatsApp}
              disabled={busyTask !== null || !greetingText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/80 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {busyTask === 'whatsapp' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>Compartir MP3 por WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleCopyText}
              disabled={!greetingText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Texto copiado' : 'Copiar texto'}</span>
            </button>
          </div>

          {/* 3-File Download Pack: Greeting MP3 + Music MP3 + Contact vCard */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Paquete para reenviar por WhatsApp (MP3 + Música + Contacto)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Descargá los tres archivos listos para enviar: el saludo en MP3, la música festiva en MP3 y tu tarjeta de contacto (.vcf).
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadAllThree}
                disabled={busyTask !== null}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {busyTask === 'bundle' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Descargar los 3 archivos</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadGreetingMp3}
                disabled={!latestClip || busyTask !== null}
                className="flex items-center gap-2 p-2.5 text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 disabled:opacity-50 transition-colors"
              >
                {busyTask === 'greeting_mp3' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                ) : (
                  <Volume2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Saludo en MP3
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {latestClip
                      ? includeMusicInGreeting && musicStyle !== 'none'
                        ? 'Voz + música'
                        : 'Solo voz'
                      : 'Generá el audio primero'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadMusicMp3}
                disabled={busyTask !== null}
                className="flex items-center gap-2 p-2.5 text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 disabled:opacity-50 transition-colors"
              >
                {busyTask === 'music_mp3' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                ) : (
                  <Music className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Música en MP3
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {musicStyle === 'brindis_2027' ? 'Brindis 2027' : 'Navidad Cálida'} · 28 s
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadContactVCard}
                className="flex items-center gap-2 p-2.5 text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 transition-colors"
              >
                <Contact className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Contacto (.vcf)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {hasContactData ? 'Listo para importar' : 'Completá tus datos'}
                  </span>
                </span>
              </button>
            </div>
          </div>

          {/* Generated Greeting Audio Player */}
          {latestClip && effectiveAudioSrc && (
            <div className="pt-1 space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Vista previa del audio generado{mixedPreviewUrl ? ' (con música mezclada en MP3)' : ''}:
              </p>
              <AudioPlayerBar
                src={effectiveAudioSrc}
                title={latestClip.title}
                subtitle={latestClip.voiceName}
                durationSec={latestClip.durationSec}
                latencyMs={latestClip.latencyMs}
                formatLabel={mixedPreviewUrl ? 'MP3 44.1kHz' : undefined}
                downloadExt={mixedPreviewUrl ? 'mp3' : undefined}
              />
            </div>
          )}
        </section>

        {/* Right Column: Voice Engine Picker + Clean Business Message Preview */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Voz para el Saludo
              </h3>
              <button
                type="button"
                onClick={onOpenPromptsTab}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Ajustar voces</span>
              </button>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="group"
              aria-label="Motor de voz para el saludo"
            >
              {(
                [
                  { id: 'gemini', label: 'Gemini AR' },
                  { id: 'elevenlabs', label: 'ElevenLabs' },
                  { id: 'chatterbox', label: 'Chatterbox' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeEngine(item.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === item.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {engine === 'gemini' && (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {voices.map((voice) => {
                  const isActive = voice.id === selectedVoice?.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => onSelectVoice(voice.id)}
                      className={`w-full flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                        isActive
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <VoiceAvatar
                        name={voice.name}
                        avatarUrl={voice.avatarUrl}
                        isCloned={voice.category === 'cloned_test'}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {voice.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {voice.region} · {voice.department}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {engine === 'elevenlabs' && (
              <div className="space-y-2">
                {!elevenlabsConfigured && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Falta configurar ELEVENLABS_API_KEY en el servidor para sintetizar con ElevenLabs.
                  </p>
                )}
                <div className="space-y-1.5">
                  {elevenLabsPresets.map((preset) => {
                    const isActive = preset.slot === activeElevenLabsSlot;
                    return (
                      <button
                        key={preset.slot}
                        type="button"
                        onClick={() => onSelectElevenLabsSlot(preset.slot)}
                        className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-colors ${
                          isActive
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {preset.label}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {preset.modelId} · {preset.voiceId}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {engine === 'chatterbox' && (
              <div className="space-y-2">
                {!chatterboxConfigured && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Configurá CHATTERBOX_API_URL o REPLICATE_API_TOKEN en el servidor para usar voces clonadas.
                  </p>
                )}
                {clonedChatterboxVoices.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Subí una muestra WAV en Clonación de Voz para sintetizar con Chatterbox.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {clonedChatterboxVoices.map((cv) => {
                      const isActive = cv.id === activeClonedVoice?.id;
                      return (
                        <button
                          key={cv.id}
                          type="button"
                          onClick={() => onSelectVoice(cv.id)}
                          className={`w-full p-2.5 rounded-lg border text-left transition-colors ${
                            isActive
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {cv.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {cv.traits.join(' · ')}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Business Card / Preview */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Vista previa de envío
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                  Para: {sanitizeGreetingField(businessName, 100) || 'Su negocio'}
                </p>
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                {HOLIDAY_OCCASION_LABELS[activeTemplate.occasion]}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
              {shareMessage || 'Escribí o seleccioná una plantilla para previsualizar el saludo.'}
            </p>

            {sanitizeGreetingField(senderName, 100) && (
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                Firma: <span className="font-medium text-slate-700 dark:text-slate-200">{sanitizeGreetingField(senderName, 100)}</span>
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
