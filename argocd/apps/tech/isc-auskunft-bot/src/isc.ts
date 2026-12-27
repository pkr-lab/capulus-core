import type { Page } from "playwright";
import type { Config } from "./config.js";
import { IscBotError, ladeTeilnehmerSeite, leseEmails } from "./basis.js";

export type Voraussetzung = { text: string; erfuellt: boolean };
export type Detail = { emails: string[]; voraussetzungen: Voraussetzung[] };

function eintraege(daten: unknown): Record<string, unknown>[] {
  if (!Array.isArray(daten) || daten.some((eintrag) => !eintrag || typeof eintrag !== "object")) {
    throw new IscBotError("FORM_CHANGED", "Voraussetzungen nicht erkannt", { step: "teilnehmer" });
  }
  return daten as Record<string, unknown>[];
}

function bezeichnung(eintrag: unknown): string {
  const text = (eintrag as { beschreibungPublic?: unknown } | undefined)?.beschreibungPublic;
  if (typeof text !== "string" || !text.trim()) {
    throw new IscBotError("FORM_CHANGED", "Bezeichnung einer Voraussetzung fehlt", { step: "teilnehmer" });
  }
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

export function werteVoraussetzungen(nachweise: unknown, offene: unknown): Voraussetzung[] {
  const erfasst = eintraege(nachweise).map((nachweis) => {
    if (typeof nachweis.isErfuellt !== "boolean") {
      throw new IscBotError("FORM_CHANGED", "Stand einer Voraussetzung fehlt", { step: "teilnehmer" });
    }
    return { text: bezeichnung(nachweis.voraussetzungZuErbringen), erfuellt: nachweis.isErfuellt };
  });
  const gruppen = new Map<unknown, string[]>();
  eintraege(offene).forEach((offen, index) => {
    const schluessel = offen.gruppenSchluessel ?? `einzeln-${index}`;
    gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), bezeichnung(offen)]);
  });
  const fehlend = [...gruppen.values()].map((texte) => ({ text: texte.join(" oder "), erfuellt: false }));
  return [...erfasst, ...fehlend];
}

export async function ladeDetail(page: Page, cfg: Config, seminarId: string, anmNr: string): Promise<Detail> {
  const { nachweise, offene } = await ladeTeilnehmerSeite(page, cfg, seminarId, anmNr);
  const voraussetzungen = werteVoraussetzungen(nachweise, offene);
  return { emails: await leseEmails(page), voraussetzungen };
}
