'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const VERZEICHNIS = path.join(__dirname, '..', '..', 'workflows');

function nodesAus(datei) {
  const workflow = JSON.parse(fs.readFileSync(path.join(VERZEICHNIS, datei), 'utf8'));
  return Object.fromEntries(workflow.nodes.map((n) => [n.name, n]));
}

const watchdog = nodesAus('workflow-watchdog.json');
const handler = nodesAus('publish-fehler-handler.json');

const MINUTE = 60 * 1000;
const T0 = Date.UTC(2026, 11, 11, 0, 52);
const WATCHDOG_ID = 'watchdog';
const HANDLER_ID = 'handler';

const DateTime = {
  fromMillis: (ms) => ({ setZone: () => ({ toFormat: () => new Date(ms).toISOString().slice(11, 16) }) }),
};

function ausfuehren(knoten, jetzt, umgebung) {
  const namen = Object.keys(umgebung);
  const echt = Date.now;
  Date.now = () => jetzt;
  try {
    return new Function(...namen, knoten.parameters.jsCode)(...namen.map((n) => umgebung[n]));
  } finally {
    Date.now = echt;
  }
}

function procDateien(startzeit) {
  return {
    readFileSync(datei) {
      if (datei === '/proc/1/stat') return `1 (tini) S 0 1 1 0 -1 4194560 1 0 0 0 0 0 0 0 20 0 1 0 ${startzeit} 1000 10`;
      if (datei === '/proc/sys/kernel/random/boot_id') return 'boot-a\n';
      throw new Error('nicht vorhanden: ' + datei);
    },
  };
}

function workflow(id, name, { aktiv = true, imap = false } = {}) {
  const nodes = [{ name: 'Start', type: imap ? 'n8n-nodes-base.emailReadImap' : 'n8n-nodes-base.scheduleTrigger' }];
  return {
    id,
    name,
    active: aktiv,
    isArchived: false,
    versionId: 'entwurf-' + id,
    activeVersionId: aktiv ? 'live-' + id : null,
    activeVersion: aktiv ? { versionId: 'live-' + id, nodes } : null,
    nodes,
    settings: { errorWorkflow: HANDLER_ID },
    staticData: null,
  };
}

function liste(ausfaelle = {}, weitere = []) {
  const fehlerHandler = { ...workflow(HANDLER_ID, 'Publish: Fehler-Handler'), staticData: { global: { triggerAusfaelle: ausfaelle } } };
  return [workflow(WATCHDOG_ID, 'Workflow-Watchdog'), fehlerHandler, ...weitere];
}

function abweichungen(daten, speicher, jetzt, dateien = procDateien(100)) {
  return ausfuehren(watchdog['Abweichungen finden'], jetzt, {
    $input: { first: () => ({ json: { data: daten } }) },
    $getWorkflowStaticData: () => speicher,
    $workflow: { id: WATCHDOG_ID },
    require: (modul) => {
      if (modul === 'fs') return dateien;
      throw new Error('Modul im Test nicht belegt: ' + modul);
    },
  }).map((i) => i.json);
}

function meldung(ziele, statuscodes, speicher, jetzt) {
  return ausfuehren(watchdog['Meldung bauen'], jetzt, {
    $: () => ({ all: () => ziele.map((json) => ({ json })) }),
    $input: { all: () => statuscodes.map((statusCode) => ({ json: { statusCode, body: statusCode >= 400 ? { message: 'abgelehnt' } : {} } })) },
    $getWorkflowStaticData: () => speicher,
    DateTime,
  });
}

function fehlerHandler(eingabe, speicher, jetzt) {
  return ausfuehren(handler['Meldung bauen'], jetzt, {
    $input: { first: () => ({ json: eingabe }) },
    $getWorkflowStaticData: () => speicher,
  });
}

const triggerFehler = {
  trigger: {
    error: {
      message: 'The trigger node "E-Mail empfangen" failed at runtime and was deactivated',
      name: 'WorkflowActivationError',
      cause: { name: 'NodeOperationError', message: 'IMAP connection closed unexpectedly' },
    },
    mode: 'trigger',
  },
  workflow: { id: 'insta', name: 'Instagram-Post per Mail' },
};

const ohneNeustart = () => ({ start: 'boot-a:100' });

test('Fehler-Handler: Trigger-Ausfall nennt Fehler und Ursache und wird fuer den Watchdog vermerkt', () => {
  const speicher = {};
  const [{ json }] = fehlerHandler(triggerFehler, speicher, T0);
  assert.equal(json.titel, 'Trigger ausgefallen: Instagram-Post per Mail');
  assert.match(json.text, /^Fehler: The trigger node "E-Mail empfangen" failed at runtime/);
  assert.match(json.text, /Ursache: IMAP connection closed unexpectedly/);
  assert.doesNotMatch(json.text, /unbekannt/);
  assert.deepEqual(speicher.triggerAusfaelle, { insta: { name: 'Instagram-Post per Mail', zeit: T0 } });
});

test('Fehler-Handler: Laufzeitfehler bleiben wie bisher und erzeugen keinen Trigger-Ausfall', () => {
  const speicher = {};
  const eingabe = {
    execution: { lastNodeExecuted: 'Kanaele laden', error: { message: 'DNS kaputt', cause: { message: 'DNS kaputt' } }, url: 'https://n8n/x/1' },
    workflow: { id: 'am', name: 'Alertmanager -> Mattermost' },
  };
  const [{ json }] = fehlerHandler(eingabe, speicher, T0);
  assert.equal(json.titel, 'Workflow fehlgeschlagen: Alertmanager -> Mattermost');
  assert.equal(json.text, 'Node: Kanaele laden\nFehler: DNS kaputt\nLauf: https://n8n/x/1');
  assert.equal(speicher.triggerAusfaelle, undefined);
});

test('Fehler-Handler: auch eine unterdrueckte Meldung vermerkt den neuen Ausfall', () => {
  const speicher = {};
  fehlerHandler(triggerFehler, speicher, T0);
  assert.deepEqual(fehlerHandler(triggerFehler, speicher, T0 + 3 * MINUTE), []);
  assert.equal(speicher.triggerAusfaelle.insta.zeit, T0 + 3 * MINUTE);
});

test('Fehler-Handler: alte Ausfaelle anderer Workflows werden nach 7 Tagen entfernt', () => {
  const speicher = { triggerAusfaelle: { alt: { name: 'Alt', zeit: T0 - 8 * 24 * 60 * MINUTE } } };
  fehlerHandler(triggerFehler, speicher, T0);
  assert.deepEqual(Object.keys(speicher.triggerAusfaelle), ['insta']);
});

test('Watchdog: nach Trigger-Ausfall wird die live geschaltete Version veroeffentlicht, nicht der Entwurf', () => {
  const daten = liste({ insta: { name: 'Instagram-Post per Mail', zeit: T0 } }, [workflow('insta', 'Instagram-Post per Mail', { imap: true })]);
  const ziele = abweichungen(daten, ohneNeustart(), T0 + 3 * MINUTE);
  assert.deepEqual(ziele, [
    { id: 'insta', name: 'Instagram-Post per Mail', art: 'trigger', versionId: 'live-insta', erster: true, seit: T0, bis: T0 + 12 * 60 * MINUTE },
  ]);
});

test('Watchdog: Takt nach Trigger-Ausfall (2 Minuten Wartezeit, dann alle 10 Minuten, nach einer Stunde stuendlich, Ende nach 12 Stunden)', () => {
  const daten = liste({ insta: { name: 'Instagram-Post per Mail', zeit: T0 } }, [workflow('insta', 'Instagram-Post per Mail', { imap: true })]);
  const speicher = ohneNeustart();
  const versuche = [];
  for (let minute = 0; minute <= 13 * 60; minute += 5) {
    if (abweichungen(daten, speicher, T0 + minute * MINUTE).length) versuche.push(minute);
  }
  assert.deepEqual(versuche.slice(0, 6), [5, 15, 25, 35, 45, 55]);
  assert.deepEqual(versuche.slice(6, 8), [115, 175]);
  assert.ok(versuche.every((minute) => minute < 12 * 60), String(versuche));
  assert.equal(versuche.length, 17);
});

test('Watchdog: ein neuer Ausfall startet den Takt neu und meldet sich wieder als erster Versuch', () => {
  const workflows = [workflow('insta', 'Instagram-Post per Mail', { imap: true })];
  const speicher = ohneNeustart();
  abweichungen(liste({ insta: { zeit: T0 } }, workflows), speicher, T0 + 5 * MINUTE);
  const ziele = abweichungen(liste({ insta: { zeit: T0 + 7 * MINUTE } }, workflows), speicher, T0 + 10 * MINUTE);
  assert.equal(ziele.length, 1);
  assert.equal(ziele[0].erster, true);
});

test('Watchdog: nach einem Neustart von n8n nur Workflows mit aktivem IMAP-Trigger, 30 Minuten lang', () => {
  const weitere = [
    workflow('imap', 'Mail-Workflow', { imap: true }),
    workflow('plan', 'Zeitplan-Workflow'),
    workflow('aus', 'Unveroeffentlicht', { aktiv: false, imap: true }),
  ];
  const speicher = { start: 'boot-a:100' };
  assert.deepEqual(abweichungen(liste({}, weitere), speicher, T0, procDateien(200)), []);
  assert.equal(speicher.start, 'boot-a:200');
  assert.equal(speicher.neustart, T0);
  const versuche = [];
  for (let minute = 5; minute <= 60; minute += 5) {
    for (const ziel of abweichungen(liste({}, weitere), speicher, T0 + minute * MINUTE, procDateien(200))) {
      versuche.push([minute, ziel.id, ziel.art]);
    }
  }
  assert.deepEqual(versuche, [[5, 'imap', 'neustart'], [15, 'imap', 'neustart'], [25, 'imap', 'neustart']]);
});

test('Watchdog: ohne lesbares /proc entsteht kein Neustart-Fall', () => {
  const speicher = {};
  const kaputt = { readFileSync: () => { throw new Error('verboten'); } };
  const daten = liste({}, [workflow('imap', 'Mail-Workflow', { imap: true })]);
  abweichungen(daten, speicher, T0, kaputt);
  assert.deepEqual(abweichungen(daten, speicher, T0 + 5 * MINUTE, kaputt), []);
  assert.equal(speicher.neustart, undefined);
});

test('Watchdog: deaktivierter IMAP-Trigger zaehlt nach einem Neustart nicht', () => {
  const w = workflow('imap', 'Mail-Workflow', { imap: true });
  w.activeVersion.nodes = [{ name: 'Start', type: 'n8n-nodes-base.emailReadImap', disabled: true }];
  const speicher = {};
  abweichungen(liste({}, [w]), speicher, T0);
  assert.deepEqual(abweichungen(liste({}, [w]), speicher, T0 + 5 * MINUTE), []);
});

test('Watchdog: unveroeffentlichter Workflow wird mit der zuletzt live geschalteten Version wieder veroeffentlicht', () => {
  const speicher = ohneNeustart();
  abweichungen(liste({}, [workflow('x', 'Zeitplan-Workflow')]), speicher, T0);
  const ziele = abweichungen(liste({}, [workflow('x', 'Zeitplan-Workflow', { aktiv: false })]), speicher, T0 + 5 * MINUTE);
  assert.deepEqual(ziele, [{ id: 'x', name: 'Zeitplan-Workflow', art: 'unveroeffentlicht', versionId: 'live-x' }]);
});

test('Watchdog: alter Speicher ohne Versionen veroeffentlicht wie bisher ohne versionId', () => {
  const speicher = { ...ohneNeustart(), aktiv: ['x'] };
  const ziele = abweichungen(liste({}, [workflow('x', 'Zeitplan-Workflow', { aktiv: false })]), speicher, T0);
  assert.equal(ziele[0].versionId, null);
});

test('Watchdog: Body des Veroeffentlichen-Aufrufs enthaelt nur die versionId', () => {
  const ausdruck = watchdog['Wieder veroeffentlichen'].parameters.jsonBody.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '');
  const body = (json) => new Function('$json', 'return ' + ausdruck)(json);
  assert.equal(body({ versionId: 'live-x' }), '{"versionId":"live-x"}');
  assert.equal(body({ versionId: null }), '{}');
  assert.match(watchdog['Wieder veroeffentlichen'].parameters.url, /\/publish$/);
});

test('Watchdog-Meldung: nur der erste Versuch nach Trigger-Ausfall meldet sich, Neustart-Versuche bleiben still', () => {
  const ziel = { id: 'insta', name: 'Instagram-Post per Mail', art: 'trigger', seit: T0, bis: T0 + 12 * 60 * MINUTE };
  const [{ json }] = meldung([{ ...ziel, erster: true }], [200], {}, T0);
  assert.equal(json.fehler, false);
  assert.equal(json.titel, 'Workflow nach Trigger-Ausfall neu veroeffentlicht');
  assert.match(json.text, /Trigger seit 00:52 ausgefallen, neu veroeffentlicht \(Wiederholung bis 12:52\): Instagram-Post per Mail/);
  assert.deepEqual(meldung([{ ...ziel, erster: false }], [200], {}, T0), []);
  assert.deepEqual(meldung([{ ...ziel, art: 'neustart', erster: true }], [200], {}, T0), []);
});

test('Watchdog-Meldung: Ablehnung wird gemeldet, dann 6 Stunden gesperrt', () => {
  const speicher = {};
  const ziel = { id: 'x', name: 'Mail-Workflow', art: 'neustart', erster: true };
  const [{ json }] = meldung([ziel], [400], speicher, T0);
  assert.equal(json.fehler, true);
  assert.equal(json.titel, 'Workflow konnte nicht veroeffentlicht werden');
  assert.equal(json.text, 'NICHT veroeffentlichbar (HTTP 400 - abgelehnt): Mail-Workflow');
  assert.deepEqual(meldung([ziel], [400], speicher, T0 + 60 * MINUTE), []);
  assert.equal(meldung([ziel], [400], speicher, T0 + 7 * 60 * MINUTE).length, 1);
});

test('Watchdog-Meldung: wieder veroeffentlicht wie bisher', () => {
  const [{ json }] = meldung([{ id: 'x', name: 'Zeitplan-Workflow', art: 'unveroeffentlicht' }], [200], {}, T0);
  assert.equal(json.titel, 'Workflow war unveroeffentlicht');
  assert.equal(json.text, 'Wieder veroeffentlicht: Zeitplan-Workflow');
});
