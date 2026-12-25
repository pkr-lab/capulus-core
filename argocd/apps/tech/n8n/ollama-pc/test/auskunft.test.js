'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { erkenne, aufbereiten, neuerEntwurf, unveraendert, absender } = require('../lib/auskunft');

const mail = { from: '"Muster, Jan" <jan@example.org>', subject: 'Kurs', text: 'Bin ich angemeldet?' };
const antworte = (content) => ({ frage: async () => ({ message: { content } }), bereit: async () => {} });
const treffer = (sicherheit) => ({
  sicherheit,
  seminarId: '1',
  titel: 'Kurs <A>',
  beginn: '10.01.2027',
  vorname: 'Jan',
  nachname: 'Muster',
  status: 'aktiv',
  bestaetigtVerwalter: true,
  rechnung: true,
  bezahlt: false,
  voraussetzungen: [{ text: 'Selbsterklärung', erfuellt: false }],
});

test('Absender wird in Adresse und Name zerlegt', () => {
  assert.deepEqual(absender(mail.from), { email: 'jan@example.org', person: { vorname: 'Jan', nachname: 'Muster' } });
});

test('ohne Stichwort wird Ollama nicht gefragt', async () => {
  const frage = async () => assert.fail('darf nicht aufgerufen werden');
  assert.equal((await erkenne({}, { mail: { ...mail, text: 'Frohes Fest' } }, { frage })).frage, false);
});

test('Statusfrage liefert Personen, sonst nichts', async () => {
  const ja = await erkenne({}, { mail }, antworte('{"statusfrage": true, "personen": [{"vorname": "Kim", "nachname": "Muster"}]}'));
  assert.equal(ja.frage, true);
  assert.deepEqual(ja.personen.map((p) => p.vorname), ['Kim', 'Jan']);
  for (const antwort of ['{"statusfrage": false}', 'kein JSON', '{"statusfrage": "true"}']) {
    assert.equal((await erkenne({}, { mail }, antworte(antwort))).frage, false, antwort);
  }
});

test('nur passende E-Mail-Adressen kommen in den Entwurf', () => {
  const nurName = aufbereiten({ anfrage: { personen: [] }, ergebnis: { ok: true, geprueft: 1, treffer: [treffer('name')] } });
  assert.equal(nurName.ergaenzen, false);
  assert.equal(nurName.abschnitt, '');
  assert.match(nurName.notizHtml, /ACHTUNG/);
  const sicher = aufbereiten({ anfrage: { personen: [] }, ergebnis: { ok: true, geprueft: 1, treffer: [treffer('email')] } });
  assert.equal(sicher.ergaenzen, true);
  assert.match(sicher.abschnitt, /Noch offene Voraussetzungen: Selbsterklärung/);
  assert.match(sicher.notizHtml, /Kurs &lt;A&gt;/);
  assert.equal(aufbereiten({ anfrage: { personen: [] }, ergebnis: { ok: false, errorCode: 'TIMEOUT' } }).ergaenzen, false);
});

test('ein bearbeiteter Entwurf wird nicht überschrieben', () => {
  const draft = { shared_draft_id: 5, assets: { TicketSharedDraftZoom: { 5: { new_article: { body: '<p>Hallo</p>' } } } } };
  assert.ok(unveraendert(draft, '<p>Hallo </p>'));
  assert.equal(unveraendert(draft, '<p>Anders</p>'), null);
  assert.equal(unveraendert({}, '<p>Hallo</p>'), null);
  assert.match(neuerEntwurf({ antwort: 'Neu [KURSLINK: x]', entwurfHtml: '<p>Alt</p>', abschnitt: 'Stand' }), /^<p>Alt<\/p>/);
  assert.match(neuerEntwurf({ antwort: 'Neu', entwurfHtml: '<p>Alt</p>', abschnitt: 'Stand' }), /^<p>Neu<\/p>.*Stand/);
});

test('Ticket-Workflow stößt die ISC-Auskunft ohne Warten an und nutzt nur lesende Ziele', () => {
  const lies = (name) => require(`../../workflows/${name}.json`);
  const haupt = lies('zammad-tickets-verarbeiten');
  const unter = lies('zammad-isc-auskunft');
  const start = haupt.nodes.find((n) => n.name === 'ISC-Auskunft anstoßen');
  assert.equal(start.parameters.workflowId.value, unter.id);
  assert.equal(start.parameters.options.waitForSubWorkflow, false);
  assert.equal(start.onError, 'continueRegularOutput');
  assert.equal(unter.active, false);
  const schalter = unter.nodes.find((n) => n.name === 'Konfiguration').parameters.assignments.assignments[0];
  assert.equal(schalter.value, false);
  for (const node of unter.nodes) assert.ok(unter.connections[node.name] || node.name === 'Shared Draft ersetzen', node.name);
});

test('typische Formulierungen aus den Tickets passieren den Stichwortfilter', async () => {
  for (const text of ['Ich habe alles hochgeladen', 'Ist das Geld angekommen?', 'Ist die Zahlung eingegangen?', 'Ich habe noch keine Zusage', 'Bin ich registriert?']) {
    const ergebnis = await erkenne({}, { mail: { ...mail, subject: 'Frage', text } }, antworte('{"statusfrage": true}'));
    assert.equal(ergebnis.frage, true, text);
  }
});

test('fehlende Angaben werden benannt statt geraten', () => {
  const offen = { ...treffer('name'), rechnung: null, bezahlt: null, voraussetzungen: null };
  const mit = aufbereiten({ anfrage: { personen: [] }, ergebnis: { ok: true, geprueft: 1, treffer: [offen] } });
  assert.doesNotMatch(mit.notizHtml, /Rechnung erstellt|Zahlung eingegangen/);
  assert.match(mit.notizHtml, /Voraussetzungen: nicht lesbar/);
  assert.match(mit.notizHtml, /Teilnehmerseite war nicht lesbar/);
  const ohne = aufbereiten({ anfrage: { personen: [] }, ergebnis: { ok: true, geprueft: 1, unvollstaendig: true, treffer: [] } });
  assert.match(ohne.notizHtml, /Bitte im ISC nachsehen/);
});
