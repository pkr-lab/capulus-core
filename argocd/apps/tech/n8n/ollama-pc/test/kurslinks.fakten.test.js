'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectKursart } = require('../lib/kurslinks');

test('Crashkurs geht vor Bronze und Silber', () => {
  assert.equal(detectKursart('Crashkurs Rettungsschwimmabzeichen Bronze').label, 'CrashKurs');
  assert.equal(detectKursart('Prüfungskurs Silber').label, 'Prüfungskurs');
  assert.equal(detectKursart('Ich möchte das Silber-Abzeichen').label, 'Prüfungskurs');
});
