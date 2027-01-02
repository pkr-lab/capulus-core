'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { loadPromptFiles, buildMessages, cleanReply, stripClosing, ensureThanks } = require('../lib/prompt');
const { loadConfig } = require('../lib/config');
const { OllamaPcError } = require('../lib/errors');
const { testConfig } = require('./helpers');

const budget = { numCtx: 4096, responseReserveTokens: 512, charsPerToken: 3 };
const prompts = { system: 'SYSTEM', warnings: [] };

function knowledgeDir(profiles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wissen-'));
  for (const [profile, files] of Object.entries(profiles)) {
    fs.mkdirSync(path.join(dir, profile));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, profile, name), text);
  }
  return dir;
}

function history(count, size) {
  return Array.from({ length: count }, (_, i) => ({ from: `a${i}`, date: `2026-01-${String(i + 1).padStart(2, '0')}`, text: `Mail ${i} ${'x'.repeat(size)}` }));
}

test('Verlauf bleibt chronologisch und die zu beantwortende Mail steht zuletzt', () => {
  const built = buildMessages(prompts, { context: 'Notiz', history: history(3, 10), mail: { text: 'Frage?' } }, budget);
  const user = built.messages[1].content;
  assert.equal(built.omitted, 0);
  assert.ok(user.indexOf('Zusatzkontext') < user.indexOf('E-Mail-Verlauf'));
  assert.ok(user.indexOf('E-Mail-Verlauf') < user.indexOf('Zu beantwortende E-Mail'));
  assert.ok(user.indexOf('Mail 0') < user.indexOf('Mail 2'));
  assert.ok(user.trim().endsWith('ohne Betreffzeile und ohne Erklärungen.'));
});

test('die Nutzer-Nachricht nennt das heutige Datum (Europe/Berlin)', () => {
  const built = buildMessages(prompts, { mail: { text: 'Frage?' } }, { ...budget, now: new Date('2026-11-04T09:00:00Z') });
  const user = built.messages[1].content;
  assert.ok(user.startsWith('## Heutiges Datum\n\nMittwoch, 04.11.2026'));
  assert.ok(user.indexOf('Heutiges Datum') < user.indexOf('Zu beantwortende E-Mail'));
});

test('zu langer Verlauf wird von den ältesten Mails her gekürzt und gemeldet', () => {
  const built = buildMessages(prompts, { history: history(20, 600), mail: { text: 'Frage?' } }, budget);
  const user = built.messages[1].content;
  assert.ok(built.omitted > 0);
  assert.ok(built.keptHistory > 0);
  assert.ok(user.includes('Mail 19'));
  assert.ok(!user.includes('Mail 0 '));
  assert.ok(user.includes(`${built.omitted} ältere E-Mail(s) wurden aus Platzgründen weggelassen`));
  assert.ok(built.warnings.some((w) => w.includes('gekürzt')));
  assert.ok(built.estimatedTokens <= budget.numCtx - budget.responseReserveTokens);
});

test('zu große Pflichtteile führen zu einem Fehler statt stillem Abschneiden', () => {
  const huge = { text: 'y'.repeat(20000) };
  assert.throws(
    () => buildMessages(prompts, { history: [], mail: huge }, budget),
    (err) => err instanceof OllamaPcError && err.code === 'PROMPT_TOO_LARGE',
  );
});

test('ungültige Eingaben werden abgelehnt', () => {
  assert.throws(() => buildMessages(prompts, { mail: { text: '  ' } }, budget), { code: 'INVALID_INPUT' });
  assert.throws(() => buildMessages(prompts, { history: 'x', mail: { text: 'a' } }, budget), { code: 'INVALID_INPUT' });
});

test('Prompt-Dateien: Beispiele fließen in den Systemprompt, Platzhalter nicht', () => {
  const ok = loadPromptFiles(testConfig());
  assert.ok(ok.system.includes('## Beispiel-Antworten'));
  assert.deepEqual(ok.warnings, []);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompts-'));
  fs.mkdirSync(path.join(dir, 'dlrg'));
  fs.writeFileSync(path.join(dir, 'dlrg', 'email_system.md'), 'Du schreibst für [PLATZHALTER: Name].');
  fs.writeFileSync(path.join(dir, 'dlrg', 'email_examples.md'), '### Beispiel 1\n\n[PLATZHALTER: Mail]');
  const placeholders = loadPromptFiles(loadConfig({ OLLAMA_URL: 'http://x:1', OLLAMA_PROMPTS_DIR: dir, OLLAMA_KNOWLEDGE_DIR: '/nonexistent' }));
  fs.rmSync(dir, { recursive: true });
  assert.ok(!placeholders.system.includes('## Beispiel-Antworten'));
  assert.equal(placeholders.warnings.length, 2);
});

test('fehlender Systemprompt ist ein Fehler', () => {
  assert.throws(() => loadPromptFiles(testConfig({ systemPromptFile: '/nonexistent/system.md' })), { code: 'SYSTEM_PROMPT_MISSING' });
});

test('cleanReply entfernt eine führende Betreffzeile', () => {
  assert.equal(cleanReply('Betreff: Re: Test\n\nHallo Welt'), 'Hallo Welt');
  assert.equal(cleanReply('  Hallo Welt \n'), 'Hallo Welt');
  assert.equal(cleanReply('Betreff: nur eine Zeile'), 'Betreff: nur eine Zeile');
});

test('Firmenwissen steht als <firmenwissen> zwischen Systemprompt und Beispielen im System-Teil, nicht im Verlauf', () => {
  const prompts = loadPromptFiles(testConfig());
  const system = prompts.system;
  assert.ok(system.includes('<firmenwissen>'));
  assert.ok(system.includes('### Datei: alle/testwissen.md'));
  assert.ok(system.includes('montags bis freitags'));
  assert.ok(system.indexOf('Du schreibst Antworten.') < system.indexOf('<firmenwissen>'));
  assert.ok(system.trim().endsWith('</firmenwissen>'));
  assert.deepEqual(prompts.knowledge.files, ['alle/testwissen.md']);
  const built = buildMessages(prompts, { history: history(2, 10), mail: { text: 'Frage?' } }, budget);
  assert.ok(!built.messages[1].content.includes('firmenwissen'));
});

test('Firmenwissen: alle .md-Dateien sortiert, Platzhalterzeilen entfallen mit Warnung', () => {
  const dir = knowledgeDir({ alle: {} });
  fs.writeFileSync(path.join(dir, 'alle', 'b.md'), '## B\n\nPreis: 10 Euro\nLink: [PLATZHALTER: URL]\n');
  fs.writeFileSync(path.join(dir, 'alle', 'a.md'), '## A\n\nKontakt: info@example.org\n');
  fs.writeFileSync(path.join(dir, 'alle', 'notiz.txt'), 'wird ignoriert');
  fs.writeFileSync(path.join(dir, 'alle', 'leer.md'), '[PLATZHALTER: alles]\n');
  const prompts = loadPromptFiles(testConfig({ knowledgeDir: dir }));
  assert.deepEqual(prompts.knowledge.files, ['alle/a.md', 'alle/b.md']);
  assert.ok(prompts.system.indexOf('### Datei: alle/a.md') < prompts.system.indexOf('### Datei: alle/b.md'));
  assert.ok(prompts.system.includes('Preis: 10 Euro'));
  assert.ok(!prompts.system.includes('PLATZHALTER'));
  assert.ok(!prompts.system.includes('wird ignoriert'));
  assert.ok(prompts.warnings.some((w) => w.includes('alle/b.md') && w.includes('1 Zeile')));
});

test('Firmenwissen wird bei jedem Aufruf neu gelesen', () => {
  const dir = knowledgeDir({ alle: {} });
  const file = path.join(dir, 'alle', 'firma.md');
  fs.writeFileSync(file, 'Preis: 10 Euro\n');
  const config = testConfig({ knowledgeDir: dir });
  assert.ok(loadPromptFiles(config).system.includes('Preis: 10 Euro'));
  fs.writeFileSync(file, 'Preis: 12 Euro\n');
  const second = loadPromptFiles(config).system;
  assert.ok(second.includes('Preis: 12 Euro'));
  assert.ok(!second.includes('Preis: 10 Euro'));
});

test('Firmenwissen: Größe wird gemeldet und ab 40 Prozent von num_ctx gewarnt', () => {
  const dir = knowledgeDir({ alle: {} });
  fs.writeFileSync(path.join(dir, 'alle', 'gross.md'), 'x'.repeat(24000));
  const warn = loadPromptFiles(testConfig({ knowledgeDir: dir }));
  assert.ok(warn.knowledge.ratio > 0.4);
  assert.ok(warn.warnings.some((w) => w.includes('Firmenwissen belegt') && w.includes('RAG')));

  fs.writeFileSync(path.join(dir, 'alle', 'gross.md'), 'x'.repeat(3000));
  const ok = loadPromptFiles(testConfig({ knowledgeDir: dir }));
  assert.ok(ok.knowledge.ratio < 0.4);
  assert.ok(!ok.warnings.some((w) => w.includes('Firmenwissen belegt')));
});

test('fehlender Wissensordner ist kein Fehler', () => {
  const prompts = loadPromptFiles(testConfig({ knowledgeDir: '/nonexistent/knowledge' }));
  assert.deepEqual(prompts.knowledge.files, []);
  assert.ok(!prompts.system.includes('firmenwissen'));
});

test('stripClosing entfernt eine vom Modell geschriebene Grußformel', () => {
  assert.equal(stripClosing('Hallo!\n\nText.'), 'Hallo!\n\nText.');
  assert.equal(stripClosing('Hallo!\n\nText.\n\nViele Grüße\nMax'), 'Hallo!\n\nText.');
  assert.equal(stripClosing('Hallo!\n\nMit freundlichen Grüßen,\n\nDLRG OG'), 'Hallo!');
  assert.equal(stripClosing('Viele Grüße an alle Kinder sind schön.'), 'Viele Grüße an alle Kinder sind schön.');
});

test('Wissensprofil: Gruppe "alle" plus gewähltes Profil, andere Profile bleiben draußen', () => {
  const dir = knowledgeDir({
    alle: { '00_regeln.md': 'Gemeinsame Regeln' },
    ausbildung: { '02_kurse.md': 'Kurszeiten Dienstag' },
    psg: { '10_hilfe.md': 'Hilfe bei Gewalt' },
  });
  const config = testConfig({ knowledgeDir: dir });

  const ausbildung = loadPromptFiles(config, { profile: 'ausbildung' });
  assert.deepEqual(ausbildung.knowledge.files, ['alle/00_regeln.md', 'ausbildung/02_kurse.md']);
  assert.ok(ausbildung.system.includes('Kurszeiten Dienstag'));
  assert.ok(!ausbildung.system.includes('Hilfe bei Gewalt'));

  const psg = loadPromptFiles(config, { profile: 'psg' });
  assert.deepEqual(psg.knowledge.files, ['alle/00_regeln.md', 'psg/10_hilfe.md']);
  assert.ok(!psg.system.includes('Kurszeiten Dienstag'));
});

test('Wissensprofil: ohne Profil oder mit "alle" gilt nur das gemeinsame Wissen', () => {
  const dir = knowledgeDir({ alle: { 'a.md': 'Gemeinsam' }, ausbildung: { 'b.md': 'Nur Ausbildung' } });
  const config = testConfig({ knowledgeDir: dir });
  assert.deepEqual(loadPromptFiles(config).knowledge.files, ['alle/a.md']);
  assert.deepEqual(loadPromptFiles(config, { profile: '' }).knowledge.files, ['alle/a.md']);
  assert.deepEqual(loadPromptFiles(config, { profile: 'alle' }).knowledge.files, ['alle/a.md']);
});

test('Wissensprofil: unbekanntes oder ungültiges Profil ist ein Fehler', () => {
  const dir = knowledgeDir({ alle: { 'a.md': 'Gemeinsam' }, ausbildung: { 'b.md': 'Nur Ausbildung' } });
  const config = testConfig({ knowledgeDir: dir });
  assert.throws(() => loadPromptFiles(config, { profile: 'persoenlich' }), { code: 'UNKNOWN_PROFILE', message: /ausbildung/ });
  assert.throws(() => loadPromptFiles(config, { profile: '../etc' }), { code: 'INVALID_INPUT' });
  assert.throws(() => loadPromptFiles(config, { profile: 42 }), { code: 'INVALID_INPUT' });
});

test('Wissensprofil: Größenwarnung zählt nur das gewählte Profil', () => {
  const dir = knowledgeDir({ alle: { 'a.md': 'klein' }, ausbildung: { 'gross.md': 'x'.repeat(24000) }, psg: { 'p.md': 'klein' } });
  const config = testConfig({ knowledgeDir: dir });
  assert.ok(loadPromptFiles(config, { profile: 'ausbildung' }).knowledge.ratio > 0.4);
  assert.ok(loadPromptFiles(config, { profile: 'psg' }).knowledge.ratio < 0.4);
});

test('Wissen: Stellen, an denen ein Link ausgegeben werden muss, nennen die URL statt eines Dateinamens', () => {
  const root = path.join(__dirname, '..');
  const lesen = (datei) => fs.readFileSync(path.join(root, datei), 'utf8');
  const bedingungen = 'https://andernach.dlrg.de/kurse-und-sicherheit/anmeldung/teilnahmebedingungen/';
  assert.ok(lesen('knowledge/dlrg/ausbildung/12_absage_krankheit_umbuchung.md').includes(`verlinken (${bedingungen})`));
  assert.match(lesen('knowledge/dlrg/ausbildung/11_erwachsenenschwimmkurs.md'), /andernach\.dlrg\.de\/kurse-und-sicherheit\/anmeldung\/teilnahmebedingungen\//);
  assert.ok(!/verlinken \(`\d{2}_/.test(lesen('knowledge/dlrg/alle/00_hinweise_fuer_die_ki.md')));
  for (const prompt of ['prompts/dlrg/email_system.md', 'prompts/dlrg/instagram_system.md']) {
    assert.match(lesen(prompt), /## Keine Dateinamen/);
  }
});

test('ensureThanks setzt nach der Anrede einen kleingeschriebenen Dank-Satz ein, wenn er fehlt', () => {
  assert.equal(ensureThanks('Guten Tag,\nWir prüfen Ihre Unterlagen.'), 'Guten Tag,\n\nvielen Dank für Ihre Nachricht.\n\nWir prüfen Ihre Unterlagen.');
  assert.equal(ensureThanks('Hallo Max,\n\nDu musst nichts schicken.'), 'Hallo Max,\n\nvielen Dank für deine Nachricht.\n\nDu musst nichts schicken.');
  assert.equal(ensureThanks('Hallo!\n\nHier ist der Link.'), 'Hallo!\n\nVielen Dank für Ihre Nachricht.\n\nHier ist der Link.');
});

test('ensureThanks lässt interne Hinweise oben stehen', () => {
  assert.equal(
    ensureThanks('[INTERN: Status prüfen]\nGuten Tag Lena Fischer,\n\nBitte registrieren Sie sich.'),
    '[INTERN: Status prüfen]\nGuten Tag Lena Fischer,\n\nvielen Dank für Ihre Nachricht.\n\nBitte registrieren Sie sich.',
  );
});

test('ensureThanks übernimmt einen vorhandenen Dank-Satz, schreibt ihn nach dem Komma klein und setzt Leerzeilen', () => {
  assert.equal(ensureThanks('Guten Tag Lena Fischer,\nVielen Dank für Ihre Anfrage.\nDen Link finden Sie hier:'), 'Guten Tag Lena Fischer,\n\nvielen Dank für Ihre Anfrage.\n\nDen Link finden Sie hier:');
  assert.equal(ensureThanks('Guten Tag,\n\nDanke für Ihre Mail, wir melden uns.'), 'Guten Tag,\n\ndanke für Ihre Mail, wir melden uns.');
  const fertig = 'Guten Tag,\n\nvielen Dank für Ihre Nachricht.\n\nText.';
  assert.equal(ensureThanks(fertig), fertig);
});

test('ensureThanks fasst Antworten ohne erkennbare Anrede nicht an', () => {
  assert.equal(ensureThanks('Hallo Max, Du kannst das.'), 'Hallo Max, Du kannst das.');
  assert.equal(ensureThanks('Guten Tag,'), 'Guten Tag,');
});

test('buildMessages: Anhänge stehen bei Mail und Verlauf', () => {
  const { messages } = buildMessages(
    { system: 's', warnings: [] },
    { mail: { from: 'a', text: 'anbei', attachments: ['Attest.pdf'] }, history: [{ from: 'b', text: 'hier', attachments: ['Plan.pdf'] }] },
    { numCtx: 16384, responseReserveTokens: 2048, charsPerToken: 3 },
  );
  assert.match(messages[1].content, /Anhänge: Attest\.pdf/);
  assert.match(messages[1].content, /Anhänge: Plan\.pdf\nhier/);
});

test('Themenauswahl: nur passende Themendateien, Grundwissen immer, ohne Treffer alles', () => {
  const config = loadConfig({ OLLAMA_URL: 'http://x', OLLAMA_MANDANT: 'dlrg' });
  const namen = (mail) => loadPromptFiles(config, { profile: 'ausbildung', input: { mail } }).knowledge.files;
  const alle = loadPromptFiles(config, { profile: 'ausbildung' }).knowledge.files;
  const absage = namen({ subject: 'Kurs', text: 'Ich bin krank und muss absagen.' });
  assert.ok(absage.includes('ausbildung/12_absage_krankheit_umbuchung.md'));
  assert.ok(!absage.includes('ausbildung/05_e_learning_ilias.md'));
  assert.ok(alle.filter((n) => n.startsWith('alle/')).every((n) => absage.includes(n)));
  assert.ok(namen({ text: 'siehe Datei', attachments: ['scan.pdf'] }).includes('ausbildung/06_uploads_und_nachweise.md'));
  assert.deepEqual(namen({ text: 'Hallo zusammen' }), alle.filter((n) => !/\/1[567]_/.test(n)));
});

test('Themenauswahl: Dateien mit nurBeiTreffer nur bei passendem Thema, nie im Rückfall', () => {
  const config = loadConfig({ OLLAMA_URL: 'http://x', OLLAMA_MANDANT: 'dlrg' });
  const namen = (text) => loadPromptFiles(config, { profile: 'ausbildung', input: { mail: { text } } }).knowledge.files;
  const anfahrt = 'ausbildung/15_erste_hilfe_und_anfahrt.md';
  const einstieg = 'ausbildung/16_einstieg_kinderschwimmen.md';
  const ohneThema = namen('Hallo zusammen');
  assert.ok(!ohneThema.includes(anfahrt) && !ohneThema.includes(einstieg));
  assert.ok(namen('Wo kann ich parken?').includes(anfahrt));
  assert.ok(namen('Wo kann ich parken?').includes('ausbildung/05_e_learning_ilias.md'));
  assert.ok(namen('Gibt es ein Schnuppertraining?').includes(einstieg));
  assert.ok(!namen('Mein Erste-Hilfe-Nachweis fehlt noch.').includes(anfahrt));
});

test('Themenauswahl: jede Themendatei steht in themen.json', () => {
  const themen = require('../knowledge-refs/themen.json').dlrg;
  const dateien = require('node:fs').readdirSync(require('node:path').join(__dirname, '..', 'knowledge', 'dlrg', 'ausbildung'));
  const eigene = Object.keys(themen).filter((name) => themen[name].eigenesThema);
  assert.deepEqual(Object.keys(themen).filter((name) => !eigene.includes(name)).sort(), dateien.map((d) => `ausbildung/${d}`).sort());
  for (const name of eigene) assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '..', 'knowledge', 'dlrg', name)), name);
});
