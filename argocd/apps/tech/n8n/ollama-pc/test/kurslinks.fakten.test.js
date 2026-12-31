'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { decide, detectKursart, loadEntries, parseLinkList } = require('../lib/kurslinks');

test('Crashkurs geht vor Bronze und Silber', () => {
  assert.equal(detectKursart('Crashkurs Rettungsschwimmabzeichen Bronze').label, 'CrashKurs');
  assert.equal(detectKursart('Prüfungskurs Silber').label, 'Prüfungskurs');
  assert.equal(detectKursart('Ich möchte das Silber-Abzeichen').label, 'Prüfungskurs');
});

test('Kurscode wird auch erkannt, wenn der Titel direkt anklebt', () => {
  const eintraege = loadEntries(path.join(__dirname, '..', 'knowledge-refs', 'kurslinks.json'));
  const d = decide('Kraulkurs', eintraege, { context: 'Aw: RE: 2027-KK01Titel:Kraulkurs für Erwachsene' });
  assert.equal(d.entry.code, '2027-KK01');
});

test('Pflegeliste: jeder Link ist ein eigener Eintrag', () => {
  const liste = fs.readFileSync(path.join(__dirname, '..', 'knowledge-refs', '14_links_kurse'), 'utf8');
  assert.equal(parseLinkList(liste).length, liste.match(/https:\/\//g).length);
  assert.throws(() => parseLinkList('CrashKurs Meldeschluss 31.10.27 2027-CK07: https://example.org/aCrashKurs-Uni 2027-CK-UNI: https://example.org/b'), { code: 'KURSLINKS_INVALID' });
});
