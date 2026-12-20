import test from 'node:test';
import assert from 'node:assert/strict';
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
  loadHolidayContactCard,
  loadSavedHolidayBusinesses,
  normalizeWhatsAppPhone,
  removeSavedHolidayBusiness,
  saveHolidayContactCard,
} from './holidayGreeting';

test('buildHolidayGreetingText interpolates business name, sender name, and custom note cleanly', () => {
  const text = buildHolidayGreetingText({
    templateId: 'navidad-ano-nuevo-trabajo',
    businessName: '  Panadería La Espiga  ',
    senderName: 'Estudio Sur',
    customNote: 'Gracias por elegirnos todo el año',
  });

  assert.match(text, /Panadería La Espiga/);
  assert.match(text, /Navidad/);
  assert.match(text, /2027/);
  assert.match(text, /Estudio Sur/);
  assert.match(text, /Gracias por elegirnos todo el año\./);
  assert.doesNotMatch(text, /\{|\}/);
});

test('buildHolidayGreetingText falls back gracefully when businessName is empty', () => {
  for (const tpl of HOLIDAY_GREETING_TEMPLATES) {
    const text = buildHolidayGreetingText({
      templateId: tpl.id,
      businessName: '   ',
    });
    assert.ok(text.length > 40, `Template ${tpl.id} produced too short text`);
    assert.ok(text.length <= 4000, `Template ${tpl.id} exceeded max TTS chars`);
    assert.match(text, /su negocio/);
    assert.doesNotMatch(text, /\{|\}/);
  }
});

test('buildWhatsAppShareUrl encodes greeting text and optional recipient phone safely', () => {
  const url = buildWhatsAppShareUrl('¡Feliz Navidad, Ferretería Norte & Hnos!');
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.ok(url.includes(encodeURIComponent('Ferretería Norte & Hnos!')));

  assert.equal(normalizeWhatsAppPhone('+54 9 11 5555-1234'), '5491155551234');
  const directUrl = buildWhatsAppShareUrl('Hola!', '+54 9 11 5555-1234');
  assert.equal(directUrl, 'https://wa.me/5491155551234?text=Hola!');
});

test('buildHolidayClipTitle includes business name when provided', () => {
  assert.equal(
    buildHolidayClipTitle('Distribuidora Centro', 'fiestas_combo'),
    'Saludo Navidad y Año Nuevo · Distribuidora Centro'
  );
  assert.equal(buildHolidayClipTitle('', 'navidad'), 'Saludo Navidad');
});

test('buildHolidayVCard produces valid vCard 3.0 and escapes delimiters', () => {
  const vcard = buildHolidayVCard({
    fullName: 'Francisco Otero',
    company: 'VozSur; Audio, SRL',
    phone: '+54 9 11 5555-1234',
    email: 'contacto@vozsur.com.ar',
    website: 'vozsur.com.ar',
  });

  assert.match(vcard, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(vcard, /FN:Francisco Otero\r\n/);
  assert.match(vcard, /ORG:VozSur\\; Audio\\, SRL\r\n/);
  assert.match(vcard, /TEL;TYPE=CELL,VOICE:\+54 9 11 5555-1234\r\n/);
  assert.match(vcard, /EMAIL;TYPE=WORK,INTERNET:contacto@vozsur\.com\.ar\r\n/);
  assert.match(vcard, /URL:https:\/\/vozsur\.com\.ar\r\n/);
  assert.match(vcard, /END:VCARD\r\n$/);
});

test('buildContactSummaryText and safe filenames format cleanly', () => {
  const contact = {
    fullName: 'Francisco Otero',
    company: 'VozSur',
    phone: '+54 9 11 5555-1234',
    email: 'hola@vozsur.ar',
    website: '',
  };
  assert.equal(hasContactCardDetails(contact), true);
  assert.equal(
    buildContactSummaryText(contact),
    'Francisco Otero · VozSur\nWhatsApp / Tel: +54 9 11 5555-1234\nEmail: hola@vozsur.ar'
  );
  assert.equal(
    buildSafeDownloadFilename('saludo-fiestas', 'Panadería La Espiga', 'mp3'),
    'saludo-fiestas-panaderia-la-espiga.mp3'
  );
  assert.equal(
    buildSafeDownloadFilename('contacto', 'VozSur AR', 'vcf'),
    'contacto-vozsur-ar.vcf'
  );
});

test('holiday contact card persists and loads from storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  } as unknown as Storage;

  const saved = {
    fullName: 'Francisco',
    company: 'VozSur',
    phone: '+54 9 11 5555-1234',
    email: 'f@vozsur.ar',
    website: 'https://vozsur.ar',
  };
  saveHolidayContactCard(saved, mockStorage);
  assert.deepEqual(loadHolidayContactCard(mockStorage), saved);
});

test('saved holiday business list deduplicates case-insensitively and removes entries', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  } as unknown as Storage;

  let list = loadSavedHolidayBusinesses(mockStorage);
  assert.deepEqual(list, []);

  list = addSavedHolidayBusiness(list, 'Café del Centro', mockStorage);
  list = addSavedHolidayBusiness(list, 'Taller Norte', mockStorage);
  list = addSavedHolidayBusiness(list, 'café del centro', mockStorage);
  assert.deepEqual(list, ['café del centro', 'Taller Norte']);

  const reloaded = loadSavedHolidayBusinesses(mockStorage);
  assert.deepEqual(reloaded, ['café del centro', 'Taller Norte']);

  const afterRemove = removeSavedHolidayBusiness(reloaded, 'Taller Norte', mockStorage);
  assert.deepEqual(afterRemove, ['café del centro']);
});
