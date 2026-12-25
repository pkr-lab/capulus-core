import type { Modus } from "./config.js";
import { parseStichtag, type Jetzt } from "./datum.js";
import { ValidationError } from "./basis.js";

export type ParsedLauf = {
  stichtag: Jetzt | undefined;
};

export function validateLaufRequest(body: unknown, modus: Modus): ParsedLauf {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const feld = body as Record<string, unknown>;
  const details: string[] = [];

  let stichtag: Jetzt | undefined;
  if (feld.stichtag !== undefined) {
    if (typeof feld.stichtag !== "string") details.push("stichtag muss ein Text sein");
    else {
      stichtag = parseStichtag(feld.stichtag);
      if (!stichtag) details.push("stichtag muss JJJJ-MM-TT oder JJJJ-MM-TTThh:mm sein");
    }
  }

  const unbekannt = Object.keys(feld).filter((schluessel) => schluessel !== "stichtag");
  if (unbekannt.length > 0) details.push(`Unbekannte Felder: ${unbekannt.join(", ")}`);

  if (details.length > 0) throw new ValidationError("Ungültige Anfrage", details);
  if (stichtag && modus === "active") throw new ValidationError("stichtag ist nur im Modus dry erlaubt");
  return { stichtag };
}
