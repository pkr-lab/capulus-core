import type { Page } from "playwright";
import { ISC_SEL, IscBotError, isPlaywrightTimeout, leseEmails } from "./basis.js";
import type { Config } from "./config.js";

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export async function ladeEmails(page: Page, cfg: Pick<Config, "iscBaseUrl" | "stepTimeoutMs">, personUid: number): Promise<string[]> {
  await page.goto(`${cfg.iscBaseUrl}/apps/personen?page=uebersicht&action=edit&uid=${encodeURIComponent(String(personUid))}`, {
    waitUntil: "domcontentloaded",
  });
  try {
    await page.locator(ISC_SEL.kontakt.formular).first().waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
  } catch (error) {
    if (isPlaywrightTimeout(error)) throw new IscBotError("FORM_CHANGED", "Kontaktformular der Person nicht gefunden", { step: "kontakt" });
    throw error;
  }
  const adressen = (await leseEmails(page)).map((wert) => wert.trim()).filter((wert) => EMAIL.test(wert));
  return [...new Set(adressen)];
}
