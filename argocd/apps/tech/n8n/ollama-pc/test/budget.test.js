'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../lib/config');
const { passendeVorlagen } = require('../lib/run');

const freiePlaetze = (mitBeispielen, mitEigenenThemen) => {
  const config = loadConfig({ OLLAMA_URL: 'http://localhost:11434' });
  const dateien = (ordner) =>
    fs.readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
      const ziel = path.join(ordner, e.name);
      return e.isDirectory() ? dateien(ziel) : [ziel];
    });
  const root = path.join(__dirname, '..');
  const themen = require('../knowledge-refs/themen.json').dlrg;
  const wissen = path.join(root, 'knowledge', 'dlrg');
  const texte = [
    ...dateien(wissen).filter((f) => mitEigenenThemen || !themen[path.relative(wissen, f)]?.eigenesThema),
    path.join(root, 'prompts', 'dlrg', 'email_system.md'),
    ...(mitBeispielen ? [path.join(root, 'prompts', 'dlrg', 'email_examples.md')] : []),
  ];
  const tokens = Math.ceil(texte.reduce((summe, f) => summe + fs.readFileSync(f, 'utf8').length, 0) / config.charsPerToken);
  return config.numCtx - config.responseReserveTokens - tokens;
};

test('Alle Wissensdateien zusammen mit den Prompts lassen Platz für Mail, Kursdaten und Verlauf', () => {
  const platz = freiePlaetze(true, false);
  assert.ok(platz >= 500, `nur noch ${platz} Token frei: Wissen kürzen oder num_ctx erhöhen`);
});

test('Treffen alle Stichwörter zugleich, reicht der Platz ohne die Beispiel-Antworten', () => {
  const platz = freiePlaetze(false, true);
  assert.ok(platz >= 500, `nur noch ${platz} Token frei: Wissen kürzen oder num_ctx erhöhen`);
});

test('Passt eine Mail nicht mehr hinein, fallen die Beispiel-Antworten weg', () => {
  const config = { numCtx: 2000, responseReserveTokens: 100, charsPerToken: 3 };
  const prompts = { system: 'x'.repeat(6000), ohneBeispiele: 'x'.repeat(600), warnings: [] };
  const input = { mail: { text: 'Wo ist der Treffpunkt?' } };
  assert.equal(passendeVorlagen(prompts, input, config).system, prompts.ohneBeispiele);
  assert.throws(() => passendeVorlagen({ ...prompts, ohneBeispiele: '' }, input, config), { code: 'PROMPT_TOO_LARGE' });
});
