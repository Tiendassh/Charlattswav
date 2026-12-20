export type HolidayOccasion = 'fiestas_combo' | 'navidad' | 'ano_nuevo';

export interface HolidayGreetingTemplate {
  id: string;
  occasion: HolidayOccasion;
  title: string;
  audience: string;
  description: string;
  buildText: (params: {
    targetBusiness: string;
    senderClause: string;
    customClause: string;
  }) => string;
}

export interface BuildHolidayGreetingParams {
  templateId: string;
  businessName: string;
  senderName?: string;
  customNote?: string;
}

export const HOLIDAY_OCCASION_LABELS: Record<HolidayOccasion, string> = {
  fiestas_combo: 'Navidad y Año Nuevo',
  navidad: 'Navidad',
  ano_nuevo: 'Año Nuevo 2027',
};

export const HOLIDAY_BUSINESSES_STORAGE_KEY = 'vozsur-holiday-businesses';
export const HOLIDAY_SENDER_STORAGE_KEY = 'vozsur-holiday-sender';
export const HOLIDAY_DRAFT_STORAGE_KEY = 'vozsur-holiday-draft';

export const HOLIDAY_GREETING_TEMPLATES: HolidayGreetingTemplate[] = [
  {
    id: 'navidad-ano-nuevo-trabajo',
    occasion: 'fiestas_combo',
    title: 'Navidad y Año Nuevo · Negocios y Trabajo',
    audience: 'Clientes comerciales y contactos de trabajo',
    description:
      'Agradece el año compartido, saluda por Navidad y desea un excelente 2027 para el negocio.',
    buildText: ({ targetBusiness, senderClause, customClause }) =>
      [
        `Hola, equipo de ${targetBusiness}.`,
        'Queremos hacerles llegar un saludo muy especial en estas fiestas y agradecerles de corazón por la confianza y el trabajo compartido durante todo este año.',
        'Les deseamos una muy feliz Navidad junto a sus seres queridos y un Año Nuevo 2027 lleno de salud, nuevos proyectos y mucho crecimiento para su negocio.',
        customClause,
        senderClause || '¡Muy felices fiestas para todo el equipo!',
      ]
        .filter(Boolean)
        .join(' '),
  },
  {
    id: 'proveedores-aliados',
    occasion: 'fiestas_combo',
    title: 'Proveedores y Aliados Comerciales',
    audience: 'Socios, comercios amigos y distribuidores',
    description:
      'Destaca la colaboración diaria y proyecta continuidad de trabajo para el próximo año.',
    buildText: ({ targetBusiness, senderClause, customClause }) =>
      [
        `Estimado equipo de ${targetBusiness},`,
        'al cerrar este año queremos agradecerles por el compromiso, la buena predisposición y cada objetivo que sacamos adelante juntos.',
        'Para nosotros es un gusto enorme trabajar codo a codo con ustedes. Que pasen una hermosa Navidad y que el 2027 nos encuentre nuevamente compartiendo grandes resultados.',
        customClause,
        senderClause || 'Un saludo cordial y felices fiestas.',
      ]
        .filter(Boolean)
        .join(' '),
  },
  {
    id: 'corto-whatsapp-audio',
    occasion: 'fiestas_combo',
    title: 'Saludo Breve · Ideal para Audio o WhatsApp',
    audience: 'Envío ágil por voz o mensaje directo',
    description:
      'Directo y cálido, pensado para enviar como nota de voz o mensaje corto a cada comercio.',
    buildText: ({ targetBusiness, senderClause, customClause }) =>
      [
        `¡Hola, gente linda de ${targetBusiness}!`,
        'Pasamos a desearles una muy feliz Navidad y un gran comienzo de Año Nuevo 2027.',
        'Gracias por haber sido parte de nuestro trabajo este año, ojalá sigamos creciendo juntos el año que viene.',
        customClause,
        senderClause || '¡Felices fiestas!',
      ]
        .filter(Boolean)
        .join(' '),
  },
  {
    id: 'navidad-cercano',
    occasion: 'navidad',
    title: 'Saludo Navideño · Comercios y Clientes',
    audience: 'Mensaje específico para Nochebuena y Navidad',
    description:
      'Cálido agradecimiento de fin de año enfocado en el espíritu navideño y la cercanía comercial.',
    buildText: ({ targetBusiness, senderClause, customClause }) =>
      [
        `Hola, equipo de ${targetBusiness}.`,
        'En esta Navidad queremos tomar un momento para agradecerles por acompañarnos y confiar en nuestro trabajo día a día.',
        'Deseamos que disfruten unas fiestas en paz, rodeados de familia y afectos, y que estos días renueven la energía para todo lo bueno que viene.',
        customClause,
        senderClause || '¡Muy feliz Navidad les deseamos!',
      ]
        .filter(Boolean)
        .join(' '),
  },
  {
    id: 'ano-nuevo-2027',
    occasion: 'ano_nuevo',
    title: 'Año Nuevo 2027 · Impulso y Proyectos',
    audience: 'Mensaje de cierre de año y apertura 2027',
    description:
      'Ideal para enviar entre el 28 de diciembre y principios de enero deseando éxito comercial.',
    buildText: ({ targetBusiness, senderClause, customClause }) =>
      [
        `Hola, amigos de ${targetBusiness}.`,
        'Antes de que comience el nuevo año, queremos agradecerles por todo el camino recorrido juntos en el trabajo durante este ciclo.',
        'Les deseamos un próspero Año Nuevo 2027, con excelentes ventas, tranquilidad y nuevas oportunidades para seguir proyectando juntos.',
        customClause,
        senderClause || '¡Por un gran 2027, felicidades!',
      ]
        .filter(Boolean)
        .join(' '),
  },
];

export function sanitizeGreetingField(value: string, maxLength = 120): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function buildHolidayGreetingText(params: BuildHolidayGreetingParams): string {
  const tpl =
    HOLIDAY_GREETING_TEMPLATES.find((t) => t.id === params.templateId) ??
    HOLIDAY_GREETING_TEMPLATES[0];

  const cleanBusiness = sanitizeGreetingField(params.businessName, 100);
  const cleanSender = sanitizeGreetingField(params.senderName ?? '', 100);
  const cleanNote = sanitizeGreetingField(params.customNote ?? '', 260);

  const targetBusiness = cleanBusiness || 'su negocio';
  const customClause = cleanNote
    ? cleanNote.endsWith('.') || cleanNote.endsWith('!') || cleanNote.endsWith('?')
      ? cleanNote
      : `${cleanNote}.`
    : '';
  const senderClause = cleanSender
    ? `Les enviamos un afectuoso saludo de parte de ${cleanSender}. ¡Felices fiestas!`
    : '';

  return tpl.buildText({
    targetBusiness,
    senderClause,
    customClause,
  });
}

export type HolidayMusicStyle = 'none' | 'navidad_calida' | 'brindis_2027';

export interface HolidayContactCard {
  fullName: string;
  company: string;
  phone: string;
  email: string;
  website: string;
}

export const HOLIDAY_CONTACT_STORAGE_KEY = 'vozsur-holiday-contact';

export const EMPTY_HOLIDAY_CONTACT: HolidayContactCard = {
  fullName: '',
  company: '',
  phone: '',
  email: '',
  website: '',
};

export const HOLIDAY_MUSIC_OPTIONS: Array<{
  id: HolidayMusicStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'navidad_calida',
    label: 'Navidad Cálida',
    description: 'Melodía suave de campanas y piano eléctrico ideal para saludos comerciales.',
  },
  {
    id: 'brindis_2027',
    label: 'Brindis Año Nuevo 2027',
    description: 'Arpegio luminoso y cálido para despedir el año y recibir el 2027.',
  },
  {
    id: 'none',
    label: 'Sin música',
    description: 'Solo la voz del saludo en formato MP3.',
  },
];

export function normalizeWhatsAppPhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 15);
}

export function buildWhatsAppShareUrl(text: string, recipientPhone?: string): string {
  const trimmed = text.trim();
  const digits = normalizeWhatsAppPhone(recipientPhone ?? '');
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(trimmed)}`;
}

export function buildHolidayClipTitle(businessName: string, occasion: HolidayOccasion): string {
  const cleanBusiness = sanitizeGreetingField(businessName, 60);
  const occasionLabel = HOLIDAY_OCCASION_LABELS[occasion] ?? 'Fiestas';
  return cleanBusiness
    ? `Saludo ${occasionLabel} · ${cleanBusiness}`
    : `Saludo ${occasionLabel}`;
}

export function buildSafeDownloadFilename(
  prefix: string,
  label: string,
  ext: 'mp3' | 'vcf'
): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const cleanLabel = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const stem = cleanLabel ? `${cleanPrefix}-${cleanLabel}` : cleanPrefix || 'archivo';
  return `${stem}.${ext}`;
}

function escapeVCardValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
    .trim();
}

export function hasContactCardDetails(contact: HolidayContactCard): boolean {
  return Boolean(
    contact.fullName.trim() ||
      contact.company.trim() ||
      contact.phone.trim() ||
      contact.email.trim() ||
      contact.website.trim()
  );
}

export function buildHolidayVCard(contact: HolidayContactCard, fallbackOrg?: string): string {
  const fullName = sanitizeGreetingField(contact.fullName, 100);
  const company = sanitizeGreetingField(contact.company || fallbackOrg || '', 100);
  const phone = sanitizeGreetingField(contact.phone, 40);
  const email = sanitizeGreetingField(contact.email, 120);
  const website = sanitizeGreetingField(contact.website, 160);
  const displayName = fullName || company || 'Contacto Comercial';

  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${escapeVCardValue(displayName)}`,
    `N:;${escapeVCardValue(displayName)};;;`,
  ];

  if (company) {
    lines.push(`ORG:${escapeVCardValue(company)}`);
  }
  if (phone) {
    lines.push(`TEL;TYPE=CELL,VOICE:${escapeVCardValue(phone)}`);
  }
  if (email) {
    lines.push(`EMAIL;TYPE=WORK,INTERNET:${escapeVCardValue(email)}`);
  }
  if (website) {
    const normalizedUrl = /^https?:\/\//i.test(website) ? website : `https://${website}`;
    lines.push(`URL:${escapeVCardValue(normalizedUrl)}`);
  }
  lines.push(`NOTE:${escapeVCardValue('Contacto comercial · Felices Fiestas 2026 / 2027')}`);
  lines.push('END:VCARD');
  return `${lines.join('\r\n')}\r\n`;
}

export function buildContactSummaryText(
  contact: HolidayContactCard,
  fallbackOrg?: string
): string {
  const lines: string[] = [];
  const name = sanitizeGreetingField(contact.fullName, 100);
  const org = sanitizeGreetingField(contact.company || fallbackOrg || '', 100);
  const phone = sanitizeGreetingField(contact.phone, 40);
  const email = sanitizeGreetingField(contact.email, 120);
  const website = sanitizeGreetingField(contact.website, 160);

  if (name || org) {
    lines.push([name, org && org !== name ? org : ''].filter(Boolean).join(' · '));
  }
  if (phone) lines.push(`WhatsApp / Tel: ${phone}`);
  if (email) lines.push(`Email: ${email}`);
  if (website) lines.push(`Web: ${website}`);
  return lines.join('\n');
}

export function loadHolidayContactCard(
  storage: Storage | null | undefined
): HolidayContactCard {
  if (!storage) return { ...EMPTY_HOLIDAY_CONTACT };
  try {
    const raw = storage.getItem(HOLIDAY_CONTACT_STORAGE_KEY);
    if (!raw) return { ...EMPTY_HOLIDAY_CONTACT };
    const parsed = JSON.parse(raw) as Partial<HolidayContactCard>;
    return {
      fullName: typeof parsed.fullName === 'string' ? sanitizeGreetingField(parsed.fullName, 100) : '',
      company: typeof parsed.company === 'string' ? sanitizeGreetingField(parsed.company, 100) : '',
      phone: typeof parsed.phone === 'string' ? sanitizeGreetingField(parsed.phone, 40) : '',
      email: typeof parsed.email === 'string' ? sanitizeGreetingField(parsed.email, 120) : '',
      website: typeof parsed.website === 'string' ? sanitizeGreetingField(parsed.website, 160) : '',
    };
  } catch {
    return { ...EMPTY_HOLIDAY_CONTACT };
  }
}

export function saveHolidayContactCard(
  contact: HolidayContactCard,
  storage: Storage | null | undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(HOLIDAY_CONTACT_STORAGE_KEY, JSON.stringify(contact));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedHolidayBusinesses(storage: Storage | null | undefined): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(HOLIDAY_BUSINESSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? sanitizeGreetingField(item, 100) : ''))
      .filter(Boolean)
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function addSavedHolidayBusiness(
  currentList: string[],
  businessName: string,
  storage?: Storage | null
): string[] {
  const clean = sanitizeGreetingField(businessName, 100);
  if (!clean) return currentList;
  const deduped = [
    clean,
    ...currentList.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 20);
  if (storage) {
    try {
      storage.setItem(HOLIDAY_BUSINESSES_STORAGE_KEY, JSON.stringify(deduped));
    } catch {
      // Ignore storage quota errors
    }
  }
  return deduped;
}

export function removeSavedHolidayBusiness(
  currentList: string[],
  businessName: string,
  storage?: Storage | null
): string[] {
  const target = businessName.trim().toLowerCase();
  const next = currentList.filter((item) => item.trim().toLowerCase() !== target);
  if (storage) {
    try {
      storage.setItem(HOLIDAY_BUSINESSES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
