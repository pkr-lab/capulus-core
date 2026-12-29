import { ValidationError } from "./basis.js";

export type ParsedSync = {
  vorname: string;
  nachname: string;
  mitgliedsnummer: string | undefined;
  dryRun: boolean;
  jahresabgleich?: boolean;
  austrittBis?: string;
};

const MAX_NAME_LENGTH = 100;
const CONTROL = /[\u0000-\u001f\u007f]/;

function nameField(value: unknown, field: string, problems: string[]): string {
  if (typeof value !== "string") {
    problems.push(`${field} muss ein String sein`);
    return "";
  }
  const cleaned = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (cleaned === "") {
    problems.push(`${field} darf nicht leer sein`);
  } else if (cleaned.length > MAX_NAME_LENGTH) {
    problems.push(`${field} ist länger als ${MAX_NAME_LENGTH} Zeichen`);
  } else if (CONTROL.test(cleaned)) {
    problems.push(`${field} enthält Steuerzeichen`);
  }
  return cleaned;
}

export function validateSyncRequest(input: unknown): ParsedSync {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const body = input as Record<string, unknown>;
  const problems: string[] = [];
  const vorname = nameField(body.vorname, "vorname", problems);
  const nachname = nameField(body.nachname, "nachname", problems);

  let mitgliedsnummer: string | undefined;
  const rawNumber = body.mitgliedsnummer;
  if (rawNumber !== undefined && rawNumber !== null && rawNumber !== "") {
    const asText = typeof rawNumber === "number" ? String(rawNumber) : rawNumber;
    if (typeof asText !== "string" || !/^\d{13}$/.test(asText.trim())) {
      problems.push("mitgliedsnummer muss 13 Ziffern haben");
    } else {
      mitgliedsnummer = asText.trim();
    }
  }

  let dryRun = false;
  if (body.dryRun !== undefined) {
    if (typeof body.dryRun !== "boolean") problems.push("dryRun muss true oder false sein");
    else dryRun = body.dryRun;
  }

  if (body.jahresabgleich !== undefined && typeof body.jahresabgleich !== "boolean") problems.push("jahresabgleich muss true oder false sein");
  if (body.jahresabgleich === true && mitgliedsnummer === undefined) problems.push("jahresabgleich braucht eine mitgliedsnummer");

  const austrittBis = body.austrittBis;
  if (austrittBis !== undefined && (typeof austrittBis !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(austrittBis))) problems.push("austrittBis muss JJJJ-MM-TT sein");
  if (austrittBis !== undefined && body.jahresabgleich !== true) problems.push("austrittBis braucht jahresabgleich");

  if (problems.length > 0) throw new ValidationError("Ungültige Anfrage", problems);
  return { ...(typeof austrittBis === "string" ? { austrittBis } : {}), vorname, nachname, mitgliedsnummer, dryRun, ...(body.jahresabgleich === true ? { jahresabgleich: true } : {}) };
}

export type ParsedNewMembers = {
  after: string;
  window: number;
};

export const DEFAULT_WINDOW = 10;
export const MAX_WINDOW = 25;

export function validateNewMembersRequest(input: unknown): ParsedNewMembers {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const body = input as Record<string, unknown>;
  const problems: string[] = [];

  let after = "";
  const rawAfter = typeof body.after === "number" ? String(body.after) : body.after;
  if (typeof rawAfter !== "string" || !/^\d{13}$/.test(rawAfter.trim())) {
    problems.push("after muss eine Mitgliedsnummer mit 13 Ziffern sein");
  } else {
    after = rawAfter.trim();
  }

  let window = DEFAULT_WINDOW;
  if (body.window !== undefined && body.window !== null) {
    if (typeof body.window !== "number" || !Number.isInteger(body.window) || body.window < 1 || body.window > MAX_WINDOW) {
      problems.push(`window muss eine ganze Zahl von 1 bis ${MAX_WINDOW} sein`);
    } else {
      window = body.window;
    }
  }

  if (problems.length > 0) throw new ValidationError("Ungültige Anfrage", problems);
  return { after, window };
}

export type NewPerson = {
  vorname: string;
  nachname: string;
  geburtsdatum: string;
  geschlecht: "männlich" | "weiblich" | "divers" | undefined;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  mobil: string;
  email: string;
  trainingsgruppe: string;
};

export type ParsedNewPersons = {
  personen: NewPerson[];
  dryRun: boolean;
};

export const MAX_NEW_PERSONS = 20;

const GESCHLECHTER = ["männlich", "weiblich", "divers"] as const;

function optionalText(value: unknown, field: string, problems: string[]): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    problems.push(`${field} muss ein String sein`);
    return "";
  }
  const cleaned = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (cleaned.length > MAX_NAME_LENGTH) problems.push(`${field} ist länger als ${MAX_NAME_LENGTH} Zeichen`);
  else if (CONTROL.test(cleaned)) problems.push(`${field} enthält Steuerzeichen`);
  return cleaned;
}

function groupField(value: unknown, field: string, problems: string[]): string {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return String(value);
  return optionalText(value, field, problems);
}

function isoDate(value: unknown, field: string, problems: string[]): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    problems.push(`${field} muss JJJJ-MM-TT sein`);
    return "";
  }
  const iso = value.trim();
  const probe = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== iso || Number(iso.slice(0, 4)) < 1900) {
    problems.push(`${field} ist kein gültiges Datum`);
    return "";
  }
  return iso;
}

export function validateNewPersonsRequest(input: unknown): ParsedNewPersons {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const body = input as Record<string, unknown>;
  const problems: string[] = [];

  let dryRun = true;
  if (body.dryRun !== undefined) {
    if (typeof body.dryRun !== "boolean") problems.push("dryRun muss true oder false sein");
    else dryRun = body.dryRun;
  }

  const personen: NewPerson[] = [];
  if (!Array.isArray(body.personen) || body.personen.length < 1 || body.personen.length > MAX_NEW_PERSONS) {
    problems.push(`personen muss eine Liste mit 1 bis ${MAX_NEW_PERSONS} Einträgen sein`);
  } else {
    body.personen.forEach((entry: unknown, index: number) => {
      const at = `personen[${index}]`;
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        problems.push(`${at} muss ein Objekt sein`);
        return;
      }
      const raw = entry as Record<string, unknown>;
      let geschlecht: NewPerson["geschlecht"];
      if (raw.geschlecht !== undefined && raw.geschlecht !== null) {
        const found = GESCHLECHTER.find((option) => option === raw.geschlecht);
        if (found === undefined) problems.push(`${at}.geschlecht muss männlich, weiblich oder divers sein`);
        geschlecht = found;
      }
      const strasse = optionalText(raw.strasse, `${at}.strasse`, problems);
      const plz = optionalText(raw.plz, `${at}.plz`, problems);
      const ort = optionalText(raw.ort, `${at}.ort`, problems);
      const land = optionalText(raw.land, `${at}.land`, problems);
      personen.push({
        vorname: nameField(raw.vorname, `${at}.vorname`, problems),
        nachname: nameField(raw.nachname, `${at}.nachname`, problems),
        geburtsdatum: isoDate(raw.geburtsdatum, `${at}.geburtsdatum`, problems),
        geschlecht,
        strasse,
        plz,
        ort,
        land: land === "" && (strasse !== "" || plz !== "" || ort !== "") ? "Deutschland" : land,
        mobil: optionalText(raw.mobil, `${at}.mobil`, problems),
        email: optionalText(raw.email, `${at}.email`, problems),
        trainingsgruppe: groupField(raw.trainingsgruppe, `${at}.trainingsgruppe`, problems),
      });
    });
  }

  if (problems.length > 0) throw new ValidationError("Ungültige Anfrage", problems);
  return { personen, dryRun };
}
