import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, isPlaywrightTimeout, requireAttached, requireVisible } from "../basis.js";
import { SEL } from "./selectors.js";

async function klickeUndLade(page: Page, cfg: Config, selector: string, step: string): Promise<void> {
  try {
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: cfg.listeTimeoutMs }),
      page.locator(selector).first().click({ timeout: cfg.stepTimeoutMs }),
    ]);
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new IscBotError("SAVE_UNCONFIRMED", "Keine Bestätigung des ISC, bitte beide Datensätze prüfen", { step });
    }
    throw error;
  }
}

export async function verschiebeAlles(page: Page, cfg: Config, richtung: "links" | "rechts"): Promise<void> {
  const selector = richtung === "links" ? SEL.vergleich.allesNachLinks : SEL.vergleich.allesNachRechts;
  await requireAttached(page.locator(selector), cfg.stepTimeoutMs, selector, "verschieben");
  await klickeUndLade(page, cfg, selector, "verschieben");
}

export async function loescheEintrag(page: Page, cfg: Config, feld: string, person: string, eintrag: string): Promise<void> {
  const step = "platzhalter";
  const knopf = SEL.vergleich.eintragLoeschen(feld, person, eintrag);
  await requireAttached(page.locator(knopf), cfg.stepTimeoutMs, "Löschknopf des Eintrags", step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  await page.locator(knopf).first().click({ timeout: cfg.stepTimeoutMs });
  await requireVisible(page.locator(SEL.vergleich.bestaetigen), cfg.stepTimeoutMs, "Bestätigung zum Löschen", step);
  try {
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("page=duplikateService"), { timeout: cfg.listeTimeoutMs }),
      page.locator(SEL.vergleich.bestaetigen).first().click({ timeout: cfg.stepTimeoutMs }),
    ]);
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new IscBotError("SAVE_UNCONFIRMED", "Keine Bestätigung des ISC beim Löschen des Platzhalters", { step });
    }
    throw error;
  }
}

export async function loeschePerson(page: Page, cfg: Config, id: string): Promise<void> {
  const step = "loeschen";
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  await page.locator(SEL.vergleich.loeschen(id)).first().click({ timeout: cfg.stepTimeoutMs });
  await requireVisible(page.locator(SEL.vergleich.bestaetigen), cfg.stepTimeoutMs, "Bestätigung zum Löschen", step);
  await klickeUndLade(page, cfg, SEL.vergleich.bestaetigen, step);
}
