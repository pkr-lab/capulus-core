'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../lib/config');
const { loadPromptFiles } = require('../lib/prompt');

const config = loadConfig({ OLLAMA_URL: 'http://x:1', OLLAMA_NUM_CTX: '16384' });
const MITMACHEN = 'alle/17_wasserrettung_mitmachen.md';
const ANFRAGEN = 'alle/18_anfragen_an_den_einsatzbereich.md';
const EINSATZ = [MITMACHEN, ANFRAGEN];

const laden = (text, extra = {}) => loadPromptFiles(config, { profile: 'ausbildung', input: { mail: { text } }, ...extra }).knowledge;
const einsatzDateien = (wissen) => wissen.files.filter((name) => EINSATZ.includes(name));

test('Einsatzwissen lädt nur bei passenden Stichwörtern', () => {
  assert.deepEqual(einsatzDateien(laden('Wie kann ich beim Wasserrettungsdienst mitmachen?')), [MITMACHEN]);
  assert.deepEqual(einsatzDateien(laden('Könnt ihr den Sanitätsdienst beim Dorffest übernehmen?')), [ANFRAGEN]);
  for (const text of ['Hallo', 'Wann ist der Crashkurs?', 'Mein Kind kann noch nicht tauchen.']) {
    assert.deepEqual(einsatzDateien(laden(text)), [], text);
  }
});

test('Einsatzfrage grenzt ein: weniger Wissen als eine Mail ohne Treffer', () => {
  const einsatz = laden('Wie werde ich Einsatztaucher im Wasserrettungsdienst?');
  assert.ok(einsatz.tokens < laden('Hallo').tokens);
  assert.ok(einsatz.ratio < 0.4, `${Math.round(einsatz.ratio * 100)}%`);
});

test('Instagram und Aufruf ohne Eingabe: Einsatzwissen nur bei Treffer', () => {
  assert.deepEqual(einsatzDateien(laden('Wann ist Training?', { channel: 'instagram' })), []);
  assert.deepEqual(einsatzDateien(laden('Wie komme ich ins JET?', { channel: 'instagram' })), [MITMACHEN]);
  assert.deepEqual(einsatzDateien(loadPromptFiles(config, { profile: 'ausbildung' }).knowledge), []);
});

test('Die Signatur der Vereinsmails löst kein Einsatzwissen aus', () => {
  const workflow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'workflows', 'zammad-tickets-verarbeiten.json'), 'utf8'));
  const code = workflow.nodes.find((node) => node.name === 'Antwortentwurf extrahieren').parameters.jsCode;
  const signatur = /const SIGNATUR = `([\s\S]*?)`;/.exec(code)[1];
  assert.deepEqual(einsatzDateien(laden(signatur)), []);
});

test('Der Uni-Crashkurs lädt nur bei Bezug zur Uni', () => {
  const uni = 'ausbildung/17_crashkurs_uni_koblenz.md';
  assert.ok(!laden('Wann ist der Crashkurs?').files.includes(uni));
  assert.ok(laden('Wann ist der Crashkurs an der Uni Koblenz?').files.includes(uni));
  assert.ok(laden('Anmeldung 2027-CK-Uni Koblenz, Crashkurs').files.includes(uni));
});
