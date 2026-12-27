'use strict';

// Führt den Code der n8n-Nodes aus workflows/zammad-tickets-verarbeiten.json mit Testdaten aus.
// So fallen Fehler im Zusammenspiel der Nodes auf, nicht erst im laufenden Workflow.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const WORKFLOW = path.join(__dirname, '..', '..', 'workflows', 'zammad-tickets-verarbeiten.json');
const workflow = JSON.parse(fs.readFileSync(WORKFLOW, 'utf8'));
const nodes = Object.fromEntries(workflow.nodes.map((n) => [n.name, n]));

function run(name, { json = {}, input = [], refs = {}, tickets = '' } = {}) {
  const alle = { 'Von Haupt-Workflow aufgerufen': { tickets }, ...refs };
  const $ = (ref) => {
    if (!(ref in alle)) throw new Error(`Node "${ref}" ist im Test nicht belegt`);
    return { item: { json: alle[ref] }, first: () => ({ json: alle[ref] }), isExecuted: true };
  };
  const $input = { all: () => input.map((j) => ({ json: j })) };
  const fn = new Function('$', '$json', '$input', 'Buffer', 'console', nodes[name].parameters.jsCode);
  return fn($, json, $input, Buffer, { log() {} });
}

const publish = JSON.parse(fs.readFileSync(path.join(path.dirname(WORKFLOW), 'publish-benachrichtigung.json'), 'utf8'));

function veroeffentlichen(meldung) {
  const code = publish.nodes.find((n) => n.name === 'Meldung aufbereiten').parameters.jsCode;
  return new Function('$input', 'Buffer', code)({ first: () => ({ json: meldung }) }, Buffer)[0].json;
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64');
const ticket = { id: 7, number: '10042', title: 'Upload', group_id: 2, owner_id: 5, state_id: 1 };
const payload = {
  context: '',
  history: [{ from: 'Team', date: '2026-10-28 13:12', text: 'Prüfungskurs 2027-CK03: bitte Nachweise hochladen' }],
  mail: { from: 'Lena Fischer <lena@example.org>', date: '2026-11-04 08:10', subject: 'Re: Crashkurs', text: 'Wo kann ich hochladen?' },
};
const eingabe = { ticket, modus: 'entwurf', replyTo: 'lena@example.org', messageId: 'm1', payloadB64: b64(payload) };
const ollama = (reply) => ({ stdout: `${JSON.stringify({ ok: true, reply, warnings: [], stats: {} })}\n` });

const ANTWORT = [
  '[INTERN: Upload-Status prüfen]',
  'Guten Tag Lena Fischer,',
  'vielen Dank für Ihre Nachricht.',
  'Den Upload-Link finden Sie hier:',
  '[KURSLINK: CrashKurs]',
].join('\n');

function extrahieren(reply = ANTWORT, g = ticket) {
  return run('Antwortentwurf extrahieren', { json: ollama(reply), refs: { 'LLM-Eingabe bauen': { ...eingabe, ticket: g } } }).json;
}

function einfuegen(basis, results) {
  const stdout = results === null ? 'kaputt' : JSON.stringify({ ok: true, results });
  return run('Kurslinks in Entwurf einfügen', { json: { stdout }, refs: { 'Antwortentwurf extrahieren': basis } }).json;
}

test('Antwortentwurf: interne Dateinamen (z. B. 08_kontakt_und_links.md) landen nie in der Mail', () => {
  const out = extrahieren('Guten Tag,\nbitte beachten Sie die Teilnahmebedingungen (`08_kontakt_und_links.md`) zur Erstattung.\nWeiteres siehe 12_absage_krankheit_umbuchung.md.');
  assert.ok(!/\d{2}_[a-z_]+\.md/.test(out.entwurf), out.entwurf);
  assert.ok(!/\d{2}_[a-z_]+\.md/.test(out.entwurfHtml));
  assert.ok(out.entwurf.includes('Teilnahmebedingungen [BITTE PRÜFEN: Link statt Dateiname einfügen] zur Erstattung.'), out.entwurf);
  assert.equal(out.hinweise.filter((h) => /Dateinamen/.test(h)).length, 1, 'Hinweis nur einmal');
  assert.equal(extrahieren('Guten Tag,\nHallo.').hinweise.length, 0);
});

test('Antwortentwurf: [ANHANG: …] wird entfernt und als anhaenge gemeldet', () => {
  const out = extrahieren('Guten Tag,\nbitte nutzen Sie die Datei im Anhang.\n[ANHANG: Selbsterklärung]');
  assert.deepEqual(out.anhaenge, ['Selbsterklärung']);
  assert.ok(!out.entwurf.includes('ANHANG'));
  assert.ok(!out.entwurfHtml.includes('ANHANG'));
  assert.deepEqual(extrahieren('Guten Tag,\nHallo.').anhaenge, []);
});

test('Mail-Entwurf: jedes Ticket bekommt einen Mail-Entwurf, nicht nur eigene oder mit Anhang', () => {
  const ziele = (name, ausgang) => (workflow.connections[name].main[ausgang] || []).map((c) => c.node);
  assert.equal(nodes['Eigenes Ticket?'], undefined);
  assert.equal(nodes['Als Mail-Entwurf ablegen?'], undefined);
  assert.deepEqual(ziele('LLM-Eingabe bauen', 0), ['Shared Draft prüfen']);
  assert.deepEqual(ziele('Kurslinks in Entwurf einfügen', 0), ['Anhang nötig?', 'Entwurf für Rückmeldung merken']);
  const fremd = { ...ticket, owner_id: 17 };
  const art = [{ id: 1, sender: 'Customer', internal: false, body: 'Hallo', content_type: 'text/plain', from: 'a@b.de', created_at: '2026-11-03T10:00:00Z', message_id: 'm', reply_to: 'a@b.de' }];
  assert.equal(run('LLM-Eingabe bauen', { input: [{ ...fremd, articles: art }] })[0].json.modus, 'entwurf');
  assert.equal(run('LLM-Eingabe bauen', { input: [{ ...ticket, articles: art }] })[0].json.modus, 'entwurf');
});

test('Workflow: Anhang wird vor dem Shared Draft geladen, hochgeladen und bei Fehlern gemeldet', () => {
  const ziele = (name, ausgang) => (workflow.connections[name].main[ausgang] || []).map((c) => c.node);
  assert.deepEqual(ziele('Anhang nötig?', 0), ['Anhang laden']);
  assert.deepEqual(ziele('Anhang nötig?', 1), ['Shared Draft speichern']);
  assert.deepEqual(ziele('Anhang laden', 0), ['Anhang hochladen']);
  assert.deepEqual(ziele('Anhang hochladen', 0), ['Shared Draft speichern']);
  for (const name of ['Anhang laden', 'Anhang hochladen']) {
    assert.equal(nodes[name].onError, 'continueErrorOutput');
    assert.deepEqual(ziele(name, 1), ['Anhang-Fehler-Push senden vorbereiten', 'Shared Draft speichern']);
  }
  assert.deepEqual(ziele('Anhang-Fehler-Push senden vorbereiten', 0), ['Anhang-Fehler-Push senden']);
  assert.match(nodes['Shared Draft speichern'].parameters.jsonBody, /form_id: formId/);
});

test('LLM-Eingabe: Ausbildung lädt nur das Profil "ausbildung", andere Gruppen kein Profil', () => {
  const art = [{ id: 1, sender: 'Customer', internal: false, body: 'Hallo', content_type: 'text/plain', from: 'a@b.de', created_at: '2026-11-03T10:00:00Z', message_id: 'm', reply_to: 'a@b.de' }];
  const lesen = (group) => {
    const out = run('LLM-Eingabe bauen', { input: [{ ...ticket, group_id: group, articles: art }] });
    return JSON.parse(Buffer.from(out[0].json.payloadB64, 'base64').toString('utf8'));
  };
  assert.equal(lesen(2).profile, 'ausbildung');
  assert.equal(lesen(5).profile, undefined);
});

test('Entwurf: [KURSLINK] bleibt im Text, Hinweis und Mailkontext gehen an die Nachschlage-Stufe', () => {
  const e = extrahieren();
  assert.deepEqual(e.kurslinkHinweise, ['CrashKurs']);
  assert.ok(e.entwurf.includes('[KURSLINK: CrashKurs]'));
  assert.ok(e.entwurfHtml.includes('[KURSLINK: CrashKurs]'));
  assert.deepEqual(e.hinweise, ['Upload-Status prüfen']);
  const stdin = JSON.parse(Buffer.from(e.kurslinkHinweiseB64, 'base64').toString('utf8'));
  assert.deepEqual(stdin.hints, ['CrashKurs']);
  assert.match(stdin.context, /2027-CK03/);
});

function mitSignatur(reply = ANTWORT, g = ticket) {
  const knoten = nodes['Antwortentwurf extrahieren'].parameters;
  const original = knoten.jsCode;
  assert.ok(original.includes('const SIGNATUR_ANHAENGEN = false;'));
  knoten.jsCode = original.replace('const SIGNATUR_ANHAENGEN = false;', 'const SIGNATUR_ANHAENGEN = true;');
  try {
    return extrahieren(reply, g);
  } finally {
    knoten.jsCode = original;
  }
}

test('Entwurf: Leerzeile nach Anrede und Dank, ohne Grußformel und Signatur, die setzt Zammad', () => {
  const e = extrahieren();
  assert.match(e.entwurf, /^Guten Tag Lena Fischer,\n\nvielen Dank für Ihre Nachricht\.\n\nDen Upload-Link/);
  for (const feld of [e.entwurf, e.entwurfHtml, e.notizHtml]) {
    assert.ok(!feld.includes('Mit freundlichen Grüßen'));
    assert.ok(!feld.includes('Balthasar-Neumann'));
    assert.ok(!feld.includes('ID-IT-xi8klGKdh8'));
  }
  assert.ok(e.entwurfHtml.endsWith('</p>'));
});

test('Entwurf: zwischen den Absätzen steht im HTML eine leere Zeile, weil Zammad Absätzen im Editor und in der Mail keinen Abstand gibt', () => {
  const e = extrahieren();
  assert.equal(
    e.entwurfHtml,
    '<p>Guten Tag Lena Fischer,</p><p><br></p><p>vielen Dank für Ihre Nachricht.</p><p><br></p><p>Den Upload-Link finden Sie hier:<br>[KURSLINK: CrashKurs]</p>',
  );
  assert.equal(e.notizHtml, e.entwurfHtml);
  const einAbsatz = extrahieren('Guten Tag,\nkurze Antwort.');
  assert.ok(!einAbsatz.entwurfHtml.startsWith('<p><br></p>'), einAbsatz.entwurfHtml);
  assert.ok(!einAbsatz.entwurfHtml.endsWith('<p><br></p>'), einAbsatz.entwurfHtml);
});

test('Entwurf: ist die Signatur eingeschaltet, steht sie zeilenweise mit dem Namen der Ausbildung darunter', () => {
  const e = mitSignatur();
  assert.ok(e.entwurfHtml.includes('[KURSLINK: CrashKurs]</p><p><br></p><p><br></p><div>'), e.entwurfHtml);
  assert.ok(e.entwurfHtml.includes('<div>Mit freundlichen Grüßen</div><div><br></div><div>Daniela Saxer</div>'));
  assert.ok(!e.entwurfHtml.includes('DLRG OG Andernach e.V.</div><div><br></div><div>--'));
  const andere = mitSignatur(ANTWORT, { ...ticket, group_id: 5 });
  assert.ok(andere.entwurf.includes('DLRG OG Andernach e.V.'));
});

test('Shared Draft: An enthält nur die reine Mailadresse des Absenders', () => {
  const ausdruck = nodes['Shared Draft speichern'].parameters.jsonBody.slice(3, -2);
  const an = (replyTo) => {
    const refs = { 'Kurslinks in Entwurf einfügen': { replyTo, ticket: { title: 'T', group_id: 2 }, entwurfHtml: '<p>x</p>', messageId: 'm' } };
    const $ = (ref) => ({ item: { json: refs[ref] } });
    return JSON.parse(new Function('$', '$json', `return ${ausdruck}`)($, {})).new_article.to;
  };
  assert.equal(an('Raphael Mueller <raphael.mueller@dlrg.org>'), 'raphael.mueller@dlrg.org');
  assert.equal(an('"Diana Weiß" <weiss.diana82@gmail.com>'), 'weiss.diana82@gmail.com');
  assert.equal(an('collinkolmer@gmx.de'), 'collinkolmer@gmx.de');
  assert.equal(an('- - <info@andreasfull.de>'), 'info@andreasfull.de');
  assert.equal(an('a@b.de, C <c@d.de>'), 'a@b.de, c@d.de');
  assert.equal(an(''), '');
});

test('Entwurf: Ollama-Fehler wirft nicht, sondern liefert ein Fehler-Item', () => {
  const out = run('Antwortentwurf extrahieren', {
    json: { stdout: '{"ok":false,"error":{"code":"OLLAMA_DOWN","message":"nicht erreichbar"}}', stderr: '' },
    refs: { 'LLM-Eingabe bauen': eingabe },
  }).json;
  assert.match(out.fehler, /Ticket #10042.*OLLAMA_DOWN: nicht erreichbar/);
  assert.equal(out.ticket.number, '10042');
});

test('Kurslink: eindeutiger Kurs wird in Text und HTML eingesetzt', () => {
  const entry = { code: '2027-CK03', kursart: 'CrashKurs', url: 'https://example.org/ck03?a=1&b=2' };
  const out = einfuegen(extrahieren(), [{ status: 'link', entry, grund: 'Kurscode in der Mail' }]);
  assert.ok(out.entwurf.endsWith('\nhttps://example.org/ck03?a=1&b=2'));
  assert.ok(out.entwurfHtml.includes('<a href="https://example.org/ck03?a=1&amp;b=2">'));
  assert.ok(!out.entwurf.includes('KURSLINK'));
  assert.ok(!out.entwurfHtml.includes('KURSLINK'));
  assert.ok(!out.notizHtml.includes('KURSLINK'));
  assert.match(out.hinweiseHtml, /automatisch eingefügt: CrashKurs 2027-CK03/);
});

test('Kurslink: 2026 und unklare Kurse bekommen nie einen Link, sondern [BITTE PRÜFEN]', () => {
  const alt = einfuegen(extrahieren(), [{ status: 'ignoriert', kursart: 'Prüfungskurs', grund: 'Kurs vor 2027 (2026-0022)' }]);
  assert.match(alt.entwurf, /\[BITTE PRÜFEN: Upload-Link für Prüfungskurs von Hand einfügen/);
  assert.ok(!alt.entwurf.includes('sharepoint'));
  const unklar = einfuegen(extrahieren(), [{ status: 'unklar', kursart: 'CrashKurs', grund: '7 Kurse dieser Art, Kurs nicht genannt' }]);
  assert.match(unklar.entwurf, /\[BITTE PRÜFEN: Upload-Link für CrashKurs: Kurs nicht eindeutig\]/);
  assert.match(unklar.hinweiseHtml, /nicht eindeutig/);
});

test('Kurslink: fehlgeschlagene oder veraltete Nachschlage-Antwort führt nie zu einem geratenen Link', () => {
  for (const results of [null, [{ matches: [{ url: 'https://example.org/alt' }] }], []]) {
    const out = einfuegen(extrahieren(), results);
    assert.match(out.entwurf, /\[BITTE PRÜFEN: Upload-Link für CrashKurs\]/);
    assert.ok(!out.entwurf.includes('example.org'));
  }
});

test('Kurslink-Stufe und cli.js kurslink arbeiten zusammen (echte Kurslink-Liste)', () => {
  const cli = path.join(__dirname, '..', 'cli.js');
  const aufruf = (input) => JSON.parse(spawnSync('node', [cli, 'kurslink'], { input: JSON.stringify(input), env: { ...process.env, OLLAMA_URL: 'http://127.0.0.1:1' }, encoding: 'utf8' }).stdout);

  const ok = aufruf({ hints: ['CrashKurs'], context: 'Anmeldung 2027-CK03' });
  assert.equal(ok.results[0].status, 'link');
  assert.equal(ok.results[0].entry.code, '2027-CK03');

  const alt = aufruf({ hints: ['Prüfungskurs'], context: 'Prüfungskurs DRSA Bronze/Silber 2 (2026-0022)' });
  assert.equal(alt.results[0].status, 'ignoriert');

  const unklar = aufruf({ hints: ['CrashKurs'], context: '' });
  assert.equal(unklar.results[0].status, 'unklar');

  const altesFormat = aufruf(['2027-CK02']);
  assert.equal(altesFormat.results[0].entry.code, '2027-CK02');
});

test('Fehlerhandling: Ollama- und Zammad-Fehler laufen in den Fehler-Push', () => {
  const ziele = (name, ausgang) => (workflow.connections[name].main[ausgang] || []).map((c) => c.node);
  assert.deepEqual(ziele('Antwortentwurf extrahieren', 0), ['Ollama-Fehler?']);
  assert.deepEqual(ziele('Ollama-Fehler?', 0), ['Fehler-Push senden vorbereiten']);
  assert.deepEqual(ziele('Ollama-Fehler?', 1), ['Kurslink-Hinweise vorhanden?']);
  for (const name of ['Entwurf als interne Notiz speichern', 'Interne Hinweise als Notiz speichern']) {
    assert.equal(nodes[name].onError, 'continueErrorOutput', name);
  }
  assert.deepEqual(ziele('Entwurf als Artikel speichern (Rückfall)', 1), ['Fehler-Push senden vorbereiten']);
  assert.deepEqual(ziele('Interne Hinweise als Artikel speichern (Rückfall)', 1), ['Fehler-Push senden vorbereiten']);
  assert.deepEqual(ziele('Fehler-Push senden vorbereiten', 0), ['Fehler-Push senden']);
  assert.deepEqual(ziele('Fehler-Push senden', 0), ['Abschluss (immer genau 1 Item)']);
});

test('Notiz speichern: scheitert das Ticket-Update, legt ein Rückfall-Node die Notiz direkt als Artikel an', () => {
  const ziele = (name, ausgang) => (workflow.connections[name].main[ausgang] || []).map((c) => c.node);
  assert.deepEqual(ziele('Entwurf als interne Notiz speichern', 1), ['Entwurf als Artikel speichern (Rückfall)']);
  assert.deepEqual(ziele('Entwurf als Artikel speichern (Rückfall)', 0), ziele('Entwurf als interne Notiz speichern', 0));
  assert.deepEqual(ziele('Interne Hinweise als Notiz speichern', 1), ['Interne Hinweise als Artikel speichern (Rückfall)']);
  assert.deepEqual(ziele('Interne Hinweise als Artikel speichern (Rückfall)', 0), ziele('Interne Hinweise als Notiz speichern', 0));
  const auswerten = (name, feld) => {
    const node = nodes[name];
    assert.equal(node.parameters.method, 'POST');
    assert.equal(node.parameters.url, 'https://ticket.emue365.de/api/v1/ticket_articles');
    assert.equal(node.onError, 'continueErrorOutput');
    const refs = {
      'Antwortentwurf extrahieren': { ticket: { id: 3484 } },
      'Kurslinks in Entwurf einfügen': { [feld]: '<p>Link „Test“ \u0001ok</p>' },
    };
    const $ = (ref) => ({ item: { json: refs[ref] } });
    const ausdruck = node.parameters.jsonBody.slice(3, -2);
    return JSON.parse(new Function('$', `return ${ausdruck}`)($));
  };
  const erwartet = { ticket_id: 3484, type: 'note', sender: 'Agent', internal: true, content_type: 'text/html', body: '<p>Link "Test" ok</p>' };
  assert.deepEqual(auswerten('Entwurf als Artikel speichern (Rückfall)', 'notizHtml'), erwartet);
  assert.deepEqual(auswerten('Interne Hinweise als Artikel speichern (Rückfall)', 'hinweiseHtml'), erwartet);
});

test('Ticket-Suche: Zammad-Aussetzer werden wiederholt', () => {
  assert.equal(nodes['Offene Tickets suchen'].retryOnFail, true);
  assert.equal(nodes['Offene Tickets suchen'].maxTries, 5);
});

test('Workflow: alle Verbindungen zeigen auf vorhandene Nodes', () => {
  for (const [von, ziel] of Object.entries(workflow.connections)) {
    assert.ok(nodes[von], `Quelle ${von}`);
    for (const ausgang of ziel.main) for (const c of ausgang) assert.ok(nodes[c.node], `Ziel ${c.node}`);
  }
});

const formular = JSON.parse(fs.readFileSync(path.join(WORKFLOW, '..', 'zammad-ki-neu-formular.json'), 'utf8'));
const formNodes = Object.fromEntries(formular.nodes.map((n) => [n.name, n]));

function artikel(extra) {
  return { sender: 'Customer', internal: false, content_type: 'text/plain', from: 'k@example.org', created_at: '2026-11-01T10:00:00Z', ...extra };
}
const ARTIKEL = [
  artikel({ id: 1, body: 'Wo kann ich hochladen?', message_id: 'm1' }),
  artikel({ id: 2, sender: 'Agent', body: 'Hier der Link', created_at: '2026-11-02T10:00:00Z' }),
  artikel({ id: 3, sender: 'Agent', internal: true, body: 'Entwurf ... ID-IT-xi8klGKdh8', created_at: '2026-11-02T11:00:00Z' }),
];

test('Nur relevante Tickets: ohne Formular gilt der normale Filter', () => {
  const input = [
    { number: '1', owner_id: 5, state_id: 1, group_id: 9 },
    { number: '2', owner_id: 9, state_id: 4, group_id: 9 },
  ];
  assert.deepEqual(run('Nur relevante Tickets', { input }).map((i) => i.json.number), ['1']);
});

test('Nur relevante Tickets: Sprachnachrichten-Tickets werden übersprungen', () => {
  const input = [
    { number: '1', owner_id: 5, state_id: 1, group_id: 9, title: 'Neue Sprachnachricht von: +49 170 1234567' },
    { number: '2', owner_id: 5, state_id: 1, group_id: 9, title: 'AW: Neue Sprachnachricht von: Max' },
    { number: '3', owner_id: 5, state_id: 1, group_id: 9, title: 'Frage zum Crashkurs' },
  ];
  assert.deepEqual(run('Nur relevante Tickets', { input }).map((i) => i.json.number), ['3']);
});

test('Nur relevante Tickets: Formular holt genau die genannten Tickets, auch geschlossene', () => {
  const input = [
    { number: '1', owner_id: 5, state_id: 1, group_id: 9 },
    { number: '2', owner_id: 9, state_id: 4, group_id: 9 },
  ];
  assert.deepEqual(run('Nur relevante Tickets', { input, tickets: '2,77' }).map((i) => i.json.number), ['2']);
  assert.throws(() => run('Nur relevante Tickets', { input, tickets: '77' }), /Keines der angeforderten Tickets gefunden: 77/);
});

test('LLM-Eingabe: ohne Formular wird ein beantwortetes Ticket übersprungen, mit Formular neu bearbeitet', () => {
  const input = [{ ...ticket, articles: ARTIKEL }];
  assert.equal(run('LLM-Eingabe bauen', { input }).length, 0);
  const neu = run('LLM-Eingabe bauen', { input, tickets: '10042' });
  assert.equal(neu.length, 1);
  assert.equal(neu[0].json.erzwungen, true);
  const nutzlast = JSON.parse(Buffer.from(neu[0].json.payloadB64, 'base64').toString('utf8'));
  assert.equal(nutzlast.mail.text, 'Wo kann ich hochladen?');
});

test('LLM-Eingabe: andere Tickets bleiben beim Formular-Lauf unberührt', () => {
  const input = [{ ...ticket, articles: ARTIKEL }];
  assert.equal(run('LLM-Eingabe bauen', { input, tickets: '99999' }).length, 0);
});

test('Shared Draft: ein vorhandener Entwurf stoppt nur normale, nicht erzwungene Läufe', () => {
  const bedingung = nodes['Kein Shared Draft vorhanden?'].parameters.conditions.conditions[0].leftValue;
  assert.match(bedingung, /erzwungen === true/);
  assert.match(bedingung, /!\$json\.shared_draft_id/);
});

test('Shared Draft: schlägt die Prüfung mit einem Fehler außer 404 fehl, wird kein vorhandener Entwurf überschrieben', () => {
  const bedingung = nodes['Kein Shared Draft vorhanden?'].parameters.conditions.conditions[0].leftValue.slice(3, -2);
  const pruefen = (json, erzwungen = false) => new Function('$json', '$', `return ${bedingung}`)(json, () => ({ item: { json: { erzwungen } } }));
  assert.equal(pruefen({}), true);
  assert.equal(pruefen({ shared_draft_id: null }), true);
  assert.equal(pruefen({ shared_draft_id: 4 }), false);
  assert.equal(pruefen({ error: '404 - Not Found' }), true);
  assert.equal(pruefen({ error: 'getaddrinfo EAI_AGAIN ticket.emue365.de' }), false);
  assert.equal(pruefen({ error: 'getaddrinfo EAI_AGAIN ticket.emue365.de' }, true), true);
  assert.equal(pruefen({ shared_draft_id: 4 }, true), true);
});

test('Shared Draft: gespeicherte Entwürfe zählen in Time Saved, die Notiz ist nur noch Rückfall bei Fehlern', () => {
  const ziele = (name, ausgang) => (workflow.connections[name].main[ausgang] || []).map((c) => c.node);
  assert.deepEqual(ziele('Shared Draft speichern', 0), ['Time Saved', 'ISC-Auskunft vorbereiten']);
  assert.deepEqual(ziele('Shared Draft speichern', 1), ['Entwurf als interne Notiz speichern']);
  assert.deepEqual(ziele('Time Saved', 0), ['Wartete auf Erinnerung oder Schließen?']);
  const zuNotiz = Object.entries(workflow.connections).filter(([, c]) => c.main.some((g) => g.some((v) => v.node === 'Entwurf als interne Notiz speichern'))).map(([name]) => name);
  assert.deepEqual(zuNotiz, ['Shared Draft speichern']);
});

test('Formular: Ticketnummern werden bereinigt, Dubletten und Unsinn fallen weg', () => {
  const pruefen = (text) => new Function('$json', formNodes['Ticketnummern prüfen'].parameters.jsCode)({ Ticketnummern: text })[0].json;
  assert.deepEqual(pruefen('#10042, 10043\n10042 abc 7'), { tickets: '10042,10043', anzahl: 2 });
  assert.deepEqual(pruefen('keine nummer'), { tickets: '', anzahl: 0 });
});

test('Formular: ohne gültige Nummer startet nichts, mit Nummer läuft der Sub-Workflow ohne Warten', () => {
  const ziele = (name, ausgang) => formular.connections[name].main[ausgang].map((c) => c.node);
  assert.deepEqual(ziele('Tickets angegeben?', 0), ['Zammad Tickets verarbeiten']);
  assert.deepEqual(ziele('Tickets angegeben?', 1), ['Abschluss Fehler']);
  assert.equal(formNodes['Zammad Tickets verarbeiten'].parameters.options.waitForSubWorkflow, false);
  assert.equal(formNodes['Zammad Tickets verarbeiten'].parameters.workflowId.value, workflow.id);
  assert.equal(formNodes['Formular KI neu'].parameters.authentication, 'basicAuth');
  assert.equal(formular.active, false);
});

test('Benachrichtigungsmail: Ticket, Link und Antwort ohne Signatur, letzte Zeile ist die ID', () => {
  const basis = extrahieren();
  const fertig = einfuegen(basis, [{ status: 'link', entry: { kursart: 'CrashKurs', code: '2027-CK03', url: 'https://upload.example/ck03' }, grund: 'Kurscode genannt' }]);
  const mail = run('KI-Mail bauen', { refs: { 'Kurslinks in Entwurf einfügen': fertig } }).json;
  assert.equal(mail.mailAn, 'peter.kretzer@dlrg.org');
  assert.equal(mail.betreff, 'KI-Antwort zu Ticket #10042: Upload');
  assert.match(mail.text, /Link: https:\/\/ticket\.emue365\.de\/#ticket\/zoom\/7\n/);
  assert.match(mail.text, /Ablage: Mail-Entwurf zur Freigabe in Zammad/);
  assert.ok(mail.text.includes('https://upload.example/ck03'));
  assert.ok(!mail.text.includes('Mit freundlichen Grüßen'));
  assert.ok(!mail.text.includes('Balthasar-Neumann'));
  assert.match(mail.text, /Interne Hinweise:\n- Upload-Status prüfen/);
  assert.equal(mail.text.split('\n').pop(), 'ID-IT-xi8klGKdh8');
  assert.equal(mail.text.split('ID-IT-xi8klGKdh8').length, 2);
});

test('Benachrichtigungsmail: meldet Mail-Entwurf, und nur beim Notiz-Rückfall eine interne Notiz', () => {
  const fertig = einfuegen(extrahieren(), []);
  const entwurf = run('KI-Mail bauen', { refs: { 'Kurslinks in Entwurf einfügen': fertig } }).json;
  assert.match(entwurf.text, /Ablage: Mail-Entwurf zur Freigabe in Zammad/);
  const notiz = run('KI-Mail bauen', { refs: { 'Kurslinks in Entwurf einfügen': fertig, 'Entwurf als interne Notiz speichern': {} } }).json;
  assert.match(notiz.text, /Ablage: Interne Notiz in Zammad/);
});

test('Benachrichtigungsmail: sitzt vor dem Push, fängt Fehler ab und lässt Abschluss unverändert', () => {
  const ziele = (name) => workflow.connections[name].main.flatMap((gruppe) => gruppe.map((c) => c.node));
  assert.deepEqual(ziele('Interne Hinweise vorhanden?'), ['Interne Hinweise als Notiz speichern', 'KI-Mail bauen']);
  assert.ok(ziele('Interne Hinweise als Notiz speichern').includes('KI-Mail bauen'));
  assert.deepEqual(ziele('KI-Mail bauen'), ['KI-Mail senden', 'Mattermost-News senden vorbereiten']);
  assert.deepEqual(ziele('KI-Mail senden'), ['Freigabe-Push senden vorbereiten', 'SMTP-Fehler-Push senden vorbereiten']);
  assert.equal(nodes['KI-Mail senden'].onError, 'continueErrorOutput');
  assert.equal(nodes['KI-Mail senden'].type, 'n8n-nodes-base.executeWorkflow');
  assert.equal(nodes['KI-Mail senden'].parameters.workflowId.cachedResultName, 'Publish: Benachrichtigung');
  const zuPush = Object.entries(workflow.connections).filter(([, c]) => c.main.some((g) => g.some((v) => v.node === 'Freigabe-Push senden'))).map(([name]) => name);
  assert.deepEqual(zuPush, ['Freigabe-Push senden vorbereiten']);
  assert.deepEqual(ziele('Freigabe-Push senden'), ['Abschluss (immer genau 1 Item)']);
  assert.deepEqual(ziele('SMTP-Fehler-Push senden'), ['Abschluss (immer genau 1 Item)']);
});

test('Benachrichtigungsmail: HTML maskiert Eingaben, enthält Button und endet mit der ID', () => {
  const basis = extrahieren('Guten Tag <b>Lena</b> & Co,\n\nhier https://upload.example/ck03?a=1&b=2 der Link.');
  const fertig = einfuegen(basis, []);
  const mail = run('KI-Mail bauen', { refs: { 'Kurslinks in Entwurf einfügen': fertig } }).json;
  const html = veroeffentlichen(mail).mail_html;
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('Guten Tag &lt;b&gt;Lena&lt;/b&gt; &amp; Co'));
  assert.ok(!html.includes('<b>Lena</b>'));
  assert.ok(html.includes('https://ticket.emue365.de/#ticket/zoom/7'));
  assert.ok(html.includes('Ticket in Zammad öffnen'));
  assert.ok(html.includes('Entwurf wartet auf Freigabe'));
  assert.match(html, /ID-IT-xi8klGKdh8<\/div><\/td><\/tr><\/table><\/td><\/tr><\/table><div [^>]*>\[\[teams-karte:[A-Za-z0-9+/=]+\]\]<\/div><\/body><\/html>$/);
  assert.equal(mail.text.split('\n').pop(), 'ID-IT-xi8klGKdh8');
});

test('Entwurf: ein Satzanfang direkt hinter dem Link wird nicht in den Link gezogen', () => {
  for (const [reply, url] of [
    ['Guten Tag,\nUpload: https://example.org/upload.Wir freuen uns auf Sie.', 'https://example.org/upload'],
    ['Guten Tag,\nUpload: https://example.org/upload,Wir freuen uns auf Sie.', 'https://example.org/upload'],
    ['Guten Tag,\nUpload: https://example.org/a.b/c?x=1&Y=2.Wir freuen uns.', 'https://example.org/a.b/c?x=1&Y=2'],
  ]) {
    const out = extrahieren(reply);
    assert.ok(out.entwurf.includes(`${url}`) && !new RegExp(`${url.replace(/[.?]/g, '\\$&')}[.,]Wir`).test(out.entwurf), out.entwurf);
    assert.ok(out.entwurfHtml.includes(`<a href="${url.replace(/&/g, '&amp;')}">`), out.entwurfHtml);
    assert.ok(!/<a [^>]*>[^<]*Wir/.test(out.entwurfHtml), out.entwurfHtml);
  }
});

test('Entwurf: Links mit Großbuchstaben oder Punkten im Pfad bleiben unverändert', () => {
  const out = extrahieren('Guten Tag,\nsiehe https://example.org/Kurse/Datei.PDF und https://example.org/Seite.html.');
  assert.ok(out.entwurfHtml.includes('<a href="https://example.org/Kurse/Datei.PDF">'), out.entwurfHtml);
  assert.ok(out.entwurfHtml.includes('<a href="https://example.org/Seite.html">'), out.entwurfHtml);
});

test('Kurslink: der eingesetzte Link klebt nie an angrenzendem Text', () => {
  const entry = { code: '2027-CK03', kursart: 'CrashKurs', url: 'https://example.org/ck03' };
  for (const reply of [
    'Guten Tag,\nUpload:[KURSLINK: CrashKurs]Wir freuen uns.',
    'Guten Tag,\nUpload: [KURSLINK: CrashKurs].Wir freuen uns.',
    'Guten Tag,\nUpload: [KURSLINK: CrashKurs]\nWir freuen uns.',
  ]) {
    const out = einfuegen(extrahieren(reply), [{ status: 'link', entry, grund: 'Kurscode in der Mail' }]);
    assert.ok(/ https:\/\/example\.org\/ck03(\.)?[ \n]+Wir freuen uns\./.test(out.entwurf), out.entwurf);
    assert.ok(/<\/a>(\.)?( |<br>)Wir freuen uns\./.test(out.entwurfHtml), out.entwurfHtml);
  }
});

const BOUNCE = [
  'This is the mail system at host mail.dlrg.de.',
  '',
  "I'm sorry to have to inform you that your message could not",
  'be delivered to one or more recipients. It\'s attached below.',
  '',
  '<no-reply@dlrg.de>: host 192.168.100.145[192.168.100.145] said: 550 5.1.1',
  "   <no-reply@dlrg.de> User doesn't exist: no-reply@dlrg.de (in reply to RCPT",
  '   TO command)',
].join('\n');

test('Nur relevante Tickets: Zustellfehler-Tickets werden übersprungen', () => {
  const input = [
    { number: '1', owner_id: 5, state_id: 1, group_id: 9, title: 'Undelivered Mail Returned to Sender' },
    { number: '2', owner_id: 5, state_id: 1, group_id: 9, title: 'Mail delivery failed: returning message to sender' },
    { number: '3', owner_id: 5, state_id: 1, group_id: 9, title: 'AW: Delivery Status Notification (Failure)' },
    { number: '4', owner_id: 5, state_id: 1, group_id: 9, title: 'Frage zum Crashkurs' },
  ];
  assert.deepEqual(run('Nur relevante Tickets', { input }).map((i) => i.json.number), ['4']);
});

test('LLM-Eingabe: Zustellfehler-Meldungen (Bounce) bekommen keinen Entwurf', () => {
  const bounce = [
    artikel({ id: 1, from: 'MAILER-DAEMON@mail.dlrg.de (Mail Delivery System)', body: 'irgendein Text' }),
    artikel({ id: 1, from: 'Mail Delivery System <noreply@example.org>', body: BOUNCE }),
  ];
  for (const articles of bounce.map((a) => [a])) {
    assert.equal(run('LLM-Eingabe bauen', { input: [{ ...ticket, articles }] }).length, 0);
  }
});

test('LLM-Eingabe: ein Bounce nach der Team-Antwort löst keinen neuen Entwurf aus und fehlt im Verlauf', () => {
  const frage = artikel({ id: 1, body: 'Wo kann ich hochladen?', message_id: 'm1' });
  const antwort = artikel({ id: 2, sender: 'Agent', body: 'Hier der Link', created_at: '2026-11-02T10:00:00Z' });
  const bounce = artikel({ id: 3, from: 'MAILER-DAEMON@mail.dlrg.de', body: BOUNCE, created_at: '2026-11-02T10:05:00Z' });
  assert.equal(run('LLM-Eingabe bauen', { input: [{ ...ticket, articles: [frage, antwort, bounce] }] }).length, 0);
  const neu = run('LLM-Eingabe bauen', { input: [{ ...ticket, articles: [frage, antwort, bounce] }], tickets: '10042' });
  assert.equal(neu.length, 1);
  const nutzlast = JSON.parse(Buffer.from(neu[0].json.payloadB64, 'base64').toString('utf8'));
  assert.equal(nutzlast.mail.text, 'Wo kann ich hochladen?');
  assert.ok(!nutzlast.history.some((h) => /mail system/i.test(h.text)));
});

test('LLM-Eingabe: normale Mails mit Fehlercode-Wörtern bleiben erhalten', () => {
  const normal = [artikel({ id: 1, body: 'Meine Mail kam nicht an, Fehler 550 5.1.1 User unknown. Wo kann ich hochladen?' })];
  assert.equal(run('LLM-Eingabe bauen', { input: [{ ...ticket, articles: normal }] }).length, 1);
});

const neuerArtikel = (id, sender, body, extra = {}) => ({ id, sender, internal: false, body, content_type: 'text/plain', from: `${sender}@example.org`, created_at: `2026-11-0${id}T10:00:00Z`, ...extra });
const eingabeFuer = (articles, t = {}, tickets = '') => run('LLM-Eingabe bauen', { input: [{ ...ticket, ...t, articles }], tickets });
const nutzlast = (ergebnis) => JSON.parse(Buffer.from(ergebnis[0].json.payloadB64, 'base64').toString('utf8'));

test('LLM-Eingabe: Signatur und zitierter Verlauf werden entfernt, wenn die Vereinsmail im Ticket liegt', () => {
  const antwort = 'Ich komme gern. Muss ich etwas mitbringen?\n\nDLRG <a@b.de> schrieb am Mi. 9. Dez. 2026 um 19:17:\nHallo, bist du dabei?';
  const p = nutzlast(eingabeFuer([neuerArtikel(1, 'Agent', 'Hallo, bist du dabei?'), neuerArtikel(2, 'Customer', `${antwort}`)]));
  assert.equal(p.mail.text, 'Ich komme gern. Muss ich etwas mitbringen?');
  const q = nutzlast(eingabeFuer([neuerArtikel(1, 'Customer', 'Wann ist der Kurs?\n--\nRechtsform: e.V.\nFax 123')]));
  assert.equal(q.mail.text, 'Wann ist der Kurs?');
});

test('LLM-Eingabe: Zitat bleibt, wenn keine Vereinsmail im Ticket liegt, Weiterleitungen bleiben ganz', () => {
  const mail = 'Ich habe keinen Zugang.\n\nSeminarverwaltung schrieb am 28.10.2026:\nUpload bis 14.11.2026';
  assert.match(nutzlast(eingabeFuer([neuerArtikel(1, 'Customer', mail)])).mail.text, /Upload bis 14\.11\.2026/);
  const weiter = 'Zur Info.\n-------- Weitergeleitete Nachricht --------\nVon: x\nGesendet: heute\nIch bin krank.';
  assert.match(nutzlast(eingabeFuer([neuerArtikel(1, 'Agent', 'Hallo'), neuerArtikel(2, 'Customer', weiter)])).mail.text, /Ich bin krank/);
});

test('LLM-Eingabe: aus Seminar-App-Mails bleibt nur die Frage', () => {
  const mail = 'Dies ist eine automatische Benachrichtigung.\nIm Seminar Kraul 2 hat Kim Muster folgende Frage gestellt:\nHallo, ich bin krank.\nFrage beantworten (über den Status).\nDeutsche Lebens-Rettungs-Gesellschaft';
  assert.equal(nutzlast(eingabeFuer([neuerArtikel(1, 'Customer', mail)])).mail.text, 'Im Seminar Kraul 2 hat Kim Muster folgende Frage gestellt:\n\nHallo, ich bin krank.');
});

test('LLM-Eingabe: echte Anhänge werden genannt, HTML-Fassung und Signaturbilder nicht', () => {
  const attachments = [
    { filename: 'message.html', size: '900', preferences: { 'content-alternative': true } },
    { filename: 'image001.png', size: '17000', preferences: { 'Content-Type': 'image/png', 'Content-ID': 'x' } },
    { filename: 'Attest.pdf', size: '50000', preferences: { 'Content-Type': 'application/pdf' } },
    { filename: 'foto.jpg', size: '2000000', preferences: { 'Content-Type': 'image/jpeg', 'Content-ID': 'y' } },
  ];
  assert.deepEqual(nutzlast(eingabeFuer([neuerArtikel(1, 'Customer', 'anbei', { attachments })])).mail.attachments, ['Attest.pdf', 'foto.jpg']);
});

test('LLM-Eingabe: Rundschreiben, Festgruß, Abwesenheit und reiner Dank bekommen keinen Entwurf', () => {
  assert.equal(eingabeFuer([neuerArtikel(1, 'Customer', 'Anbei das Rundschreiben.')], { title: '[DLRG Ausbildung] RS 2026-103 Statistik' }).length, 0);
  assert.equal(eingabeFuer([neuerArtikel(1, 'Customer', 'Gruß Max')], { title: 'Weihnachtsgruß' }).length, 0);
  assert.equal(eingabeFuer([neuerArtikel(1, 'Customer', 'Ich bin nicht da.')], { title: 'Automatische Antwort: Kurs' }).length, 0);
  const dank = [neuerArtikel(1, 'Agent', 'Alles klar.'), neuerArtikel(2, 'Customer', 'Vielen herzlichen Dank und schöne Feiertage!')];
  assert.equal(eingabeFuer(dank).length, 0);
  assert.equal(eingabeFuer(dank, {}, '10042').length, 1, 'per Formular angefordert');
});

test('LLM-Eingabe: Dank mit Anliegen und Fragen zum Rundschreiben bekommen einen Entwurf', () => {
  assert.equal(eingabeFuer([neuerArtikel(1, 'Agent', 'Ok'), neuerArtikel(2, 'Customer', 'Danke, leider bin ich krank.')]).length, 1);
  assert.equal(eingabeFuer([neuerArtikel(1, 'Customer', 'Vielen Dank!')]).length, 1);
  assert.equal(eingabeFuer([neuerArtikel(1, 'Customer', 'Gilt das auch für uns?')], { title: 'Rundschreiben Statistik' }).length, 1);
});

function entwurfFuer(mail, reply = 'Hallo,\nbitte hochladen.') {
  const payloadB64 = b64({ context: '', history: [], mail: { subject: 'Kurs', text: 'anbei', ...mail } });
  return run('Antwortentwurf extrahieren', { json: ollama(reply), refs: { 'LLM-Eingabe bauen': { ...eingabe, payloadB64 } } }).json;
}

test('Antwortentwurf: Nachweise per E-Mail setzen immer beide Prüfnotizen, ohne Doppel', () => {
  const out = entwurfFuer({ text: 'anbei mein Erste-Hilfe-Schein', attachments: ['scan.pdf'] }, '[INTERN: Upload-Status prüfen – bitte]\n[INTERN: Anhang prüfen: scan.pdf]\nHallo,\nbitte hochladen.');
  assert.deepEqual(out.hinweise, [
    'Nachweise kamen per E-Mail – Upload durch die Person prüfen',
    'Upload-Status prüfen – Unterlagen vollständig und fristgerecht? Kursgebühr bezahlt?',
    'Anhang prüfen: scan.pdf',
  ]);
});

test('Antwortentwurf: ohne Anhang oder ohne Nachweis keine Pflichtnotizen', () => {
  assert.deepEqual(entwurfFuer({ text: 'Wo lade ich meinen Nachweis hoch?' }).hinweise, []);
  assert.deepEqual(entwurfFuer({ text: 'anbei die Rechnung', attachments: ['rechnung.pdf'] }).hinweise, []);
});
