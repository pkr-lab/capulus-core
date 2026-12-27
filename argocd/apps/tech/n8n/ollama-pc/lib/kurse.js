'use strict';

const ZEITLIMIT_MS = 8000;
const HOECHSTENS = 3;
const FRAGT_MELDESCHLUSS = /meldeschluss|anmeldeschluss|(bis wann|noch)[^.!?]{0,80}anmeld/i;
const ARTEN = [
  { kuerzel: 'KK', muster: /kraul/i },
  { kuerzel: 'CK', muster: /crash|rettungsschwimm/i },
  { kuerzel: 'ESK', muster: /\besk\b|erwachsenen.?schwimm|schwimmkurs für erwachsene/i },
  { kuerzel: 'PK', muster: /prüfungskurs|pruefungskurs/i },
  { kuerzel: 'SAN', muster: /erste.?hilfe.{0,3}(kurs|lehrgang)/i },
];
const ZEICHEN = { quot: '"', amp: '&', lt: '<', gt: '>', '#039': "'", '#39': "'", nbsp: ' ', euro: '€' };

const entschluesseln = (s) => s.replace(/&(#039|#39|quot|amp|lt|gt|nbsp|euro);/g, (_, name) => ZEICHEN[name]);
const datum = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('.') : '');

function liste(html) {
  return (entschluesseln(html).match(/\{"id":\d+,[^{}]*"lehrgangNr":[^{}]*\}/g) || []).flatMap((roh) => {
    try {
      return [JSON.parse(roh)];
    } catch {
      return [];
    }
  });
}

function gebuehren(html) {
  const block = (html.match(/>\s*Gebühren\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/) || [])[1] || '';
  return (block.match(/<li[^>]*>[\s\S]*?<\/li>/g) || [block])
    .map((eintrag) =>
      entschluesseln(eintrag.replace(/<[^>]+>/g, ' '))
        .replace(/\([^)]*\)?/g, '')
        .replace(/\s+/g, ' ')
        .replace(/,00/g, '')
        .replace(/ für /, ' ')
        .trim(),
    )
    .filter((z) => z.includes('€'))
    .slice(0, 4)
    .join('; ');
}

function waehle(kurse, text, heute) {
  const codes = new Set((text.match(/\d{4}-[A-Z]{2,4}\d{2}/g) || []).map((c) => c.toUpperCase()));
  const genannt = kurse.filter((k) => codes.has(k.lehrgangNr));
  if (genannt.length) return genannt.slice(0, HOECHSTENS);
  const kommende = kurse.filter((k) => k.beginn >= heute).sort((a, b) => a.beginn.localeCompare(b.beginn));
  return ARTEN.filter((art) => art.muster.test(text))
    .flatMap((art) => kommende.filter((k) => new RegExp(`-${art.kuerzel}\\d`).test(k.lehrgangNr)).slice(0, art.kuerzel === 'CK' ? 2 : 1))
    .slice(0, HOECHSTENS);
}

function zeile(kurs, preis, heute, mitSchluss) {
  const ende = datum(kurs.ende);
  const schluss = datum(kurs.meldeschluss);
  return [
    `- ${kurs.lehrgangNr} ${kurs.titel}: ${datum(kurs.beginn)}${ende ? ` bis ${ende}` : ''}`,
    schluss && kurs.meldeschluss < heute && 'Anmeldung geschlossen',
    schluss && mitSchluss && kurs.meldeschluss >= heute && kurs.anmeldungStatusAsText !== 'ausgebucht' && `Anmeldung möglich bis ${schluss} (keine Frist für Uploads oder Rücktritt)`,
    kurs.anmeldungStatusAsText,
    preis && `Gebühr: ${preis}`,
  ]
    .filter(Boolean)
    .join(', ');
}

async function laden(url, abrufen) {
  const antwort = await abrufen(url, { signal: AbortSignal.timeout(ZEITLIMIT_MS) });
  if (!antwort.ok) throw new Error(`${url} antwortet mit ${antwort.status}`);
  return antwort.text();
}

async function kursdaten(url, text, { log = () => {}, abrufen = fetch, now = new Date() } = {}) {
  if (!url || !ARTEN.some((art) => art.muster.test(text)) && !/\d{4}-[A-Z]{2,4}\d{2}/.test(text)) return '';
  const heute = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  try {
    const gewaehlt = waehle(liste(await laden(url, abrufen)), text, heute);
    if (!gewaehlt.length) return '';
    const zeilen = await Promise.all(
      gewaehlt.map(async (kurs) => {
        const preis = await laden(String(kurs.link).split('#')[0], abrufen)
          .then(gebuehren)
          .catch(() => '');
        return zeile(kurs, preis, heute, FRAGT_MELDESCHLUSS.test(text));
      }),
    );
    return `## Aktuelle Kurse laut Website (Stand heute)\n\n${zeilen.join('\n')}\n\nNenne daraus nur, was gefragt ist oder die Antwort braucht. Die Platzangabe gilt nur für neue Anmeldungen, nicht für bereits Angemeldete.`;
  } catch (err) {
    log(`Warnung: Kursdaten nicht abrufbar: ${err.message}`);
    return '';
  }
}

module.exports = { kursdaten, liste, gebuehren, waehle };
