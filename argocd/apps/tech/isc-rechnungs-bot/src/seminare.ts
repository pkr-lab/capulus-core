import { addTage, parseIsoTag, tageZwischen, type Tag } from "./datum.js";

export type SeminarListenEintrag = {
  id: string;
  titel: string;
  beginn: string;
  status: string;
  anmeldungen: number;
  fachbereich: string;
};

export type Fenster = { von: Tag; bis: Tag };

export function fenster(heute: Tag, rueckblickTage: number, horizontTage: number): Fenster {
  return { von: addTage(heute, -rueckblickTage), bis: addTage(heute, horizontTage) };
}

export function jahreIm({ von, bis }: Fenster): number[] {
  return Array.from({ length: bis.j - von.j + 1 }, (_, index) => von.j + index);
}

export function imFenster(eintrag: SeminarListenEintrag, { von, bis }: Fenster): boolean {
  const beginn = parseIsoTag(eintrag.beginn);
  if (!beginn) return false;
  if (/abgesagt|storniert|gelöscht/i.test(eintrag.status)) return false;
  return tageZwischen(von, beginn) >= 0 && tageZwischen(beginn, bis) >= 0;
}

export function waehleSeminare(liste: SeminarListenEintrag[], zeitraum: Fenster): SeminarListenEintrag[] {
  const eindeutig = new Map(liste.map((eintrag) => [eintrag.id, eintrag]));
  return [...eindeutig.values()]
    .filter((eintrag) => imFenster(eintrag, zeitraum))
    .sort((a, b) => a.beginn.localeCompare(b.beginn) || a.id.localeCompare(b.id));
}
