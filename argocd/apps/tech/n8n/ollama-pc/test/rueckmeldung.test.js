'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lade = (datei) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'workflows', datei), 'utf8'));
const haupt = lade('zammad-tickets-verarbeiten.json');
const vergleich = lade('dlrg-ki-rueckmeldung.json');
const code = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const dekodiert = (s) => JSON.parse(Buffer.from(s, 'base64').toString('utf8'));

function run(js, { json = {}, input = [], refs = {}, env = { OLLAMA_ISC_VORAB: 'true' } } = {}) {
  const $ = (name) => ({ item: { json: refs[name] }, all: () => refs[name].map((j) => ({ json: j })) });
  return new Function('$', '$json', '$input', 'Buffer', '$env', js)($, json, { all: () => input }, Buffer, env);
}

const eingabe = (from, gruppe = 2) => ({ ticket: { group_id: gruppe }, payloadB64: b64({ mail: { from, text: 'Frage' } }) });
const anfrage = (from, gruppe) => run(code(haupt, 'ISC-Anfrage vorab'), { refs: { 'LLM-Eingabe bauen': eingabe(from, gruppe) } }).json.anfrage;

test('ISC vorab: nur Ausbildung mit vollem Namen und fremder Adresse wird nachgeschlagen', () => {
  assert.deepEqual(anfrage('"Muster, Kim" <kim@example.org>'), { email: 'kim@example.org', personen: [{ vorname: 'Kim', nachname: 'Muster' }] });
  for (const leer of [anfrage('Kim Muster <kim@example.org>', 6), anfrage('Kim <kim@example.org>'), anfrage('DLRG Team <ausbildung@andernach.dlrg.de>'), anfrage('Seminar App <no-reply@dlrg.de>')]) {
    assert.equal(leer.email, '');
  }
});

test('ISC vorab: mit OLLAMA_ISC_VORAB ungleich true wird nichts nachgeschlagen', () => {
  const refs = { 'LLM-Eingabe bauen': eingabe('Kim Muster <kim@example.org>') };
  for (const env of [{ OLLAMA_ISC_VORAB: 'false' }, {}]) {
    assert.equal(run(code(haupt, 'ISC-Anfrage vorab'), { refs, env }).json.anfrage.email, '');
  }
});

test('ISC vorab: Ergebnis wandert in die Eingabe, Fehler ändern nichts', () => {
  const e = eingabe('Kim Muster <kim@example.org>');
  const refs = { 'LLM-Eingabe bauen': e, 'ISC-Anfrage vorab': { anfrage: { email: 'kim@example.org', personen: [] } } };
  const js = code(haupt, 'ISC-Stand einsetzen');
  assert.equal(run(js, { json: { error: 'Timeout' }, refs }).json.payloadB64, e.payloadB64);
  assert.equal(dekodiert(run(js, { json: { ok: true, treffer: [] }, refs }).json.payloadB64).isc.ergebnis.ok, true);
});

test('ISC vorab: ohne Anfrage wird der Bot nicht aufgerufen', () => {
  const ziele = (name, i = 0) => haupt.connections[name].main[i].map((v) => v.node);
  assert.deepEqual(ziele('ISC vorab nötig?', 0), ['ISC vorab nachschlagen']);
  assert.deepEqual(ziele('ISC vorab nötig?', 1), ['ISC vorab zusammenführen']);
});

test('Rückmeldung: erste Team-Mail nach dem Entwurf wird verglichen', () => {
  const zeile = { id: 1, ticket_id: 7, erstellt: '2026-12-27T10:00:00Z', entwurf: 'Hallo Kim,\n\nbitte lade den Nachweis hoch. Wir melden uns.' };
  const artikel = (created_at, body, extra = {}) => ({ json: { ticket_id: 7, sender: 'Agent', internal: false, type: 'email', content_type: 'text/plain', created_at, body, ...extra } });
  const input = [
    artikel('2026-12-26T09:00:00Z', 'alt'),
    artikel('2026-12-27T11:00:00Z', 'Notiz', { internal: true }),
    artikel('2026-12-27T12:00:00Z', 'Hallo Kim,\n\nbitte lade den Nachweis hoch. Der Kurs ist voll.\nViele Grüße\nTeam'),
  ];
  const [out] = run(code(vergleich, 'Vergleichen'), { input, refs: { 'Offene Entwürfe lesen': [zeile] } });
  assert.equal(out.json.entfernt, 'Wir melden uns.');
  assert.equal(out.json.ergaenzt, 'Der Kurs ist voll.');
  assert.ok(out.json.aehnlichkeit > 50 && out.json.aehnlichkeit < 100);
  assert.deepEqual(run(code(vergleich, 'Vergleichen'), { input: input.slice(0, 2), refs: { 'Offene Entwürfe lesen': [zeile] } }), []);
});

test('Rückmeldung: von mehreren Entwürfen eines Tickets zählt nur der neueste', () => {
  const zeile = (id, erstellt) => ({ id, ticket_id: 7, erstellt, entwurf: 'Hallo Kim,\n\nWir melden uns.' });
  const input = [{ json: { ticket_id: 7, sender: 'Agent', internal: false, type: 'email', content_type: 'text/plain', created_at: '2026-12-27T12:00:00Z', body: 'Hallo Kim,\n\nWir melden uns.' } }];
  const zeilen = [zeile(1, '2026-12-27T09:00:00Z'), zeile(2, '2026-12-27T10:00:00Z')];
  const out = run(code(vergleich, 'Vergleichen'), { input, refs: { 'Offene Entwürfe lesen': zeilen } }).map((i) => [i.json.id, i.json.aehnlichkeit]);
  assert.deepEqual(out, [[1, -1], [2, 100]]);
});
