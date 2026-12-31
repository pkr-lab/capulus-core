'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { korrigiereWochentage } = require('../lib/wochentag');

const now = new Date('2026-12-31T12:00:00Z');

test('Falscher Wochentag vor einem Datum wird berichtigt', () => {
  assert.equal(korrigiereWochentage('am Freitag, den 05.01.2027, um 18:30 Uhr', { now }), 'am Dienstag, den 05.01.2027, um 18:30 Uhr');
  assert.equal(korrigiereWochentage('Freitag 5.1.27', { now }), 'Dienstag 5.1.27');
  assert.equal(korrigiereWochentage('Montag, 05.01.', { now }), 'Dienstag, 05.01.');
});

test('Richtige, unvollständige und unmögliche Angaben bleiben', () => {
  for (const text of ['Freitag, 22.01.2027', 'Sonnabend, 23.01.2027', 'Freitagtermin am 05.01.', 'Freitag, 31.02.2027', 'Freitag von 18.00 bis 21.00 Uhr', 'Donnerstag, 31.12.']) {
    assert.equal(korrigiereWochentage(text, { now }), text);
  }
});
