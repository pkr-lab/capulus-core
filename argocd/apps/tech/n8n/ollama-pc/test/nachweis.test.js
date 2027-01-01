'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WORKFLOW = path.join(__dirname, '..', '..', 'workflows', 'nachweise-erkennen.json');
const workflow = JSON.parse(fs.readFileSync(WORKFLOW, 'utf8'));
const nodes = Object.fromEntries(workflow.nodes.map((n) => [n.name, n]));
const AsyncFunction = (async () => {}).constructor;

async function run(name, { input = [], refs = {}, buffer = Buffer.from('bild'), laden = require } = {}) {
  const $ = (ref) => {
    if (!(ref in refs)) throw new Error(`Node "${ref}" ist im Test nicht belegt`);
    return { first: () => refs[ref][0], all: () => refs[ref] };
  };
  const $input = { first: () => input[0], all: () => input };
  const fn = new AsyncFunction('$', '$input', 'require', nodes[name].parameters.jsCode);
  return fn.call({ helpers: { getBinaryDataBuffer: async () => buffer } }, $, $input, laden);
}

const mail = (subject, from, fileName) => ({
  json: { subject, from },
  binary: fileName ? { attachment_0: { fileName, mimeType: 'application/octet-stream' } } : undefined,
});

const aufteilen = (mails) => run('Anhänge aufteilen', { refs: { 'Nachweis-Mail empfangen': mails } });

const MODULE = Array.from({ length: 11 }, (_, i) => 'Modul ' + String.fromCharCode(65 + i));
const aufteilenRef = { 'Anhänge aufteilen': [{ json: { cfg: { module: MODULE } } }] };
const dok = { json: { cfg: { modell: 'm', ollamaUrl: 'http://pc', module: MODULE }, seminar: '2027-0018', datei: 'Muster_Erika_EH.pdf', art: 'pdf' } };

const auswerten = async (antwort, datei = dok.json.datei) => {
  const [ergebnis] = await run('Auswerten', {
    refs: { 'Aktuelle Datei': [{ json: { ...dok.json, datei } }], 'Anfrage bauen': [{ json: { lesbar: true } }] },
    input: [{ json: antwort }],
  });
  return ergebnis.json;
};

const gelesen = (abweichend = {}) => ({
  message: {
    content: JSON.stringify({
      art: 'erste_hilfe',
      titel: 'Erste-Hilfe-Ausbildung',
      vorname: 'Erika',
      nachname: 'Muster',
      geburtsdatum: '2000-01-01',
      ausgestellt_am: '2026-01-20',
      aussteller: 'DRK',
      ...abweichend,
    }),
  },
});

test('nur Mails vom erwarteten Absender mit passendem Betreff', async () => {
  const ergebnis = await aufteilen([
    mail('Nachweis | 2027-0018 | a.pdf', 'Peter <peter.kretzer@dlrg.org>', 'a.pdf'),
    mail('Nachweis | 2027-0018 | b.pdf', 'peter.kretzer@dlrg.org <fremd@example.org>', 'b.pdf'),
    mail('Re: Nachweis', 'peter.kretzer@dlrg.org', 'c.pdf'),
  ]);
  assert.deepEqual(ergebnis.map((e) => [e.json.seminar, e.json.datei, e.json.art]), [['2027-0018', 'a.pdf', 'pdf']]);
});

test('Dateiarten und fehlender Anhang', async () => {
  const ergebnis = await aufteilen(
    ['x.HEIC', 'x.docx', undefined].map((datei) => mail('Nachweis | ohne | x', 'peter.kretzer@dlrg.org', datei)),
  );
  assert.deepEqual(ergebnis.map((e) => e.json.art), ['bild', 'unbekannt', 'fehlt']);
  assert.equal(ergebnis[0].json.seminar, 'ohne Seminarnummer');
});

const anfrage = async (art, text, bilder, fehler = '') => {
  const [ergebnis] = await run('Anfrage bauen', {
    refs: { 'Aktuelle Datei': [{ json: { ...dok.json, art } }], 'Bilder vorbereiten': [{ json: { bilder, fehler } }] },
    input: [{ json: { text } }],
  });
  return ergebnis.json;
};

test('PDF mit Text wird als Text gelesen', async () => {
  const ergebnis = await anfrage('pdf', 'Erste-Hilfe-Ausbildung '.repeat(3), ['c2VpdGU=']);
  assert.equal(ergebnis.ausBild, false);
  assert.equal(ergebnis.body.messages[1].images, undefined);
});

test('gescanntes PDF geht als Bild an das Modell', async () => {
  const ergebnis = await anfrage('pdf', ' ', ['c2VpdGU=']);
  assert.equal(ergebnis.ausBild, true);
  assert.deepEqual(ergebnis.body.messages[1].images, ['c2VpdGU=']);
});

test('gescheiterte Umwandlung geht nicht an das Modell', async () => {
  const ergebnis = await anfrage('bild', '', [], 'kaputt');
  assert.deepEqual(ergebnis, { lesbar: false, problem: 'kaputt' });
});

const umwandeln = async (datei, execFile) => {
  const fs = require('node:fs');
  let ordner;
  const laden = (name) => {
    if (name === 'child_process') return { execFile };
    return { ...fs, mkdtempSync: (praefix) => (ordner = fs.mkdtempSync(praefix)) };
  };
  const [ergebnis] = await run('Bilder vorbereiten', { input: [{ json: { art: 'bild', datei }, binary: {} }], laden });
  return { ...ergebnis.json, rest: fs.existsSync(ordner) };
};

test('HEIC wird umgewandelt und die Zwischendateien werden gelöscht', async () => {
  const ergebnis = await umwandeln('Foto.HEIC', (programm, argumente, optionen, fertig) => {
    assert.equal(programm, 'vipsthumbnail');
    assert.match(argumente[0], /\/eingabe\.heic$/);
    fs.writeFileSync(argumente[0].replace('eingabe.heic', 'seite.jpg'), 'jpg');
    fertig(null);
  });
  assert.deepEqual(ergebnis.bilder, [Buffer.from('jpg').toString('base64')]);
  assert.equal(ergebnis.rest, false);
});

test('auch nach einem Fehler bleiben keine Dateien liegen', async () => {
  const ergebnis = await umwandeln('Foto.heic', (programm, argumente, optionen, fertig) => fertig(new Error('defekt')));
  assert.match(ergebnis.fehler, /nicht umgewandelt/);
  assert.equal(ergebnis.rest, false);
});

test('lesbarer Nachweis ohne Hinweise', async () => {
  const ergebnis = await auswerten(gelesen());
  assert.equal(ergebnis.art, 'Erste Hilfe');
  assert.match(ergebnis.stand, /^vom 20\.01\.2026, \d+ Monate alt$/);
  assert.deepEqual(ergebnis.hinweise, []);
});

test('fremder Name, kaputtes Datum und Links werden gemeldet oder entfernt', async () => {
  const ergebnis = await auswerten(gelesen({ titel: '[Klick](https://example.org/x)', ausgestellt_am: '2026-02-30' }), 'scan.pdf');
  assert.equal(ergebnis.titel, 'Klick');
  assert.deepEqual(ergebnis.hinweise, ['Nachname steht nicht im Dateinamen', 'Ausstellungsdatum nicht lesbar']);
});

test('Modellfehler wird als Prüffall gemeldet', async () => {
  const ergebnis = await auswerten({ error: 'timeout' });
  assert.equal(ergebnis.ok, false);
});

test('Meldung gruppiert nach Seminar und zählt Prüffälle', async () => {
  const eintrag = (seminar, hinweise) => ({ json: { seminar, datei: 'd.pdf', ok: false, hinweise } });
  const [ergebnis] = await run('Meldung bauen', { input: [eintrag('2027-CK02', []), eintrag('2027-0018', ['unklar'])] });
  assert.equal(ergebnis.json.titel, 'Neue Nachweise: 2, davon 1 zu prüfen');
  assert.match(ergebnis.json.text, /Bitte selbst prüfen[\s\S]*2027-0018[\s\S]*unklar[\s\S]*Automatisch erkannt[\s\S]*2027-CK02/);
});

test('aus Bildern gelesene Angaben sind immer zu vergleichen', async () => {
  const [ergebnis] = await run('Auswerten', {
    refs: { 'Aktuelle Datei': [dok], 'Anfrage bauen': [{ json: { lesbar: true, ausBild: true } }] },
    input: [{ json: gelesen() }],
  });
  assert.deepEqual(ergebnis.json.hinweise, ['aus einem Bild gelesen, Angaben mit dem Original vergleichen']);
});

test('nur verarbeitete Mails werden sofort gelöscht', async () => {
  const eintrag = (uid) => ({ json: { uid } });
  const ergebnis = await run('Verarbeitete Mails', { refs: { 'Anhänge aufteilen': [eintrag(4), eintrag(4), eintrag(9)] } });
  assert.deepEqual(ergebnis.map((e) => e.json.uid), ['4', '9']);
});

test('Crashkurs: Vollständigkeit je Person', async () => {
  const datei = (typ, titel, alter = 3) => ({ json: { seminar: '2027-0018', person: 'Erika Muster', datei: titel, typ, titel, alter, ok: false, hinweise: [] } });
  const theorie = MODULE.map((m) => ({ json: { ...datei('dlrg_elearning', m).json, modul: m } }));
  const meldung = async (input) => (await run('Meldung bauen', { input, refs: aufteilenRef }))[0].json;

  const komplett = await meldung([...theorie, datei('erste_hilfe', 'EH'), datei('selbsterklaerung', 'SE')]);
  assert.match(komplett.text, /Erika Muster · 2027-0018 · alle Nachweise erkannt/);
  assert.match(komplett.text, /Bitte selbst prüfen[\s\S]*unterschrieben\?[\s\S]*Automatisch erkannt/);

  const lueckig = await meldung([...theorie.slice(1), theorie[1], datei('erste_hilfe', 'EH', 30)]);
  assert.match(lueckig.titel, /1 unvollständig/);
  assert.match(lueckig.text, /Es fehlt:\*\* Online-Theorie 10 von 11 \(es fehlen: Modul A\)[\s\S]*Es fehlt:\*\* Erste Hilfe \(höchstens 2 Jahre alt\)[\s\S]*Es fehlt:\*\* Selbsterklärung/);
});

test('Ordner mit ISC-Seminarnummer wird erkannt', async () => {
  const [ergebnis] = await aufteilen([mail('Nachweis | 2026-0004 | Erika Muster', 'peter.kretzer@dlrg.org', 'Erika_Muster_Zertifikat (1).pdf')]);
  assert.equal(ergebnis.json.seminar, '2026-0004');
  assert.equal(ergebnis.json.person, 'Erika Muster');
});

test('Kursnummern aus den Ordnernamen 2027 werden erkannt', async () => {
  const ergebnis = await aufteilen(['2027-CK01', '2027-CK-Uni'].map((nr) => mail('Nachweis | ' + nr + ' | Erika Muster', 'peter.kretzer@dlrg.org', 'a.pdf')));
  assert.deepEqual(ergebnis.map((e) => e.json.seminar), ['2027-CK01', '2027-CK-Uni']);
});

test('nur sichere Nachweise gehen an den Nachweis-Bot', async () => {
  const datei = (typ, extra = {}) => ({ json: { seminar: '2027-CK01', person: 'Erika Muster', datei: typ, typ, titel: typ, alter: 3, datum: '2026-01-20', ok: true, hinweise: [], ...extra } });
  const [ergebnis] = await run('Meldung bauen', {
    refs: aufteilenRef,
    input: [datei('erste_hilfe'), datei('erste_hilfe', { datum: '2026-05-01', hinweise: ['Nachname steht nicht im Dateinamen'] }), datei('selbsterklaerung', { hinweise: ['Ausstellungsdatum nicht lesbar'], datum: null })],
  });
  assert.deepEqual(ergebnis.json.anmeldungen, [{ seminar: '2027-CK01', vorname: 'Erika', nachname: 'Muster', elearning: 0, ersteHilfeDatum: '2026-01-20', gesundheit: true }]);
});

test('Probelauf wird in der Meldung als solcher ausgewiesen', async () => {
  const meldung = { 'Meldung bauen': [{ json: { titel: 'Neue Nachweise: 1', text: 'x\n\n## ✅ Automatisch erkannt', anmeldungen: [{}] } }] };
  const ergaenzen = async (antwort) => (await run('Meldung ergänzen', { refs: meldung, input: [{ json: antwort }] }))[0].json;
  const voraussetzungen = [{ aktion: 'wuerde_markieren', text: 'Erste Hilfe', grund: 'ok' }, { aktion: 'nicht_erkannt', text: 'Theorie', grund: '3 von 11' }];
  const dry = await ergaenzen({ ok: true, modus: 'dry', ergebnisse: [{ person: 'Erika Muster', seminar: '2027-CK01', status: 'geprueft', voraussetzungen }] });
  assert.match(dry.titel, /ISC-Probelauf/);
  assert.match(dry.text, /- \[ \] NICHT erkannt: Theorie \(3 von 11\)[\s\S]*Automatisch erkannt[\s\S]*nichts geändert[\s\S]*würde markiert: Erste Hilfe/);
  assert.match((await ergaenzen({ error: 'ECONNREFUSED' })).text, /Nachweis-Bot nicht erreichbar/);
});

test('KeyFile.json wird nicht als Nachweis gelesen', async () => {
  const anhang = (fileName) => ({ fileName, mimeType: 'application/octet-stream' });
  const mail = {
    json: { subject: 'Nachweis | 2027-CK01 | Erika Muster', from: 'peter.kretzer@dlrg.org', attributes: { uid: 7 } },
    binary: { attachment_0: anhang('Erika_Muster_EH.pdf'), attachment_1: anhang('KeyFile.json') },
  };
  const ergebnis = await aufteilen([mail]);
  assert.deepEqual(ergebnis.map((e) => e.json.datei), ['Erika_Muster_EH.pdf']);
});

test('Modul „Basismaßnahmen Erste Hilfe“ zählt als Online-Theorie, nicht als Erste Hilfe', async () => {
  const [aufteilung] = await aufteilen([mail('Nachweis | 2027-CK01 | Erika Muster', 'peter.kretzer@dlrg.org', 'a.pdf')]);
  const cfg = aufteilung.json.cfg;
  assert.equal(cfg.module.length, 11);
  const text = 'Erika Muster hat am E-Learning-Kurs\nTheorie Rettungsschwimmen\nBasismaßnahmen Erste Hilfe\nfür DRSA Silber\nteilgenommen.\nFolgende Inhalte wurden vermittelt: Gefahren im Eis';
  const aktuell = { json: { cfg, art: 'pdf', datei: 'Erika_Muster_Zertifikat-5.pdf', seminar: '2027-CK01' } };
  const [anfrage] = await run('Anfrage bauen', { refs: { 'Aktuelle Datei': [aktuell], 'Bilder vorbereiten': [{ json: {} }] }, input: [{ json: { text } }] });
  assert.equal(anfrage.json.modul, 'Basismaßnahmen Erste Hilfe');
  const antwort = { message: { content: JSON.stringify({ art: 'erste_hilfe', titel: 'Theorie Rettungsschwimmen', vorname: 'Erika', nachname: 'Muster', ausgestellt_am: '2026-12-15' }) } };
  const [ergebnis] = await run('Auswerten', { refs: { 'Aktuelle Datei': [aktuell], 'Anfrage bauen': [anfrage] }, input: [{ json: antwort }] });
  assert.equal(ergebnis.json.typ, 'dlrg_elearning');
  assert.equal(ergebnis.json.titel, 'Basismaßnahmen Erste Hilfe');
});

test('Meldung erreicht Teams: Publish sendet dorthin nur bei eingeschaltetem mail', () => {
  const werte = Object.fromEntries(nodes['Meldung vorbereiten'].parameters.assignments.assignments.map((a) => [a.name, a.value]));
  assert.equal(werte.teamsChat, 'seminare');
  assert.equal(werte.mail, 'true');
});

test('alle drei AV309-Varianten zählen als dasselbe Modul, aus Text und aus Bild', async () => {
  const [aufteilung] = await aufteilen([mail('Nachweis | 2027-CK01 | Erika Muster', 'peter.kretzer@dlrg.org', 'a.pdf')]);
  const cfg = aufteilung.json.cfg;
  const varianten = [
    'Basismaßnahmen Erste Hilfe für Junior Retter (AV309 Modul 1)',
    'Basismaßnahmen Erste Hilfe für DRSA Bronze (AV309 Modul 1 und 2)',
    'Basismaßnahmen Erste Hilfe\nAV309 – DRSA Silber & Gold',
    'AV309 – DRSA Bronze',
  ];
  const erkennen = async (text, bilder, titel, art) => {
    const aktuell = { json: { cfg, art: bilder.length ? 'bild' : 'pdf', datei: 'Erika_Muster_Zertifikat.pdf', seminar: '2027-CK01' } };
    const [anfrage] = await run('Anfrage bauen', { refs: { 'Aktuelle Datei': [aktuell], 'Bilder vorbereiten': [{ json: { bilder } }] }, input: [{ json: { text } }] });
    const antwort = { message: { content: JSON.stringify({ art, titel, vorname: 'Erika', nachname: 'Muster', ausgestellt_am: '2026-12-15' }) } };
    const [ergebnis] = await run('Auswerten', { refs: { 'Aktuelle Datei': [aktuell], 'Anfrage bauen': [anfrage] }, input: [{ json: antwort }] });
    return [ergebnis.json.typ, ergebnis.json.modul];
  };
  const erwartet = ['dlrg_elearning', 'Basismaßnahmen Erste Hilfe'];
  for (const titel of varianten) {
    assert.deepEqual(await erkennen('Erika Muster hat am E-Learning-Kurs\n' + titel + '\nteilgenommen.', [], 'Theorie', 'erste_hilfe'), erwartet, titel);
    for (const art of ['erste_hilfe', 'dlrg_elearning', 'sonstiges']) {
      assert.deepEqual(await erkennen('', ['Ymls'], titel, art), erwartet, titel + ' als ' + art);
    }
  }
  assert.deepEqual(await erkennen('', ['Ymls'], 'Erste-Hilfe-Ausbildung', 'erste_hilfe'), ['erste_hilfe', '']);
});
