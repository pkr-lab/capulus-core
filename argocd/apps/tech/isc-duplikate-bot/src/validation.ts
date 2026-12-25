import { ValidationError } from "./basis.js";

export type Auftrag = { original: string; duplikat: string; testlauf: boolean; stand: string | undefined };

const ID = /^\d{1,10}$/;

export function validateAuftrag(body: unknown): Auftrag {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const feld = body as Record<string, unknown>;
  const details: string[] = [];
  const id = (name: "original" | "duplikat"): string => {
    const wert = String(feld[name] ?? "").trim();
    if (!ID.test(wert)) details.push(`${name} muss eine ISC-Personen-ID sein`);
    return wert;
  };
  const original = id("original");
  const duplikat = id("duplikat");
  if (original !== "" && original === duplikat) details.push("original und duplikat sind gleich");
  if (feld.testlauf !== undefined && typeof feld.testlauf !== "boolean") details.push("testlauf muss true oder false sein");
  const testlauf = feld.testlauf !== false;
  const stand = typeof feld.stand === "string" && feld.stand.trim() !== "" ? feld.stand.trim() : undefined;
  if (!testlauf && stand === undefined) details.push("stand aus dem Testlauf fehlt");
  const unbekannt = Object.keys(feld).filter((k) => !["original", "duplikat", "testlauf", "stand"].includes(k));
  if (unbekannt.length > 0) details.push(`Unbekannte Felder: ${unbekannt.join(", ")}`);
  if (details.length > 0) throw new ValidationError("Ungültige Anfrage", details);
  return { original, duplikat, testlauf, stand };
}

export function validateAutomatik(body: unknown): { testlauf: boolean } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Body muss ein JSON-Objekt sein");
  }
  const { testlauf, ...rest } = body as Record<string, unknown>;
  const details: string[] = [];
  if (testlauf !== undefined && typeof testlauf !== "boolean") details.push("testlauf muss true oder false sein");
  if (Object.keys(rest).length > 0) details.push(`Unbekannte Felder: ${Object.keys(rest).join(", ")}`);
  if (details.length > 0) throw new ValidationError("Ungültige Anfrage", details);
  return { testlauf: testlauf !== false };
}
