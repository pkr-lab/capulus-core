'use strict';

const { detectKursart } = require('./kurslinks');

const KURSCODE = /\b(?:20)?\d{2}-(?:CK|PK|KK|ESK)\d{1,3}(?!\d)/i;
const NACHWEIS = /nachweis|unterlagen|urkunde|zertifikat|erste[- .]?hilfe|eh-schein|selbsterklärung|upload|hochlad|hochgeladen|bescheinigung|\blink\b|\banbei\b|im anhang/i;
const KURSWORT = /kurs\b|lehrgang|seminar|prüfung/i;
const EH_LEHRGANG = /erste[- .]?hilfe[- ]?(kurs|lehrgang|fortbildung|ausbildung)/i;
const TRAINING = /schwimmtraining|juniorretter|freischwimm|seepferdchen|donnerstag/i;
const ABSAGE = /absage|abzusagen|absagen|abmeld|abzumelden|storn|zurücktreten|rücktritt/i;
const FORMULARFRAGE = /formular|vordruck|vorlage|zweizeiler/i;
const EINGANG = /(ist|sind) (bei uns )?eingegangen|bestätigen (den|Ihren|deinen) Eingang|haben (wir )?[^.\n]{0,60}erhalten\b|liegt uns vor|liegen uns vor/i;
const ANREDE_HERR_FRAU = /^\s*(guten (tag|morgen|abend)|hallo|liebe[rn]?|sehr geehrte[rn]?)[^\n]*\b(herr|frau) /im;
const ANREDE_UNPERSOENLICH = /^[ \t]*(guten (tag|morgen|abend)|hallo|liebe[rn]?|sehr geehrte[rn]?)[^\n]*\b(herrn?|frau|damen und herren)\b[^\n]*$/im;
const DU_FORM = /\b(du|dir|dich|dein|deine|deinen|deinem)\b/i;
const ANMELDUNG = /angemeldet|anmeldung|rechnung|überwies|überweis|beitrag|bezahlt|zahlung/i;
const BESTAETIGUNG = /wir bestätigen|(anmeldung|mitgliedschaft|zahlung|platz)\b[^.\n]{0,40}\b(ist|sind|wurde)\b[^.\n]{0,30}(eingegangen|bestätigt|perfekt|vollständig|gesichert)/i;
const NUR_BEDINGT = /\bob\b|\?|\b(sobald|wenn|falls|bis)\b[^,.]{0,40}\b(anmeldung|mitgliedschaft|zahlung|platz)\b/i;
const FRIST_UNKLAR = /zeitnah|anmeldebestätigung/i;
const FRISTDATUM = /\bbis (spätestens )?(zum |einschließlich )?(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(,? (um )?\d{1,2}([:.]\d{2})? Uhr,?)?/gi;
const FRISTEN = [
  {
    kurs: /-CK\d|crash/i,
    fakt: 'Upload-Frist: spätestens 7 Tage vor Kursbeginn (Samstag bis 12 Uhr), sonst keine Teilnahme. Nenne sie wörtlich und rechne kein Datum aus.',
    vorhanden: /7 Tage vor (dem )?Kursbeginn/i,
    ersatz: 'bis spätestens 7 Tage vor Kursbeginn (Samstag bis 12 Uhr)',
    satz: ['Alle Nachweise müssen spätestens 7 Tage vor Kursbeginn (Samstag bis 12 Uhr) hochgeladen sein, sonst ist keine Teilnahme möglich.'],
  },
  {
    kurs: /-PK\d|prüfungskurs/i,
    fakt: 'Upload-Frist: Datum und Uhrzeit stehen in der E-Mail der Seminarverwaltung zum Kurs. Verweise genau darauf.',
    vorhanden: /Seminarverwaltung/i,
    falsch: /(bis )?spätestens 7 Tage vor (dem )?Kursbeginn( \(Samstag bis 12 Uhr\))?/gi,
    ersatz: 'bis zu der in der E-Mail der Seminarverwaltung genannten Frist',
    satz: ['Die Frist für den Upload steht in der E-Mail der Seminarverwaltung zum Kurs.'],
  },
  {
    kurs: /-ESK\d|\bESK\b|erwachsenenschwimm/i,
    fakt: 'Frist für die Selbsterklärung: bis zum Tag vor Kursbeginn.',
  },
];
const UNI_KURS = /CK-?\s?Uni\b|crash\s?kurs[^\n]{0,60}\bUni(versität)?[\s-]+Koblenz|\bUni(versität)?[\s-]+Koblenz[^\n]{0,60}crash\s?kurs/i;
const UNI_CODE = '2027-CK-UNI';
const AUSBILDER = /\bzum? ausbilder|ausbilder(in)?[\s-]?(re?tt?ungs|schwimm|schein|ausbildung|lehrgang)|lehrschein/i;
const WIEDERGEGEBEN = /(e-?mail|mail|nachricht)[^.!?]{0,60}\b(sagt|steht|hieß|heißt)\b|\bmir wurde gesagt|\buns wurde gesagt|\blaut (der |ihrer |eurer )?(e-?mail|mail)/i;
const ZERTIFIKATFRAGE = /theorie[\s-]*zertifikat|zertifikate\b|e-?learning/i;
const ZERTIFIKATKURS = /-(CK|PK)|crash|prüfungskurs/i;
const ZERTIFIKATSATZ = 'Für die Teilnahme sind alle 11 Theorie-Zertifikate aus dem E-Learning nötig.';
const HALB_SIEBEN = /\b18[:.]30\b/;
const TREFFPUNKTFRAGE = /treffpunkt|nachhol|nachzuholen|\bwo (genau|ist|sind|treffen|soll|muss|findet)/i;
const HALLENBAD_ANSCHRIFT = 'Schillerring 9, 56626 Andernach';
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const BIC = /\b(BIC:? )([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/g;
const MITGLIEDSBEITRAG = /mitgliedsbeitr|mitgliedschaft|mitglied(er)? werden|zahlungsbedingung|jahresbeitrag/i;
const SUMME = /(gesamt|insgesamt|zusammen|summe)[^\n]*?\d+ ?(€|euro)/i;
const TEAMADRESSE = 'ausbildung@andernach.dlrg.de';
const TRAINING_WARTELISTE = /andernach\.warteliste@|kurse-und-sicherheit\/warteliste/i;

function sichereTreffer(isc) {
  const ergebnis = isc && isc.ergebnis;
  return ergebnis && ergebnis.ok ? (ergebnis.treffer || []).filter((t) => t.sicherheit === 'email') : [];
}

function kursHinweis(mailText, history, treffer) {
  const verlauf = history.map((e) => e.text).join('\n');
  const code = mailText.match(KURSCODE) || (treffer.length ? null : verlauf.match(KURSCODE));
  if (code) return code[0].toUpperCase();
  if (treffer.length) return treffer[0].titel;
  const art = detectKursart(mailText);
  if (art) return art.label;
  return KURSWORT.test(mailText) && !EH_LEHRGANG.test(mailText) ? 'Kurs' : '';
}

function ohneTags(text) {
  let rest = String(text);
  let vorher;
  do {
    vorher = rest;
    rest = rest.replace(/<[^>]*>/g, '');
  } while (rest !== vorher);
  return rest;
}

function absenderName(mail) {
  const from = String(mail.from || '');
  if (/@andernach\.dlrg|no-?reply/i.test(from)) return null;
  let name = ohneTags(from).replace(/\S+@\S+/g, '').replace(/["']/g, '').trim();
  if (name.includes(',')) name = name.split(',').reverse().join(' ').trim();
  const teile = name.split(/\s+/).filter(Boolean);
  if (teile.length < 2) return null;
  return String(mail.text || '').toLowerCase().includes(teile[0].toLowerCase()) ? { vorname: teile[0], voll: teile.join(' ') } : null;
}

function ermittle(input) {
  const mail = (input && input.mail) || {};
  const text = `${mail.subject || ''}\n${mail.text || ''}`;
  const treffer = sichereTreffer(input && input.isc);
  const wartend = treffer.filter((t) => t.status === 'Warteliste');
  const kurs = kursHinweis(text, (input && input.history) || [], treffer);
  const training = TRAINING.test(text) && !KURSCODE.test(text) && !treffer.length;
  const offen = treffer.some((t) => (t.voraussetzungen || []).some((v) => !v.erfuellt));
  const nachweis = NACHWEIS.test(text);
  const ausbildung = input && input.profile === 'ausbildung';
  const link = Boolean(ausbildung && kurs && !training && (nachweis || (offen && !ABSAGE.test(text))));
  const uni = UNI_KURS.test(text);
  return {
    uni,
    ausbilder: AUSBILDER.test(text),
    beitrag: Boolean(input && input.profile === 'ausbildung') && MITGLIEDSBEITRAG.test(text) && !/kurs|lehrgang|seminar/i.test(text),
    hallenbad: Boolean(input && input.profile === 'ausbildung') && !training && HALB_SIEBEN.test(text) && TREFFPUNKTFRAGE.test(text),
    zertifikate: Boolean(input && input.profile === 'ausbildung') && ZERTIFIKATFRAGE.test(text) && (uni || ZERTIFIKATKURS.test(kurs)),
    wiedergegeben: WIEDERGEGEBEN.test(text),
    team: Boolean(input && input.profile === 'ausbildung'),
    du: /\b(du|dich|dir|deine?[mnr]?)\b/i.test(mail.text || '') && !/\b(Sie|Ihnen|Ihre?[mnr]?)\b/.test(mail.text || ''),
    link: link ? (uni ? UNI_CODE : kurs) : '',
    warteliste: wartend.map((t) => t.titel),
    kurswarteliste: wartend.length > 0 || Boolean(kurs && !training && /warteliste/i.test(text)),
    anhaenge: Boolean(mail.attachments && mail.attachments.length),
    formular: /selbsterklärung/i.test(text) && FORMULARFRAGE.test(text),
    kurs: Boolean(kurs && !training),
    name: absenderName(mail),
    anmeldung: ANMELDUNG.test(text),
    stand: treffer.length > 0,
    frist: link && !uni && !wartend.length && !/warteliste/i.test(text) ? FRISTEN.find((r) => r.kurs.test(kurs)) || null : null,
  };
}

function faktenBlock(f) {
  const zeilen = [];
  if (f.warteliste.length) {
    zeilen.push(`Die Person steht für „${f.warteliste.join('“, „')}“ auf der Warteliste und hat noch keinen festen Platz. Sage das in einem Satz klar.`);
  }
  if (f.kurswarteliste) {
    zeilen.push('Nenne die Kurs-Warteliste beim Namen. Es geht um die Warteliste eines Kurses, nicht um die Warteliste fürs Schwimmtraining. Nenne weder deren Formular noch andernach.warteliste@dlrg.org.');
  }
  if (f.link) {
    zeilen.push(`Setze den Upload-Link: eine eigene Zeile mit [KURSLINK: ${f.link}], davor ein Satz, der ihn ankündigt.${f.kurswarteliste ? ' Sage dazu, dass damit noch kein Platz zugesagt ist.' : ''}`);
  }
  if (f.formular) zeilen.push('Ein selbst verfasster Text reicht nicht als Selbsterklärung. Setze [ANHANG: Selbsterklärung] in eine eigene Zeile.');
  if (f.anhaenge) zeilen.push('Du kennst den Inhalt der Anhänge nicht: Schreibe nicht, dass etwas eingegangen, angekommen oder erhalten ist.');
  if (f.frist) zeilen.push(`${f.frist.fakt} Schreibe nicht „zeitnah“.`);
  if (f.anmeldung) {
    zeilen.push(
      f.stand
        ? 'Zu Anmeldung und Zahlung gilt nur, was der geprüfte Anmeldestand nennt. Bestätige nichts darüber hinaus.'
        : 'Du weißt nicht, ob Anmeldung, Zahlung oder Mitgliedschaft eingegangen sind. Bestätige nichts davon.',
    );
  }
  if (f.uni) {
    zeilen.push('Es geht um den Crashkurs mit der Universität Koblenz (2027-CK-Uni Koblenz). Die Upload-Frist ist dafür nicht bekannt, die Frist der anderen Kurse gilt nicht. Nenne keine. Wird danach gefragt, setze [BITTE PRÜFEN: Frist zum Uni-Kurs].');
  }
  if (f.hallenbad) {
    zeilen.push(`Der Treffpunkt um 18:30 Uhr ist am Hallenbad Andernach, ${HALLENBAD_ANSCHRIFT}. Nenne das Hallenbad mit dieser Anschrift und keinen anderen Ort.`);
  }
  if (f.beitrag) {
    zeilen.push('Es geht um die Mitgliedschaft. Auch Zahlungsfragen dazu beantwortet die Seite https://andernach.dlrg.de/ortsgruppe/mitglied-werden/. Verlinke keine Teilnahmebedingungen, sie gelten nur für Kurse. Nenne Einzelbeträge, rechne nichts zusammen und nenne keine Summe. Der Verein zieht die Beiträge per Lastschrift ein: Nenne keine Bankverbindung und keine Überweisung.');
  }
  if (f.zertifikate) {
    zeilen.push('Es sind immer alle 11 Theorie-Zertifikate aus dem E-Learning nötig. Nennt die Person eine kleinere Zahl, etwa aus einer E-Mail, stelle klar, dass es 11 sind.');
  }
  if (f.wiedergegeben && !f.zertifikate) {
    zeilen.push('Die Person gibt wieder, was in einer Nachricht stand. Du kennst diese Nachricht nicht. Bestätige die Angabe nicht, schreibe, dass wir das prüfen und uns melden, und setze [BITTE PRÜFEN: Angabe aus der Nachricht].');
  }
  if (f.ausbilder) {
    zeilen.push('Frage zur Ausbildung als Ausbilder: Mache kein Angebot, sage nichts zu und nenne keine Kurse. Schreibe, dass wir die Anfrage prüfen und uns melden, und setze [BITTE PRÜFEN: Unterstützung bei der Ausbilder-Ausbildung].');
  }
  if (f.name) zeilen.push(`Anrede: „Guten Tag ${f.name.voll},“, beim Du „Hallo ${f.name.vorname},“. Ohne „Herr“, „Frau“ oder „Damen und Herren“.`);
  if (!zeilen.length) return '';
  return `## Fall-Fakten (vom System geprüft, verbindlich, gehen allen anderen Regeln vor)\n\n${zeilen.map((z) => `- ${z}`).join('\n')}`;
}

function ergaenzeLink(reply, f) {
  if (!f.link || /\[KURSLINK:/.test(reply)) return { reply, ergaenzt: false };
  const du = DU_FORM.test(reply);
  const satz = du ? 'Deine Nachweise kannst du über diesen Link hochladen:' : 'Ihre Nachweise können Sie über diesen Link hochladen:';
  return { reply: `${reply.trimEnd()}\n\n${satz}\n[KURSLINK: ${f.link}]`, ergaenzt: true };
}

function glaetteAnrede(reply, f) {
  if (!ANREDE_UNPERSOENLICH.test(reply)) return reply;
  const gruss = DU_FORM.test(reply) ? 'Hallo' : 'Guten Tag';
  const name = f.name ? ` ${DU_FORM.test(reply) ? f.name.vorname : f.name.voll}` : '';
  return reply.replace(ANREDE_UNPERSOENLICH, `${gruss}${name},`);
}

function ersetzeFristdatum(reply, f, quelle) {
  const belegt = new Set([...quelle.matchAll(/(\d{1,2})\.(\d{1,2})\./g)].map((m) => `${Number(m[1])}.${Number(m[2])}`));
  let ersetzt = false;
  const neu = reply.replace(FRISTDATUM, (treffer, ...teile) => {
    if (belegt.has(`${Number(teile[2])}.${Number(teile[3])}`)) return treffer;
    ersetzt = true;
    return (f.frist && f.frist.ersatz) || 'bis [BITTE PRÜFEN: Frist]';
  });
  return { reply: neu, ersetzt };
}

function ergaenzeFrist(reply, f) {
  if (!f.frist || !f.frist.satz || f.frist.vorhanden.test(reply) || !/\[KURSLINK:/.test(reply)) return reply;
  return `${reply.trimEnd()}\n\n${f.frist.satz[0]}`;
}

function bestaetigt(text, f) {
  if (EINGANG.test(text)) return true;
  if (f.stand) return false;
  return text.split(/(?<=[.!?])\s+|\n+/).some((satz) => BESTAETIGUNG.test(satz) && !NUR_BEDINGT.test(satz));
}

function pruefe(reply, f, { ergaenzt = false, wissen = '' } = {}) {
  const text = reply.replace(/\[INTERN:[^\]]*\]/g, '');
  const hinweise = [];
  if (ergaenzt) hinweise.push('Upload-Link wurde automatisch ergänzt, bitte Text prüfen');
  if (bestaetigt(text, f)) hinweise.push('Entwurf bestätigt Eingang, Anmeldung oder Zahlung, bitte prüfen');
  if (f.link && FRIST_UNKLAR.test(text)) hinweise.push('Upload-Frist ist ungenau angegeben, bitte prüfen');
  if (ANREDE_HERR_FRAU.test(text)) hinweise.push('Anrede mit Herr oder Frau, bitte prüfen');
  if (f.warteliste.length && !/wartelist/i.test(text.replace(/https?:\/\/\S+/g, ''))) hinweise.push('Person steht laut ISC auf der Warteliste, der Entwurf sagt das nicht');
  if (f.kurs && TRAINING_WARTELISTE.test(text)) hinweise.push('Entwurf verweist auf die Warteliste fürs Schwimmtraining, hier geht es um einen Kurs');
  if (f.formular && !/\[ANHANG:/.test(text)) hinweise.push('Selbsterklärung wurde erfragt, aber nicht angehängt');
  const fremd = (text.match(/https?:\/\/[^\s<>)\]]+/g) || []).map((u) => u.replace(/[.,;:!?]+$/, '')).filter((u) => !wissen.includes(u));
  if (fremd.length) hinweise.push(`Adresse steht nicht im Firmenwissen: ${fremd.join(', ')}`);
  return hinweise;
}

function ohneTeamverweis(reply, f) {
  if (!f.team) return reply;
  let ersetzt = false;
  return reply
    .split('\n')
    .map((zeile) => {
      if (!zeile.includes(TEAMADRESSE)) return zeile;
      return zeile
        .split(/(?<=[.!?])\s+/)
        .map((satz) => {
          if (!satz.includes(TEAMADRESSE)) return satz;
          if (ersetzt) return '';
          ersetzt = true;
          return f.du ? 'Bei Rückfragen antworte einfach auf diese E-Mail.' : 'Bei Rückfragen antworten Sie einfach auf diese E-Mail.';
        })
        .filter(Boolean)
        .join(' ');
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

function mitUniLink(reply, f) {
  return f.uni ? reply.replace(/\[KURSLINK:[^\]]*\]/g, `[KURSLINK: ${UNI_CODE}]`) : reply;
}

function ergaenzeAnschrift(reply, f) {
  return f.hallenbad && !/schillerring/i.test(reply)
    ? reply.replace(/Andernacher Hallenbad|Hallenbad(?: in)?(?: Andernach)?/, `$& (${HALLENBAD_ANSCHRIFT})`)
    : reply;
}

function pruefeTreffpunkt(reply, f) {
  const andererOrt = reply.split(/(?<=[.!?])\s+/).some((satz) => /lehrsaal|augsbergweg|balthasar/i.test(satz) && !/\bnicht\b/i.test(satz));
  return f.hallenbad && (!/hallenbad/i.test(reply) || andererOrt)
    ? `[BITTE PRÜFEN: Treffpunkt ist um 18:30 Uhr das Hallenbad Andernach]\n\n${reply}`
    : reply;
}

function ergaenzeZertifikate(reply, f) {
  return f.zertifikate && !/\b(11|elf)\b/i.test(reply) ? `${reply.trimEnd()}\n\n${ZERTIFIKATSATZ}` : reply;
}

function ohneErfundenesKonto(reply, bekannt) {
  const vorrat = bekannt.replace(/\s/g, '');
  const ersetzt = reply
    .replace(IBAN, (iban) => (vorrat.includes(iban.replace(/\s/g, '')) ? iban : '[BITTE PRÜFEN: IBAN]'))
    .replace(BIC, (treffer, vorne, bic) => (vorrat.includes(bic) ? treffer : `${vorne}[BITTE PRÜFEN: BIC]`));
  return { reply: ersetzt, geaendert: ersetzt !== reply };
}

function ohneSummen(reply, f) {
  if (!f.beitrag) return reply;
  return reply
    .split('\n')
    .map((zeile) =>
      zeile
        .replace(/ ?(x ?\d+ )?= ?\d+ ?(€|Euro)/gi, '')
        .split(/(?<=[.!?:])\s+(?=[A-ZÄÖÜ])/)
        .filter((satz) => !SUMME.test(satz))
        .join(' '),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

function nachbearbeiten(reply, f, wissen, quelle = '') {
  const { reply: mitLink, ergaenzt } = ergaenzeLink(glaetteAnrede(mitUniLink(ohneTeamverweis(reply, f), f), f), f);
  const konto = ohneErfundenesKonto(ohneSummen(mitLink, f), `${wissen || ''}\n${quelle}`);
  const belegt = ersetzeFristdatum(konto.reply, f, quelle);
  const richtig = f.frist && f.frist.falsch ? belegt.reply.replace(f.frist.falsch, f.frist.ersatz) : belegt.reply;
  const fertig = pruefeTreffpunkt(ergaenzeAnschrift(ergaenzeZertifikate(ergaenzeFrist(richtig, f), f), f), f);
  const hinweise = pruefe(fertig, f, { ergaenzt, wissen });
  if (konto.geaendert) hinweise.push('Bankverbindung stand nicht im Wissen und wurde entfernt, bitte prüfen');
  if (belegt.ersetzt) hinweise.push('Fristdatum stand weder in der Mail noch im Anmeldestand und wurde ersetzt, bitte prüfen');
  return hinweise.length ? `${hinweise.map((h) => `[INTERN: ${h}]`).join('\n')}\n\n${fertig}` : fertig;
}

module.exports = { ohneTags, ermittle, faktenBlock, ergaenzeLink, pruefe, nachbearbeiten };
