import type { Config } from "./config.js";
import { parseStichtag, type Jetzt } from "./datum.js";
import { ValidationError } from "./basis.js";
import { pruefeFreigabe } from "./freigabe.js";

export type ParsedLauf = {
  seminarId: string;
  dryRun: boolean;
  stichtag: Jetzt | undefined;
};

export function validateLaufRequest(body: unknown, cfg: Pick<Config, "seminarIds" | "schreibenErlaubt">): ParsedLauf {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const feld = body as Record<string, unknown>;
  const details: string[] = [];

  const rohId = feld.seminarId;
  let seminarId = "";
  if (typeof rohId === "number" && Number.isInteger(rohId) && rohId > 0) seminarId = String(rohId);
  else if (typeof rohId === "string" && /^\d{1,12}$/.test(rohId.trim())) seminarId = rohId.trim();
  else details.push("seminarId muss eine positive ganze Zahl sein");

  let dryRun = true;
  if (feld.dryRun !== undefined) {
    if (typeof feld.dryRun === "boolean") dryRun = feld.dryRun;
    else details.push("dryRun muss true oder false sein");
  }

  let stichtag: Jetzt | undefined;
  if (feld.stichtag !== undefined) {
    if (typeof feld.stichtag !== "string") details.push("stichtag muss ein Text sein");
    else {
      stichtag = parseStichtag(feld.stichtag);
      if (!stichtag) details.push("stichtag muss JJJJ-MM-TT oder JJJJ-MM-TTThh:mm sein");
    }
  }

  const unbekannt = Object.keys(feld).filter((schluessel) => !["seminarId", "dryRun", "stichtag"].includes(schluessel));
  if (unbekannt.length > 0) details.push(`Unbekannte Felder: ${unbekannt.join(", ")}`);

  if (details.length > 0) throw new ValidationError("Ungültige Anfrage", details);

  if (!dryRun && stichtag) throw new ValidationError("stichtag ist nur im Dry-Run erlaubt");
  if (!dryRun && !cfg.schreibenErlaubt) {
    throw new ValidationError("Schreiben ist nicht freigeschaltet: SCHREIBEN_ERLAUBT=true setzen");
  }
  pruefeFreigabe(cfg, seminarId, "validierung");
  return { seminarId, dryRun, stichtag };
}
