import { parseDeTag, parseDeZeitpunkt, minutenVon, parseIsoTag, parseBeginn } from "./datum.js";
const SPALTEN = {
    nachname: "Nachname",
    vorname: "Vorname",
    rolle: "Rolle",
    status: "Status",
    bestaetigtTn: "Bestätigt Tn",
    rechnung: "Rechnung",
    verwalter: "Verwalter",
    bezahlt: "Bezahlt",
};
export function normalisiere(text) {
    return text.replace(/\s+/g, " ").trim();
}
export function spaltenIndex(kopf, bezeichnung) {
    const ziel = normalisiere(bezeichnung);
    return kopf.findIndex((eintrag) => {
        const text = normalisiere(eintrag);
        return text === ziel || text.startsWith(`${ziel} `);
    });
}
function istJa(zelle) {
    if (!zelle)
        return false;
    const wert = normalisiere(zelle.f ?? zelle.t).toLocaleLowerCase("de-DE");
    return wert === "ja";
}
export function parseSeminar(roh) {
    const tag = parseIsoTag(roh.meldeDatum);
    const zeit = /^(\d{1,2}):(\d{2})/.exec(roh.meldeZeit.trim());
    const beginn = parseBeginn(roh.kopfText);
    const ziel = Number(roh.zahlungsziel);
    if (!tag || !beginn || !Number.isInteger(ziel) || ziel < 0)
        return undefined;
    const stunde = zeit ? Number(zeit[1]) : 0;
    const minute = zeit ? Number(zeit[2]) : 0;
    return { meldeschlussMinuten: minutenVon(tag, stunde, minute), beginn, zahlungsziel: ziel };
}
export function parseTeilnehmer(kopf, zeilen) {
    const index = Object.fromEntries(Object.entries(SPALTEN).map(([schluessel, name]) => [schluessel, spaltenIndex(kopf, name)]));
    if (Object.values(index).some((wert) => wert < 0))
        return undefined;
    return zeilen.map((zeile) => {
        const text = (spalte) => normalisiere(zeile.zellen[index[spalte]]?.t ?? "");
        const flag = (spalte) => istJa(zeile.zellen[index[spalte]]);
        return {
            anmNr: zeile.anmNr,
            nachname: text("nachname"),
            vorname: text("vorname"),
            rolle: text("rolle"),
            status: text("status"),
            bestaetigtTn: flag("bestaetigtTn"),
            rechnung: flag("rechnung"),
            verwalter: flag("verwalter"),
            bezahlt: flag("bezahlt"),
        };
    });
}
export function parseGesamtzeilen(fussText) {
    const match = /von\s+(\d+)\s+Zeile/.exec(fussText);
    return match ? Number(match[1]) : undefined;
}
export function parseHistorie(zeilen) {
    const ergebnis = [];
    for (const zeile of zeilen) {
        const zeitpunkt = parseDeZeitpunkt(zeile[0] ?? "");
        const status = normalisiere(zeile[1] ?? "");
        if (zeitpunkt && status)
            ergebnis.push({ minuten: zeitpunkt.minuten, tag: zeitpunkt.tag, status });
    }
    return ergebnis;
}
export function parseRechnungsNummern(text) {
    return [...new Set(text.match(/\d{5,9}-SEMAPP-\d{4}-\d{2}-\d{3,}/g) ?? [])];
}
export function parseRechnungsZeilen(kopf, zeilen) {
    const nummer = spaltenIndex(kopf, "Rech.Nr");
    const datum = spaltenIndex(kopf, "Rechnungsdatum");
    const faellig = spaltenIndex(kopf, "Fällig");
    const empfaenger = spaltenIndex(kopf, "Empfänger");
    const status = spaltenIndex(kopf, "Status");
    if ([nummer, datum, faellig, empfaenger, status].some((wert) => wert < 0))
        return [];
    const ergebnis = [];
    for (const zeile of zeilen) {
        const rechnungsdatum = parseDeTag(zeile[datum] ?? "");
        const faelligTag = parseDeTag(zeile[faellig] ?? "");
        const rechnungsnummer = normalisiere(zeile[nummer] ?? "");
        if (!rechnungsdatum || !faelligTag || !rechnungsnummer)
            continue;
        ergebnis.push({
            nummer: rechnungsnummer,
            datum: rechnungsdatum,
            faellig: faelligTag,
            empfaenger: normalisiere(zeile[empfaenger] ?? ""),
            status: normalisiere(zeile[status] ?? "").toLocaleLowerCase("de-DE"),
        });
    }
    return ergebnis;
}
