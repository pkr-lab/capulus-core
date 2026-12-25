'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const VERZEICHNIS = path.join(__dirname, '..', '..', 'workflows');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function laden(datei) {
  return JSON.parse(fs.readFileSync(path.join(VERZEICHNIS, datei), 'utf8'));
}

const workflow = laden('mail-router.json');
const knoten = Object.fromEntries(workflow.nodes.map((n) => [n.name, n]));

const TOKEN = 'test-token-0123456789';
const HASH = crypto.createHash('sha256').update(TOKEN).digest('hex');
const ABSENDER = 'peter.kretzer@dlrg.org';
const JETZT = '2026-12-23T10:00:00.000Z';
const AUTH_OK = ['mx1; dkim=pass header.d=dlrg.org; spf=pass smtp.mailfrom=peter.kretzer@dlrg.org', 'mx.microsoft.com 1; dkim=none (message not signed) header.d=none;dmarc=none action=none header.from=dlrg.org;'];

function umgebung(ergebnisse, extra = {}) {
  return {
    $: (name) => {
      const eintrag = ergebnisse[name];
      return {
        first: () => eintrag.items[0],
        all: () => eintrag.items,
        isExecuted: eintrag.isExecuted !== false,
      };
    },
    $input: { all: () => extra.eingabe || [], first: () => (extra.eingabe || [])[0] },
    $getWorkflowStaticData: () => extra.statisch || {},
    require,
  };
}

async function ausfuehren(name, ergebnisse, extra = {}) {
  const env = umgebung(ergebnisse, extra);
  const hilfen = { getBinaryDataBuffer: async (index, feld) => extra.puffer[index][feld] };
  const funktion = new AsyncFunction('$', '$input', '$getWorkflowStaticData', 'require', knoten[name].parameters.jsCode);
  return funktion.call({ helpers: hilfen }, env.$, env.$input, env.$getWorkflowStaticData, env.require);
}

async function konfiguration(aenderung = {}) {
  const ergebnis = await ausfuehren('Konfiguration', {});
  const cfg = { ...ergebnis[0].json, tokenHash: HASH, ...aenderung };
  if (aenderung.regeln) cfg.regeln = aenderung.regeln;
  return cfg;
}

function key(ort, token = TOKEN) {
  return { name: 'KeyFile.json', inhalt: { ort, token } };
}

function mail({ von = ABSENDER, anzeigename = 'Peter Kretzer', betreff = 'Ohne Kennzeichen', datum = JETZT, anhaenge = [], text = '', headers = {}, flags = [], uid = 1 }) {
  return {
    uid,
    flags,
    envelope: { from: [{ name: anzeigename, address: von }], subject: betreff, date: datum },
    attachmentsInfo: anhaenge.map((a, i) => ({ partId: String(i + 2), filename: a.name, type: 'application/json', size: 10 })),
    textContent: text,
    headers: { 'authentication-results': AUTH_OK, ...headers },
    _anhaenge: anhaenge,
  };
}

async function router(mails, cfgAenderung = {}) {
  const cfg = await konfiguration(cfgAenderung);
  const basis = { Konfiguration: { items: [{ json: cfg }] } };
  const liste = mails.map((m) => {
    const { _anhaenge, ...rest } = m;
    return { json: rest };
  });
  const vor = await ausfuehren('Vorpruefen', basis, { eingabe: liste });
  const mitJson = vor.map((v, i) => ({ v, quelle: mails.filter((m) => m.uid === v.json.uid)[0] })).filter((x) => x.v.json.partIds !== '');
  const geladen = mitJson.map((x) => ({
    json: {
      attachments: x.quelle._anhaenge.map((a, i) => ({ partId: String(i + 2), binaryFieldName: 'attachment_' + i, filename: a.name })),
    },
  }));
  const puffer = mitJson.map((x) =>
    Object.fromEntries(
      x.quelle._anhaenge.map((a, i) => [
        'attachment_' + i,
        Buffer.from(typeof a.roh === 'string' ? a.roh : JSON.stringify(a.inhalt), 'utf8'),
      ]),
    ),
  );
  const ergebnisse = {
    ...basis,
    Vorpruefen: { items: vor },
    'Anhaenge laden': { items: geladen, isExecuted: geladen.length > 0 },
  };
  const entscheidung = await ausfuehren('Entscheiden', ergebnisse, { puffer });
  return { cfg, vor, entscheidung: entscheidung.map((e) => e.json) };
}

async function einzeln(m, cfgAenderung) {
  const r = await router([m], cfgAenderung);
  assert.equal(r.entscheidung.length, 1, 'genau eine Entscheidung erwartet');
  return r.entscheidung[0];
}

async function mitAktiven(m) {
  const cfg = await konfiguration();
  const regeln = JSON.parse(JSON.stringify(cfg.regeln));
  for (const r of Object.values(regeln)) r.aktiv = true;
  return einzeln(m, { regeln });
}

test('Workflow: Trigger bei neuer Mail, Fehler-Workflow und Speicherregeln', () => {
  assert.equal(workflow.name, 'Mail-Router: Posteingang verteilen');
  assert.equal(workflow.active, false);
  assert.equal(workflow.settings.errorWorkflow, 'Vqt2w9o5XRVvs9LY');
  assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
  const trigger = knoten['Neue Mail im Posteingang'];
  assert.equal(trigger.type, 'n8n-nodes-base.emailReadImap');
  assert.equal(trigger.parameters.mailbox, 'INBOX');
  assert.equal(trigger.parameters.postProcessAction, 'nothing');
  assert.equal(trigger.parameters.options.customEmailConfig, '["UNSEEN"]');
  assert.equal(trigger.credentials.imap.name, 'Netcup Automation');
  const ziele = new Set(Object.values(workflow.connections).flatMap((v) => v.main.flat().map((x) => x.node)));
  assert.deepEqual(workflow.nodes.filter((n) => !ziele.has(n.name)).map((n) => n.name), ['Neue Mail im Posteingang']);
  const liste = knoten['Ungelesene Mails'].parameters;
  assert.equal(liste.mailboxPath.value, 'INBOX');
  assert.equal(liste.emailFlags.seen, false);
  assert.equal(knoten['Ungelesene Mails'].credentials.imap.name, 'Netcup Automation');
  assert.equal(knoten.Verschieben.credentials.imap.name, 'Netcup Automation');
});

test('Konfiguration: Testmodus aus, Startdatum gesetzt, kein Klartext-Token', async () => {
  const cfg = (await ausfuehren('Konfiguration', {}))[0].json;
  assert.equal(cfg.testmodus, false);
  assert.equal(cfg.authPruefen, true);
  assert.equal(cfg.authDomain, 'dlrg.org');
  assert.equal(cfg.erlaubterAbsender, ABSENDER);
  assert.ok(Number.isFinite(new Date(cfg.startdatum).getTime()));
  assert.match(cfg.tokenHash, /^[0-9a-f]{64}$/);
  assert.equal(cfg.regeln.newperson.aktiv, false);
  assert.equal(cfg.regeln.newuebertrag.aktiv, false);
  const text = fs.readFileSync(path.join(VERZEICHNIS, 'mail-router.json'), 'utf8');
  assert.doesNotMatch(text, /"token"\s*:\s*"[A-Za-z0-9]{40,}"/);
});

test('Konfiguration: Zielordner passen zu den Triggern der Ziel-Workflows', async () => {
  const cfg = (await ausfuehren('Konfiguration', {}))[0].json;
  const trigger = {
    homepage: ['isc-news-veroeffentlichen.json'],
    instagram: ['instagram-post-per-mail.json'],
    matter: ['dlrg-ipad-nachricht-zu-mattermost.json'],
    task: ['task-formular-zu-mattermost-karte.json'],
    ipads: ['mdm-auftrag-per-mail.json'],
    newperson: ['isc-manager-bot-personen-anlegen.json'],
    newuebertrag: ['isc-manager-bot-sync.json'],
    whatsapp: ['email-to-whatsapp-kanal.json'],
  };
  for (const [regel, dateien] of Object.entries(trigger)) {
    for (const datei of dateien) {
      const ordner = laden(datei).nodes
        .filter((n) => n.type === 'n8n-nodes-base.emailReadImap')
        .map((n) => n.parameters.mailbox.toLowerCase());
      assert.ok(ordner.includes(cfg.regeln[regel].ordner.toLowerCase()), regel + ' -> ' + datei);
    }
  }
});

const MARKER = [
  ['HOMEPAGE1002011 News', 'ISC-NEWS', 'homepage'],
  ['INSTAGRAM1002011 Beitrag', 'Instagram', 'instagram'],
  ['1002011MATTERNEWS iPads', 'matter', 'matter'],
  ['1002011TaskCreation neu', 'task', 'task'],
  ['ipad1002011 Auftrag', 'Ausbildung-Ipads', 'ipads'],
];

for (const [betreff, ordner, ort] of MARKER) {
  test('Betreff-Kennzeichen: ' + betreff + ' -> ' + ordner, async () => {
    const e = await einzeln(mail({ betreff, anhaenge: [key(ort)] }));
    assert.equal(e.aktion, 'verschieben', e.grund);
    assert.equal(e.ziel, ordner);
  });
}

test('Betreff-Kennzeichen: Gross- und Kleinschreibung egal', async () => {
  const e = await einzeln(mail({ betreff: 'homepage1002011', anhaenge: [key('homepage')] }));
  assert.equal(e.ziel, 'ISC-NEWS');
});

test('Betreff 1002011 allein ist kein Kennzeichen', async () => {
  const e = await einzeln(mail({ betreff: '1002011 irgendwas', anhaenge: [key('whatsapp')] }));
  assert.equal(e.ziel, 'WhatsApp-Kanal');
});

test('Kennzeichen hat Vorrang vor JSON-Inhalt', async () => {
  const e = await einzeln(
    mail({ betreff: 'INSTAGRAM1002011', anhaenge: [key('instagram'), { name: 'daten.json', inhalt: { titel: 'x' } }] }),
  );
  assert.equal(e.ziel, 'Instagram');
});

test('JSON-Regel: ipadAuswahl und nachricht -> matter', async () => {
  const e = await einzeln(mail({ anhaenge: [key('matter'), { name: 'form.json', inhalt: { ipadAuswahl: 'Alle iPads', nachricht: 'Hallo' } }] }));
  assert.equal(e.ziel, 'matter');
  assert.equal(e.regel, 'matter');
});

test('JSON-Regel: titel -> task', async () => {
  const e = await einzeln(mail({ anhaenge: [key('task'), { name: 'form.json', inhalt: { titel: 'Aufgabe' } }] }));
  assert.equal(e.ziel, 'task');
});

test('JSON-Regel: ipads -> Ausbildung-Ipads', async () => {
  const e = await einzeln(mail({ anhaenge: [key('ipads'), { name: 'auftrag.json', inhalt: { ipads: 'alle', push: 'x' } }] }));
  assert.equal(e.ziel, 'Ausbildung-Ipads');
});

test('JSON-Regel: ipadAuswahl ohne nachricht trifft matter nicht', async () => {
  const e = await einzeln(mail({ anhaenge: [key('matter'), { name: 'form.json', inhalt: { ipadAuswahl: 'Alle iPads' } }] }));
  assert.equal(e.aktion, 'unklar');
});

test('JSON-Regel: Personenliste als Array -> NewPerson (Regel deaktiviert: Unklar)', async () => {
  const m = mail({ anhaenge: [key('newperson'), { name: 'p.json', inhalt: [{ vorname: 'A', nachname: 'B', geburtsdatum: '2000-01-01' }] }] });
  const aus = await einzeln(m);
  assert.equal(aus.aktion, 'unklar');
  assert.match(aus.grund, /deaktiviert/);
  const an = await mitAktiven(m);
  assert.equal(an.ziel, 'NewPerson');
});

test('JSON-Regel: Feld personen -> NewPerson', async () => {
  const e = await mitAktiven(
    mail({ anhaenge: [key('newperson'), { name: 'p.json', inhalt: { personen: [{ vorname: 'A', nachname: 'B', geburtsdatum: '2000-01-01' }] } }] }),
  );
  assert.equal(e.ziel, 'NewPerson');
});

test('JSON-Regel: Person ohne Geburtsdatum ist nicht NewPerson', async () => {
  const e = await mitAktiven(
    mail({ anhaenge: [key('newperson'), { name: 'p.json', inhalt: [{ vorname: 'A', nachname: 'B' }] }] }),
  );
  assert.equal(e.aktion, 'unklar');
  assert.equal(e.ziel, 'Unklar');
});

test('Mailtext-JSON mit vorname und nachname -> NewUebertrag (deaktiviert: Unklar)', async () => {
  const m = mail({ text: '{"vorname":"A","nachname":"B"}', anhaenge: [key('newuebertrag')] });
  const aus = await einzeln(m);
  assert.equal(aus.aktion, 'unklar');
  assert.match(aus.grund, /deaktiviert/);
  const an = await mitAktiven(m);
  assert.equal(an.ziel, 'NewUebertrag');
});

test('WhatsApp: Mail ohne JSON-Anhang', async () => {
  const e = await einzeln(mail({ betreff: 'Neuigkeiten vom Wochenende', anhaenge: [key('whatsapp')] }));
  assert.equal(e.aktion, 'verschieben');
  assert.equal(e.ziel, 'WhatsApp-Kanal');
});

for (const betreff of ['AW: Frage', 'RE: Frage', 're: Frage', 'Automatische Antwort: abwesend']) {
  test('WhatsApp-Ausnahme: Betreff ' + betreff, async () => {
    const e = await einzeln(mail({ betreff, anhaenge: [key('whatsapp')] }));
    assert.equal(e.aktion, 'unklar');
    assert.equal(e.ziel, 'Unklar');
  });
}

test('WhatsApp-Ausnahme: Auto-Submitted ungleich no', async () => {
  const e = await einzeln(mail({ anhaenge: [key('whatsapp')], headers: { 'auto-submitted': 'auto-replied' } }));
  assert.equal(e.aktion, 'unklar');
});

test('WhatsApp: Auto-Submitted no ist erlaubt', async () => {
  const e = await einzeln(mail({ anhaenge: [key('whatsapp')], headers: { 'auto-submitted': 'no' } }));
  assert.equal(e.ziel, 'WhatsApp-Kanal');
});

test('JSON-Anhang ohne passende Regel -> Unklar, nicht WhatsApp', async () => {
  const e = await einzeln(mail({ anhaenge: [key('whatsapp'), { name: 'x.json', inhalt: { irgendwas: 1 } }] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /keine Regel/);
});

test('Kaputtes JSON -> Unklar', async () => {
  const e = await einzeln(mail({ anhaenge: [key('matter'), { name: 'x.json', roh: '{kaputt' }] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /nicht lesbar/);
});

test('Fremder Absender bleibt unberuehrt', async () => {
  const r = await router([mail({ von: 'jemand@example.com', anhaenge: [key('whatsapp')] })]);
  assert.equal(r.vor.length, 0);
  assert.equal(r.entscheidung.length, 0);
});

for (const adresse of [
  'peter.kretzer@dlrg.org.evil.de',
  'xpeter.kretzer@dlrg.org',
  'peter.kretzer@dlrg.org.example.com',
  'peter.kretzer@dlrg.de',
  'peter.kretzer@evil.de',
]) {
  test('Aehnliche Adresse wird nicht angefasst: ' + adresse, async () => {
    const r = await router([mail({ von: adresse, anhaenge: [key('whatsapp')] })]);
    assert.equal(r.entscheidung.length, 0);
  });
}

test('Anzeigename mit der erlaubten Adresse taeuscht nicht', async () => {
  const r = await router([mail({ von: 'jemand@example.com', anzeigename: ABSENDER, anhaenge: [key('whatsapp')] })]);
  assert.equal(r.entscheidung.length, 0);
});

test('Mehrere Absender im From werden nicht angefasst', async () => {
  const m = mail({ anhaenge: [key('whatsapp')] });
  m.envelope.from.push({ name: 'x', address: 'x@example.com' });
  const r = await router([m]);
  assert.equal(r.entscheidung.length, 0);
});

test('Grossgeschriebene Adresse desselben Absenders wird akzeptiert', async () => {
  const e = await einzeln(mail({ von: 'Peter.Kretzer@DLRG.org', anhaenge: [key('whatsapp')] }));
  assert.equal(e.aktion, 'verschieben');
});

test('Altes Datum vor STARTDATUM wird nicht angefasst', async () => {
  const r = await router([mail({ datum: '2026-12-21T22:59:00.000Z', anhaenge: [key('whatsapp')] })]);
  assert.equal(r.entscheidung.length, 0);
});

test('Datum ohne Wert oder ungueltig wird nicht angefasst', async () => {
  const r = await router([mail({ datum: 'kein datum', anhaenge: [key('whatsapp')] })]);
  assert.equal(r.entscheidung.length, 0);
});

test('Bereits gelesene Mail wird nicht angefasst', async () => {
  const r = await router([mail({ flags: ['\\Seen'], anhaenge: [key('whatsapp')] })]);
  assert.equal(r.entscheidung.length, 0);
});

test('KeyFile fehlt -> Unklar', async () => {
  const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /fehlt/);
});

test('KeyFile mit falschem Token -> Unklar', async () => {
  const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [key('homepage', 'falsch')] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /Token/);
});

test('KeyFile ohne Token oder ort -> Unklar', async () => {
  for (const inhalt of [{ ort: 'homepage' }, { token: TOKEN }, [], 'text', { ort: '', token: TOKEN }]) {
    const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [{ name: 'KeyFile.json', inhalt }] }));
    assert.equal(e.aktion, 'unklar');
  }
});

test('KeyFile mit falschem Ort -> Unklar', async () => {
  const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [key('instagram')] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /passt nicht/);
});

test('KeyFile doppelt -> Unklar', async () => {
  const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [key('homepage'), key('homepage')] }));
  assert.equal(e.aktion, 'unklar');
  assert.match(e.grund, /mehrfach/);
});

test('KeyFile-Dateiname mit Variante (1) wird erkannt', async () => {
  const e = await einzeln(
    mail({ betreff: 'HOMEPAGE1002011', anhaenge: [{ name: 'KeyFile (1).json', inhalt: { ort: 'homepage', token: TOKEN } }] }),
  );
  assert.equal(e.ziel, 'ISC-NEWS');
});

test('KeyFile.json zaehlt nicht als Daten-JSON fuer Regel 8', async () => {
  const e = await einzeln(mail({ anhaenge: [key('whatsapp')] }));
  assert.equal(e.regel, 'whatsapp');
});

test('KeyFile mit Ort in anderer Schreibweise und Leerzeichen', async () => {
  const e = await einzeln(mail({ anhaenge: [{ name: 'KeyFile.json', inhalt: { ort: ' WhatsApp ', token: TOKEN } }] }));
  assert.equal(e.ziel, 'WhatsApp-Kanal');
});

async function mitAuth(auth, aenderung = {}) {
  const headers = auth === undefined ? { 'authentication-results': undefined } : { 'authentication-results': auth };
  return einzeln(mail({ anhaenge: [key('whatsapp')], headers }), aenderung);
}

test('Authentication-Results: dkim=pass fuer dlrg.org im obersten Eintrag genuegt, dmarc=none stoert nicht', async () => {
  assert.equal((await mitAuth(AUTH_OK)).aktion, 'verschieben');
  assert.equal((await mitAuth('mx1; dkim=pass header.d=dlrg.org; spf=pass')).aktion, 'verschieben');
});

test('Authentication-Results: fehlender Header, dkim fail oder none -> Unklar', async () => {
  for (const auth of [undefined, 'mx1; dkim=fail header.d=dlrg.org', 'mx1; dkim=none; spf=pass', ['mx1; spf=pass smtp.mailfrom=peter.kretzer@dlrg.org']]) {
    const e = await mitAuth(auth);
    assert.equal(e.aktion, 'unklar');
    assert.match(e.grund, /dkim=pass/);
  }
});

test('Authentication-Results: dkim fuer fremde oder aehnliche Domain -> Unklar', async () => {
  for (const auth of ['mx1; dkim=pass header.d=example.com', 'mx1; dkim=pass header.d=dlrg.org.evil.de', 'mx1; dkim=pass header.d=evil-dlrg.org', 'mx1; dkim=pass header.d=sub.dlrg.org']) {
    assert.equal((await mitAuth(auth)).aktion, 'unklar', auth);
  }
});

test('Authentication-Results: gefaelschter Eintrag unterhalb des obersten zaehlt nicht', async () => {
  const e = await mitAuth(['mx1; dkim=none; spf=fail', 'faked; dkim=pass header.d=dlrg.org']);
  assert.equal(e.aktion, 'unklar');
});

test('Authentication-Results: mit authPruefen=false nicht verlangt', async () => {
  const e = await mitAuth(undefined, { authPruefen: false });
  assert.equal(e.aktion, 'verschieben');
});

test('KeyFile.json als Base64-Text wird gelesen', async () => {
  const roh = Buffer.from(JSON.stringify({ ort: 'whatsapp', token: TOKEN })).toString('base64');
  const e = await einzeln(mail({ anhaenge: [{ name: 'KeyFile.json', roh }] }));
  assert.equal(e.aktion, 'verschieben', e.grund);
  assert.equal(e.ziel, 'WhatsApp-Kanal');
});

test('Daten-JSON als Base64-Text wird gelesen', async () => {
  const roh = Buffer.from(JSON.stringify({ titel: 'Aufgabe' })).toString('base64');
  const e = await einzeln(mail({ anhaenge: [key('task'), { name: 'form.json', roh }] }));
  assert.equal(e.ziel, 'task');
});

test('Base64-Text ohne gueltiges JSON -> Unklar', async () => {
  const e = await einzeln(mail({ betreff: 'HOMEPAGE1002011', anhaenge: [key('homepage'), { name: 'x.json', roh: Buffer.from('kein json').toString('base64') }] }));
  assert.equal(e.aktion, 'unklar');
});

test('Mehrere Mails in einem Lauf werden einzeln entschieden', async () => {
  const r = await router([
    mail({ uid: 1, betreff: 'HOMEPAGE1002011', anhaenge: [key('homepage')] }),
    mail({ uid: 2, von: 'fremd@example.com', anhaenge: [key('whatsapp')] }),
    mail({ uid: 3, betreff: 'Hallo', anhaenge: [key('whatsapp')] }),
    mail({ uid: 4, betreff: 'ipad1002011', anhaenge: [key('ipads'), { name: 'a.json', inhalt: { ipads: 'alle' } }] }),
  ]);
  assert.deepEqual(r.entscheidung.map((e) => [e.uid, e.ziel]), [[1, 'ISC-NEWS'], [3, 'WhatsApp-Kanal'], [4, 'Ausbildung-Ipads']]);
});

test('Testmodus: Meldung nur einmal je UID', async () => {
  const cfg = await konfiguration();
  const statisch = {};
  const eingabe = [{ json: { uid: 7, betreff: 'x', absender: ABSENDER, aktion: 'verschieben', ziel: 'matter', regel: 'matter', grund: '' } }];
  const ergebnisse = { Konfiguration: { items: [{ json: cfg }] } };
  const erste = await ausfuehren('Test melden', ergebnisse, { eingabe, statisch });
  const zweite = await ausfuehren('Test melden', ergebnisse, { eingabe, statisch });
  assert.equal(erste.length, 1);
  assert.match(erste[0].json.text, /wuerde nach matter verschoben/);
  assert.equal(zweite.length, 0);
});

test('Unklar melden: nur fuer Unklar-Mails, ohne Token im Text', async () => {
  const cfg = await konfiguration();
  const entscheidungen = [
    { json: { uid: 1, betreff: 'a', absender: ABSENDER, aktion: 'verschieben', ziel: 'matter', regel: 'matter', grund: '' } },
    { json: { uid: 2, betreff: 'b', absender: ABSENDER, aktion: 'unklar', ziel: 'Unklar', regel: 'unklar', grund: 'Token in KeyFile.json ungueltig' } },
  ];
  const ergebnisse = { Konfiguration: { items: [{ json: cfg }] }, Entscheiden: { items: entscheidungen } };
  const aus = await ausfuehren('Unklar melden', ergebnisse, { eingabe: [{ json: {} }, { json: {} }] });
  assert.equal(aus.length, 1);
  assert.equal(aus[0].json.prioritaet, 'high');
  assert.match(aus[0].json.text, /Token in KeyFile.json ungueltig/);
  assert.doesNotMatch(JSON.stringify(aus), new RegExp(TOKEN));
});

test('Verschieben liest Ziel und UID je Mail', () => {
  const p = knoten.Verschieben.parameters;
  assert.equal(p.operation, 'moveEmail');
  assert.equal(p.sourceMailbox.value, 'INBOX');
  assert.equal(p.destinationMailbox.value, '={{ $json.ziel }}');
  assert.equal(p.emailUid, '={{ $json.uid }}');
});

test('Code-Nodes enthalten keine Kommentare', () => {
  for (const n of workflow.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    assert.doesNotMatch(n.parameters.jsCode, /^\s*\/\//m, n.name);
    assert.doesNotMatch(n.parameters.jsCode, /\/\*/, n.name);
  }
});

test('Nachweis-Mail geht nach Nachweise und nie in den WhatsApp-Kanal', async () => {
  const betreff = 'Nachweis | 2027-CK01 | Erika Muster';
  const richtig = await einzeln(mail({ betreff, anhaenge: [key('nachweise')] }));
  assert.equal(richtig.ziel, 'Nachweise');
  const falsch = await einzeln(mail({ betreff, anhaenge: [key('whatsapp')] }));
  assert.equal(falsch.ziel, 'Unklar');
});
