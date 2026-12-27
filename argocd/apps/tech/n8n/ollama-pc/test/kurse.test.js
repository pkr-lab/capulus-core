'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { kursdaten } = require('../lib/kurse');

const eintrag = (id, nr, titel, beginn, status) =>
  `{&quot;id&quot;:${id},&quot;titel&quot;:&quot;${titel}&quot;,&quot;lehrgangNr&quot;:&quot;${nr}&quot;,&quot;anmeldungStatusAsText&quot;:&quot;${status}&quot;,&quot;beginn&quot;:&quot;${beginn}&quot;,&quot;ende&quot;:&quot;&quot;,&quot;meldeschluss&quot;:&quot;2026-12-31&quot;,&quot;link&quot;:&quot;https://x/${nr}#d&quot;}`;
const seiten = {
  'https://x/liste': `<div data-kurse="[${eintrag(1, '2027-KK01', 'Kraulkurs', '2027-01-12', 'Warteliste verfügbar')},${eintrag(2, '2027-KK02', 'Kraulkurs', '2027-09-07', 'frei')},${eintrag(3, '2027-ESK01', 'ESK', '2027-01-17', 'ausgebucht')}]"></div>`,
  'https://x/2027-KK01': '<dt class="a">Gebühren</dt>\n <dd><ul>\n<li>90,00\u00a0€\n für Externe (Für alle)</li>\n<li>40,00\u00a0€\n für Mitglieder</li></ul></dd>',
};
const abrufen = async (url) => ({ ok: url in seiten, status: url in seiten ? 200 : 404, text: async () => seiten[url] });
const now = new Date('2026-12-27T12:00:00Z');

test('Kursdaten: nur der gefragte nächste Kurs, kompakt mit Status und Gebühr', async () => {
  const block = await kursdaten('https://x/liste', 'Was kostet der Kraulkurs?', { abrufen, now });
  assert.match(block, /- 2027-KK01 Kraulkurs: 12\.01\.2027, Warteliste verfügbar, Gebühr: 90 € Externe; 40 € Mitglieder\n/);
  assert.doesNotMatch(block, /KK02|ESK/);
});

test('Kursdaten: Kurscode geht vor, ohne Kursbezug kein Abruf, Fehler bleiben leer', async () => {
  assert.match(await kursdaten('https://x/liste', 'Frage zu 2027-ESK01', { abrufen, now }), /ESK01 ESK.*ausgebucht\n/);
  const nie = async () => assert.fail('kein Abruf erwartet');
  assert.equal(await kursdaten('https://x/liste', 'Wann ist Training?', { abrufen: nie, now }), '');
  assert.equal(await kursdaten('https://x/fehlt', 'Kraulkurs', { abrufen, now }), '');
});

test('Kursdaten: Meldeschluss nur bei Fragen zur Anmeldung', async () => {
  assert.match(await kursdaten('https://x/liste', 'Kann ich mich noch für den Kraulkurs anmelden?', { abrufen, now }), /Anmeldung möglich bis 31\.12\.2026/);
  assert.doesNotMatch(await kursdaten('https://x/liste', 'Welche Nachweise brauche ich für den Kraulkurs?', { abrufen, now }), /31\.12/);
});

test('Kursdaten: ausgebuchte Kurse ohne Anmeldefrist', async () => {
  const block = await kursdaten('https://x/liste', 'Kann ich mich noch für 2027-ESK01 anmelden?', { abrufen, now });
  assert.match(block, /ausgebucht/);
  assert.doesNotMatch(block, /31\.12/);
});
