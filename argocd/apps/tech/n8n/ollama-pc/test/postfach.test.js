'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WORKFLOW = path.join(__dirname, '..', '..', 'workflows', 'postfach-aufraeumen.json');
const nodes = Object.fromEntries(JSON.parse(fs.readFileSync(WORKFLOW, 'utf8')).nodes.map((n) => [n.name, n]));

const auswaehlen = (pfade) => {
  const input = pfade.map((p) => ({ json: { path: p } }));
  return new Function('$input', nodes['Ordner auswählen'].parameters.jsCode)({ all: () => input }).map((e) => e.json.path);
};

test('Nachweise, Entwürfe und Papierkorb werden nicht angefasst', () => {
  const ordner = ['INBOX', 'Sent', 'Archiv/2026', 'Nachweise', 'INBOX.Nachweise', 'Drafts', 'Trash', 'Trash/alt'];
  assert.deepEqual(auswaehlen(ordner), ['INBOX', 'Sent', 'Archiv/2026']);
});

test('ohne Papierkorb wird abgebrochen', () => {
  assert.throws(() => auswaehlen(['INBOX']), /Kein Papierkorb/);
});

test('gesucht wird nur Gelesenes', () => {
  assert.deepEqual(nodes['Gelesene Mails suchen'].parameters.emailFlags, { seen: true });
});
