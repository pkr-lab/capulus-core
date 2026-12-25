import { ValidationError } from "./basis.js";
import { heuteInBerlin } from "./abfrage.js";
import { datumInBerlin, istObjekt } from "./auswertung.js";

const WOCHENTAGE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

export type TerminRegel = { titel: string; stunden: number };
export type TrainerRegel = { titel: string; trainer: number };

const KEINE_PERSON = /\bi-?pad\b|\bbecken\b/i;

export type AusbildungQuery = {
  jahr: number;
  heute: string;
  minAnwesende: number;
  trainingsstunden: Record<string, number>;
  fachbereiche: string[];
  terminStunden: TerminRegel[];
  kursTrainer: TrainerRegel[];
};

export type SeminarEintrag = {
  id: string;
  titel: string;
  fachbereich: string;
  status: string;
  beginn: string;
  ende: string;
  von: string;
  bis: string;
};

export type Trainingstag = { wochentag: number; name: string; termine: number; stundenJeTermin: number | null; stunden: number | null; trainer: number; trainerStunden: number | null };

export type Training = { minAnwesende: number; tage: Trainingstag[]; termine: number; stunden: number; trainerStunden: number; zuWenige: number };

export type Seminar = {
  id: string;
  titel: string;
  fachbereich: string;
  beginn: string;
  termine: number;
  stundenJeTermin: number | null;
  stunden: number | null;
  trainer: number | null;
  trainerStunden: number | null;
};

const runde = (zahl: number): number => Math.round(zahl * 100) / 100;
const gueltigeStunden = (wert: unknown): wert is number => typeof wert === "number" && wert > 0 && wert <= 24;

export function parseAusbildungQuery(body: unknown, jetzt: Date = new Date()): AusbildungQuery {
  if (!istObjekt(body)) throw new ValidationError("Ungültige Abfrage für /ausbildungsstunden", ["Body muss ein JSON-Objekt sein"]);
  const fehler: string[] = [];
  const heute = heuteInBerlin(jetzt);

  const jahr = body.jahr;
  if (typeof jahr !== "number" || !Number.isInteger(jahr) || jahr < 2000 || jahr > Number(heute.slice(0, 4))) {
    fehler.push("jahr muss ein vergangenes oder das laufende Jahr sein");
  }
  const minAnwesende = body.minAnwesende ?? 3;
  if (typeof minAnwesende !== "number" || !Number.isInteger(minAnwesende) || minAnwesende < 1) {
    fehler.push("minAnwesende muss eine positive ganze Zahl sein");
  }
  const trainingsstunden = body.trainingsstunden;
  if (!istObjekt(trainingsstunden) || !Object.entries(trainingsstunden).every(([tag, wert]) => /^[0-6]$/.test(tag) && gueltigeStunden(wert))) {
    fehler.push("trainingsstunden muss je Wochentag (0 bis 6) die Stunden enthalten");
  }
  const fachbereiche = body.fachbereiche;
  if (!Array.isArray(fachbereiche) || fachbereiche.length === 0 || !fachbereiche.every((f) => typeof f === "string" && f.trim() !== "")) {
    fehler.push("fachbereiche muss eine nicht leere Liste von Texten sein");
  }
  const terminStunden = body.terminStunden ?? [];
  if (
    !Array.isArray(terminStunden) ||
    !terminStunden.every((r) => istObjekt(r) && typeof r.titel === "string" && r.titel.trim() !== "" && gueltigeStunden(r.stunden))
  ) {
    fehler.push("terminStunden muss eine Liste aus titel und stunden sein");
  }

  const kursTrainer = body.kursTrainer ?? [];
  if (
    !Array.isArray(kursTrainer) ||
    !kursTrainer.every((r) => istObjekt(r) && typeof r.titel === "string" && r.titel.trim() !== "" && Number.isInteger(r.trainer) && (r.trainer as number) > 0)
  ) {
    fehler.push("kursTrainer muss eine Liste aus titel und trainer sein");
  }

  if (fehler.length > 0) throw new ValidationError("Ungültige Abfrage für /ausbildungsstunden", fehler);
  return {
    jahr: jahr as number,
    heute,
    minAnwesende: minAnwesende as number,
    trainingsstunden: trainingsstunden as Record<string, number>,
    fachbereiche: fachbereiche as string[],
    terminStunden: terminStunden as TerminRegel[],
    kursTrainer: kursTrainer as TrainerRegel[],
  };
}

export function zeitraum(query: AusbildungQuery): { von: string; bis: string } {
  const ende = `${query.jahr}-12-31`;
  return { von: `${query.jahr}-01-01`, bis: query.heute < ende ? query.heute : ende };
}

export function training(gruppen: unknown[], query: AusbildungQuery): Training {
  const { von, bis } = zeitraum(query);
  const anwesende = new Map<string, Set<number>>();
  const trainerJeTag = new Map<string, Set<number>>();
  for (const gruppe of gruppen) {
    if (!istObjekt(gruppe)) continue;
    const beteiligte = [
      [gruppe.teilnehmer, false],
      [gruppe.trainer, true],
    ].flatMap(([liste, istTrainer]) => (Array.isArray(liste) ? liste.map((person: unknown) => [person, istTrainer] as const) : []));
    for (const [person, istTrainer] of beteiligte) {
      if (!istObjekt(person) || typeof person.personUid !== "number" || !istObjekt(person.anwesenheiten)) continue;
      if (KEINE_PERSON.test(`${String(person.vorname ?? "")} ${String(person.nachname ?? "")}`)) continue;
      for (const [start, eintrag] of Object.entries(person.anwesenheiten)) {
        if (!istObjekt(eintrag) || eintrag.status !== "A" || !Number.isFinite(Number(start))) continue;
        const tag = datumInBerlin(Number(start));
        if (tag < von || tag > bis) continue;
        anwesende.set(tag, (anwesende.get(tag) ?? new Set<number>()).add(person.personUid));
        if (istTrainer) trainerJeTag.set(tag, (trainerJeTag.get(tag) ?? new Set<number>()).add(person.personUid));
      }
    }
  }

  const jeWochentag = new Map<number, number>(Object.keys(query.trainingsstunden).map((tag) => [Number(tag), 0]));
  const trainerJeWochentag = new Map<number, number>();
  let zuWenige = 0;
  for (const [tag, personen] of anwesende) {
    if (personen.size < query.minAnwesende) {
      zuWenige += 1;
      continue;
    }
    const wochentag = new Date(`${tag}T00:00:00Z`).getUTCDay();
    jeWochentag.set(wochentag, (jeWochentag.get(wochentag) ?? 0) + 1);
    trainerJeWochentag.set(wochentag, (trainerJeWochentag.get(wochentag) ?? 0) + (trainerJeTag.get(tag)?.size ?? 0));
  }

  const tage = [...jeWochentag]
    .sort(([a], [b]) => a - b)
    .map(([wochentag, termine]): Trainingstag => {
      const stundenJeTermin = query.trainingsstunden[String(wochentag)] ?? null;
      const trainer = trainerJeWochentag.get(wochentag) ?? 0;
      return {
        wochentag,
        name: WOCHENTAGE[wochentag] ?? "",
        termine,
        stundenJeTermin,
        stunden: stundenJeTermin === null ? null : runde(termine * stundenJeTermin),
        trainer,
        trainerStunden: stundenJeTermin === null ? null : runde(trainer * stundenJeTermin),
      };
    });
  return {
    minAnwesende: query.minAnwesende,
    tage,
    termine: tage.reduce((summe, t) => summe + t.termine, 0),
    stunden: runde(tage.reduce((summe, t) => summe + (t.stunden ?? 0), 0)),
    trainerStunden: runde(tage.reduce((summe, t) => summe + (t.trainerStunden ?? 0), 0)),
    zuWenige,
  };
}

export function parseSeminarListe(text: string): SeminarEintrag[] | undefined {
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(roh)) return undefined;
  const wert = (w: unknown): string => String(w ?? "").replace(/\s+/g, " ").trim();
  const eintraege: SeminarEintrag[] = [];
  for (const zeile of roh) {
    if (!istObjekt(zeile) || !/^\d{1,12}$/.test(wert(zeile.id)) || !/^\d{4}-\d{2}-\d{2}/.test(wert(zeile.start))) return undefined;
    const beginn = wert(zeile.start).slice(0, 10);
    eintraege.push({
      id: wert(zeile.id),
      titel: wert(zeile.titel),
      fachbereich: wert(zeile.fachbereich),
      status: wert(zeile.status_text),
      beginn,
      ende: wert(zeile.ende_anzeige).slice(0, 10) || beginn,
      von: wert(zeile.von),
      bis: wert(zeile.bis),
    });
  }
  return eintraege;
}

const bereich = (name: string): string => name.replace(/\(zentral\)/i, "").trim().toLocaleLowerCase("de-DE");

export function waehleSeminare(liste: SeminarEintrag[], query: AusbildungQuery): SeminarEintrag[] {
  const { von, bis } = zeitraum(query);
  const bereiche = new Set(query.fachbereiche.map(bereich));
  return [...new Map(liste.map((s) => [s.id, s])).values()]
    .filter((s) => bereiche.has(bereich(s.fachbereich)))
    .filter((s) => !/abgesagt|storniert|gelöscht/i.test(s.status))
    .filter((s) => s.beginn <= bis && s.ende >= von)
    .sort((a, b) => a.beginn.localeCompare(b.beginn) || a.id.localeCompare(b.id));
}

function uhrzeit(text: string): number | null {
  const treffer = /^(\d{1,2}):(\d{2})/.exec(text);
  return treffer ? Number(treffer[1]) + Number(treffer[2]) / 60 : null;
}

function passendeRegel<T extends { titel: string }>(seminar: SeminarEintrag, regeln: T[]): T | undefined {
  const titel = seminar.titel.toLocaleLowerCase("de-DE");
  return regeln.find((r) => titel.includes(r.titel.trim().toLocaleLowerCase("de-DE")));
}

export function stundenJeTermin(seminar: SeminarEintrag, regeln: TerminRegel[]): number | null {
  const regel = passendeRegel(seminar, regeln);
  if (regel) return regel.stunden;
  const von = uhrzeit(seminar.von);
  const bis = uhrzeit(seminar.bis);
  return von !== null && bis !== null && bis > von ? runde(bis - von) : null;
}

export function terminDaten(koepfe: string[]): string[] {
  return koepfe.flatMap((kopf) => {
    const treffer = /(\d{2})\.(\d{2})\.(\d{4})/.exec(kopf);
    return treffer ? [`${treffer[3]}-${treffer[2]}-${treffer[1]}`] : [];
  });
}

export function werteSeminarAus(eintrag: SeminarEintrag, daten: string[], query: AusbildungQuery): Seminar | null {
  const { von, bis } = zeitraum(query);
  const termine = daten.filter((tag) => tag >= von && tag <= bis).length;
  if (daten.length > 0 && termine === 0) return null;
  const jeTermin = stundenJeTermin(eintrag, query.terminStunden);
  const stunden = jeTermin === null || termine === 0 ? null : runde(termine * jeTermin);
  const trainer = passendeRegel(eintrag, query.kursTrainer)?.trainer ?? null;
  return {
    id: eintrag.id,
    titel: eintrag.titel,
    fachbereich: eintrag.fachbereich,
    beginn: eintrag.beginn,
    termine,
    stundenJeTermin: jeTermin,
    stunden,
    trainer,
    trainerStunden: stunden === null || trainer === null ? null : runde(stunden * trainer),
  };
}

export function summen(trainingsteil: Training, seminare: Seminar[]) {
  const seminarStunden = runde(seminare.reduce((summe, s) => summe + (s.stunden ?? 0), 0));
  return {
    trainingStunden: trainingsteil.stunden,
    seminarStunden,
    gesamt: runde(trainingsteil.stunden + seminarStunden),
    seminare: seminare.length,
    seminarTermine: seminare.reduce((summe, s) => summe + s.termine, 0),
    trainingTrainerStunden: trainingsteil.trainerStunden,
    seminarTrainerStunden: runde(seminare.reduce((summe, s) => summe + (s.trainerStunden ?? 0), 0)),
    trainerStunden: runde(trainingsteil.trainerStunden + seminare.reduce((summe, s) => summe + (s.trainerStunden ?? 0), 0)),
    ohneTrainer: seminare.filter((s) => s.trainer === null).length,
    ohneStunden: seminare.filter((s) => s.stunden === null).length,
  };
}
