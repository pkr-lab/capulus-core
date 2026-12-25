import { createHash } from "node:crypto";
import { anschrift, glatt, istPlatzhalterAnschrift } from "./einteilung.js";

export type Eintrag = { id: string; text: string; sperrtLoeschen: boolean };

export type Vergleich = {
  person1: string;
  person2: string;
  loeschbar: Record<string, boolean>;
  felder: Record<string, Record<string, Eintrag[]>>;
};

export type FeldWert = { feld: string; wert: string };

export type PlatzhalterFeld = "kontakte" | "adresse";

export type Platzhalter = { person: string; seite: 1 | 2; feld: PlatzhalterFeld; eintrag: string; wert: string };

export type PlatzhalterListe = { mails: string[]; anschriften: string[] };

const STAMMFELDER = new Set(["name", "geschlecht", "geburt"]);
const EINDEUTIG: Record<string, string> = {
  geschlecht: "Geschlecht",
  geburt: "Geburtsdatum",
  dlrgManagerId: "DLRG-Manager-ID",
  ausweisNummer: "Ausweisnummer",
};

function werte(vergleich: Vergleich, feld: string, id: string): Eintrag[] {
  return vergleich.felder[feld]?.[id] ?? [];
}

export function widersprueche(vergleich: Vergleich, original: string, duplikat: string): string[] {
  return Object.entries(EINDEUTIG)
    .filter(([feld]) => {
      const a = werte(vergleich, feld, original).map((e) => glatt(e.text)).join("|");
      const b = werte(vergleich, feld, duplikat).map((e) => glatt(e.text)).join("|");
      return a !== "" && b !== "" && a !== b;
    })
    .map(([, titel]) => `${titel} widerspricht sich`);
}

export function amDuplikat(vergleich: Vergleich, duplikat: string): FeldWert[] {
  return Object.keys(vergleich.felder)
    .filter((feld) => !STAMMFELDER.has(feld))
    .flatMap((feld) => werte(vergleich, feld, duplikat).map((e) => ({ feld, wert: e.text })));
}

export function offeneEintraege(vergleich: Vergleich, original: string, duplikat: string): FeldWert[] {
  return amDuplikat(vergleich, duplikat).filter(({ feld, wert }) => {
    const gleich = feld === "adresse" ? anschrift : glatt;
    return !werte(vergleich, feld, original).some((e) => gleich(e.text) === gleich(wert));
  });
}

function gehoertZu(mail: string, name: string): boolean {
  const teile = mail.split("@")[0]?.split(/[._-]/) ?? [];
  const namen = new Set(glatt(name).split(/[ -]/));
  return teile.every((teil) => namen.has(teil));
}

export function platzhalter(vergleich: Vergleich, ids: string[], liste: PlatzhalterListe): Platzhalter[] {
  return ids.flatMap((person) => {
    const name = werte(vergleich, "name", person).map((e) => e.text).join(" ");
    const besitzer = liste.mails.filter((mail) => gehoertZu(mail, name));
    const treffer = (feld: PlatzhalterFeld, passt: (text: string) => boolean): Platzhalter[] =>
      werte(vergleich, feld, person)
        .filter((e) => passt(e.text))
        .map((e) => ({ person, seite: vergleich.person1 === person ? 1 : 2, feld, eintrag: e.id, wert: e.text }));
    const mails = treffer("kontakte", (text) => {
      const adresse = glatt(text).match(/[^\s:<>()]+@[^\s<>()]+/)?.[0];
      return adresse !== undefined && liste.mails.includes(adresse) && !besitzer.includes(adresse);
    });
    const anschriften = besitzer.length > 0 ? [] : treffer("adresse", (text) => istPlatzhalterAnschrift(text, liste.anschriften));
    return [...mails, ...anschriften];
  });
}

export function sperren(vergleich: Vergleich, duplikat: string): FeldWert[] {
  return Object.keys(vergleich.felder).flatMap((feld) =>
    werte(vergleich, feld, duplikat)
      .filter((e) => e.sperrtLoeschen)
      .map((e) => ({ feld, wert: e.text })),
  );
}

export function fingerabdruck(vergleich: Vergleich, original: string, duplikat: string): string {
  const stand = [original, duplikat].map((id) =>
    Object.keys(vergleich.felder)
      .sort()
      .map((feld) => [feld, werte(vergleich, feld, id).map((e) => glatt(e.text)).sort()]),
  );
  return createHash("sha256").update(JSON.stringify([original, duplikat, stand])).digest("hex").slice(0, 16);
}
