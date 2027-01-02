'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ermittle, faktenBlock, nachbearbeiten } = require('../lib/fakten');
const { decide, loadEntries } = require('../lib/kurslinks');

const dir = path.join(__dirname, '..', 'testdata', 'faelle');
const faelle = fs.readdirSync(dir).map((name) => ({ name, ...JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) }));
const eintraege = loadEntries(path.join(__dirname, '..', 'knowledge-refs', 'kurslinks.json'));

test('Testfälle: Upload-Link wird genau bei den erwarteten Fällen verlangt', () => {
  for (const fall of faelle) assert.equal(Boolean(ermittle(fall.input).link), fall.erwartet.link, fall.name);
});

test('Testfälle: jeder verlangte Link lässt sich einem Kurs zuordnen', () => {
  for (const fall of faelle.filter((f) => f.erwartet.link)) {
    const context = `${fall.input.mail.subject}\n${fall.input.mail.text}`;
    assert.equal(decide(ermittle(fall.input).link, eintraege, { context }).status, 'link', fall.name);
  }
});

test('fehlender Upload-Link wird ergänzt und als interner Hinweis gemeldet', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('10-')).input);
  const antwort = nachbearbeiten('Guten Tag,\n\nden Link schicken wir Ihnen.', f, '');
  assert.match(antwort, /^\[INTERN: Upload-Link wurde automatisch ergänzt/);
  assert.match(antwort, /Ihre Nachweise können Sie über diesen Link hochladen:\n\[KURSLINK: 2027-CK01\]\n\nAlle Nachweise müssen spätestens 7 Tage vor Kursbeginn/);
});

test('vorhandener Upload-Link wird nicht doppelt gesetzt', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('10-')).input);
  const antwort = 'Hallo,\n\nhier, bis 7 Tage vor Kursbeginn:\n[KURSLINK: 2027-CK01]';
  assert.equal(nachbearbeiten(antwort, f, ''), antwort);
});

test('Kurs-Warteliste: Fakten nennen Kurs und Link, die Prüfung meldet Fehler', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('01-')).input);
  const block = faktenBlock(f);
  assert.match(block, /auf der Warteliste/);
  assert.match(block, /\[KURSLINK: 2027-KK01\]/);
  const antwort = nachbearbeiten('Guten Tag Frau Sommer,\n\nIhr Nachweis ist eingegangen. https://andernach.dlrg.de/kurse-und-sicherheit/warteliste/', f, '');
  assert.match(antwort, /bestätigt Eingang/);
  assert.match(antwort, /^Guten Tag Mira Sommer,$/m);
  assert.doesNotMatch(antwort, /Frau Sommer/);
  assert.match(antwort, /sagt das nicht/);
  assert.match(antwort, /Warteliste fürs Schwimmtraining/);
  assert.match(antwort, /nicht im Firmenwissen/);
});

test('ohne Anlass gibt es weder Fakten noch Hinweise', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('09-')).input);
  assert.doesNotMatch(faktenBlock(f), /KURSLINK|Warteliste/);
  assert.equal(nachbearbeiten('Hallo,\n\nhier das Formular.', f, ''), 'Hallo,\n\nhier das Formular.');
});

test('unpersönliche Anrede wird durch den Namen ersetzt, ohne Namen bleibt der Gruß', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('01-')).input);
  assert.match(nachbearbeiten('Sehr geehrte Damen und Herren,\n\n[KURSLINK: 2027-KK01] Warteliste [ANHANG: x]', f, ''), /^Guten Tag Mira Sommer,/);
  assert.match(nachbearbeiten('Hallo Frau X,\n\ndein Text', { ...f, link: '', warteliste: [], formular: false, name: null }, ''), /^Hallo,\n/);
});

test('unbelegte Bestätigungen werden gemeldet, Bedingungen und Rückfragen nicht', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('06-')).input);
  assert.match(faktenBlock(f), /Bestätige nichts davon/);
  for (const satz of ['Wir bestätigen den Eingang Ihrer Anmeldung.', 'Die Mitgliedschaft ist damit bestätigt, sobald der Beitrag eingegangen ist.', 'Ihre Anmeldung ist bei uns eingegangen.']) {
    assert.match(nachbearbeiten(satz, f, ''), /bestätigt Eingang, Anmeldung oder Zahlung/, satz);
  }
  for (const satz of ['Wir prüfen, ob Ihre Anmeldung bei uns eingegangen ist.', 'Sobald Ihre Zahlung eingegangen ist, melden wir uns.', 'Ist Ihre Anmeldung bestätigt?']) {
    assert.equal(nachbearbeiten(satz, f, ''), satz);
  }
});

test('Upload-Frist: Crashkurs wörtlich, Prüfungskurs über die Seminarverwaltung, Warteliste ohne Frist', () => {
  const fakten = (nr) => ermittle(faelle.find((x) => x.name.startsWith(nr)).input);
  assert.match(faktenBlock(fakten('11-')), /7 Tage vor Kursbeginn/);
  assert.match(faktenBlock(fakten('12-')), /Seminarverwaltung/);
  assert.equal(fakten('08-').frist, null);
  assert.equal(fakten('01-').frist, null);
});

test('erfundenes Fristdatum wird ersetzt und gemeldet, belegtes bleibt', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('12-')).input);
  const satz = 'Bitte laden Sie alles bis zum 14.01.2027, 12 Uhr, hoch. Die E-Mail der Seminarverwaltung nennt die Frist.\n[KURSLINK: 2027-PK01]';
  const neu = nachbearbeiten(satz, f, '', 'Welche Unterlagen braucht ihr?');
  assert.match(neu, /alles bis zu der in der E-Mail der Seminarverwaltung genannten Frist hoch/);
  assert.doesNotMatch(neu, /14\.01/);
  assert.match(neu, /^\[INTERN: Fristdatum/);
  assert.equal(nachbearbeiten(satz, f, '', 'Frist laut Mail: 14.01.2027'), satz);
});

test('Prüfungskurs: die Crashkurs-Frist wird durch den Verweis auf die Seminarverwaltung ersetzt', () => {
  const f = ermittle(faelle.find((x) => x.name.startsWith('12-')).input);
  const neu = nachbearbeiten('Alles muss spätestens 7 Tage vor Kursbeginn (Samstag bis 12 Uhr) hochgeladen sein.\n[KURSLINK: 2027-PK01]', f, '');
  assert.match(neu, /Alles muss bis zu der in der E-Mail der Seminarverwaltung genannten Frist hochgeladen sein\./);
  assert.doesNotMatch(neu, /7 Tage/);
});

test('Uni-Kurs: eigener Upload-Link, keine Frist, Angabe aus einer Mail wird nicht bestätigt', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { subject: 'Re: Crashkurs Rettungsschwimmabzeichen Bronze (2027-CK-Uni Koblenz)', text: 'Wir haben eine E-Mail bekommen, die sagt, dass wir nur drei Zertifikate brauchen. Ich habe alles hochgeladen.' } });
  assert.equal(f.link, '2027-CK-UNI');
  assert.equal(f.frist, null);
  assert.ok(f.uni && f.wiedergegeben);
  assert.match(nachbearbeiten('Hier:\n[KURSLINK: CrashKurs]', f, ''), /\[KURSLINK: 2027-CK-UNI\]/);
  const entscheidung = decide('2027-CK-UNI', eintraege);
  assert.equal(entscheidung.status, 'link');
  assert.equal(entscheidung.entry.code, '2027-CK-UNI');
  assert.equal(decide('CrashKurs', eintraege, { context: 'Ich bin im 2027-CK01' }).entry.code, '2027-CK01');
});

test('Ausbilder-Anfragen werden erkannt, normale Erwähnungen nicht', () => {
  const fakten = (text) => ermittle({ profile: 'ausbildung', mail: { text } });
  assert.ok(fakten('Ich mache nächstes Jahr meinen Ausbilder retungsschwimmen.').ausbilder);
  assert.ok(fakten('Frage zur Ausbildung zu Ausbilder Rettungsschwimmer').ausbilder);
  assert.ok(!fakten('Die Ausbilder im Crashkurs waren toll.').ausbilder);
});

test('Teamperspektive: Verweise auf ausbildung@ werden ersetzt', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { text: 'Können Sie mir helfen?' } });
  const neu = nachbearbeiten('Wir prüfen das. Bei Fragen wenden Sie sich an ausbildung@andernach.dlrg.de.\n\nOder schreiben Sie an ausbildung@andernach.dlrg.de.', f, '');
  assert.equal(neu, 'Wir prüfen das. Bei Rückfragen antworten Sie einfach auf diese E-Mail.\n\n');
});

test('Theorie-Zertifikate: bei Crash- und Prüfungskurs immer 11', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { subject: 'Crashkurs', text: 'Brauche ich nur drei Theorie-Zertifikate?' } });
  assert.ok(f.zertifikate);
  assert.match(nachbearbeiten('Es sind drei.', f, ''), /alle 11 Theorie-Zertifikate/);
  assert.ok(!ermittle({ profile: 'ausbildung', mail: { text: 'Kraulkurs: Muss ich Zertifikate hochladen?' } }).zertifikate);
});

test('Treffpunkt um 18:30 Uhr ist das Hallenbad', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { text: 'Ich hole den Termin nach. Ich soll um 18:30 Uhr da sein, wo genau ist der Treffpunkt?' } });
  assert.ok(f.hallenbad);
  assert.match(nachbearbeiten('Kommen Sie in den Lehrsaal.', f, ''), /BITTE PRÜFEN: Treffpunkt/);
  assert.equal(nachbearbeiten('Treffpunkt ist am Hallenbad Andernach.', f, ''), 'Treffpunkt ist am Hallenbad Andernach (Schillerring 9, 56626 Andernach).');
  assert.equal(nachbearbeiten('Am Hallenbad Andernach, Schillerring 9.', f, ''), 'Am Hallenbad Andernach, Schillerring 9.');
  assert.doesNotMatch(nachbearbeiten('Am Hallenbad Andernach, Schillerring 9. Der Treffpunkt ist nicht im Lehrsaal am Augsbergweg.', f, ''), /BITTE PRÜFEN: Treffpunkt/);
  assert.ok(!ermittle({ profile: 'ausbildung', mail: { text: 'Das Training geht bis 18:30 Uhr?' } }).hallenbad);
});

test('Erfundene Bankverbindung wird entfernt, eine bekannte bleibt', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { text: 'Wie bezahle ich den Beitrag?' } });
  const erfunden = nachbearbeiten('IBAN DE12 3456 7890 1234 5678 90, BIC DRLGDEFFXXX.', f, '');
  assert.doesNotMatch(erfunden, /DE12|DRLGDEFF/);
  assert.match(erfunden, /BITTE PRÜFEN: IBAN.*BITTE PRÜFEN: BIC/);
  assert.match(nachbearbeiten('IBAN DE12345678901234567890', f, '', 'Meine IBAN: DE12 3456 7890 1234 5678 90'), /IBAN DE12345678901234567890/);
});

test('Beitragsfragen: Summen werden gestrichen, Einzelbeträge bleiben', () => {
  const f = ermittle({ profile: 'ausbildung', mail: { subject: 'Mitgliedschaft', text: 'Was kostet das für uns?' } });
  const neu = nachbearbeiten('2 Kinder: 44 € pro Kind = 88 €\nGesamtkosten im ersten Jahr: 238 €.\nDie Beiträge betragen 50 € und 68 €. Zusammen wären das 118 € im Jahr.', f, '');
  assert.equal(neu, '2 Kinder: 44 € pro Kind\n\nDie Beiträge betragen 50 € und 68 €.');
});
