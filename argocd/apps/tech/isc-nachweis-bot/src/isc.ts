import type { Page } from "playwright";
import type { Config } from "./config.js";
import { IscBotError, ladeTeilnehmerSeite } from "./basis.js";
import type { Offen } from "./entscheidung.js";

export type Stand = { erfuellt: string[]; abgelehnt: Offen[]; offen: Offen[] };
export type Teilnehmer = Stand & { geburtsdatum: string | null };

function eintrag(roh: unknown): Offen {
  const { uid, beschreibungPublic } = (roh ?? {}) as { uid?: unknown; beschreibungPublic?: unknown };
  const id = String(uid ?? "");
  if (!/^\d{1,12}$/.test(id) || typeof beschreibungPublic !== "string" || !beschreibungPublic.trim()) {
    throw new IscBotError("FORM_CHANGED", "Voraussetzung nicht erkannt", { step: "teilnehmer" });
  }
  return { id, text: beschreibungPublic.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) };
}

export function werteStand(nachweise: unknown, offene: unknown, antworten?: string): Stand {
  if (!Array.isArray(nachweise) || !Array.isArray(offene)) {
    throw new IscBotError("FORM_CHANGED", `Voraussetzungen nicht erkannt${antworten ? ` (${antworten})` : ""}`, { step: "teilnehmer" });
  }
  const erfasst = nachweise.map((n: { isErfuellt?: unknown; voraussetzungZuErbringen?: unknown }) => {
    if (typeof n?.isErfuellt !== "boolean") {
      throw new IscBotError("FORM_CHANGED", "Stand einer Voraussetzung fehlt", { step: "teilnehmer" });
    }
    return { ...eintrag(n.voraussetzungZuErbringen), erfuellt: n.isErfuellt };
  });
  const erfuellt = erfasst.filter((e) => e.erfuellt).map((e) => e.id);
  const abgelehnt = erfasst.filter((e) => !e.erfuellt && !erfuellt.includes(e.id)).map(({ id, text }) => ({ id, text }));
  const offen = offene.map(eintrag).filter((o) => !erfasst.some((e) => e.id === o.id));
  return { erfuellt, abgelehnt, offen };
}

export async function ladeStand(page: Page, cfg: Config, seminarId: string, anmNr: string): Promise<Teilnehmer> {
  const { nachweise, offene, antworten } = await ladeTeilnehmerSeite(page, cfg, seminarId, anmNr);
  const stand = werteStand(nachweise, offene, antworten);
  const geburtsdatum = await page.evaluate(() => document.querySelector<HTMLInputElement>("#gebdate")?.value || null);
  return { ...stand, geburtsdatum };
}

export async function hakeAb(page: Page, seminarId: string, anmNr: string, voraussetzungId: string): Promise<boolean> {
  return page.evaluate(
    async (felder) => {
      const csrf = document.querySelector<HTMLInputElement>("#csrf")?.value;
      if (!csrf) return false;
      const antwort = await fetch("/apps/seminar?page=restNachweise", {
        method: "POST",
        headers: { csrf, "X-Requested-With": "XMLHttpRequest" },
        body: new URLSearchParams(felder),
      });
      return antwort.ok;
    },
    {
      anm_nr: anmNr,
      lid: seminarId,
      vor_id: voraussetzungId,
      beschreibung: "Nachweis automatisch erkannt",
      isErfuellt: "1",
      mailOption: "none",
    },
  );
}
