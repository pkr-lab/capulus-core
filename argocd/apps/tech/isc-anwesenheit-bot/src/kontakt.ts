import type { Page } from "playwright";
import { IscBotError, isPlaywrightTimeout } from "./basis.js";
import type { Config } from "./config.js";

const KONTAKT_FORMULAR = "#personcontactform";
const KONTAKT_ZEILEN = '#personcontactform [id^="personcontactrow"]';
const TYP_EMAIL = "3";
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export async function ladeEmails(page: Page, cfg: Pick<Config, "iscBaseUrl" | "stepTimeoutMs">, personUid: number): Promise<string[]> {
  const step = "kontakt";
  await page.goto(`${cfg.iscBaseUrl}/apps/personen?page=uebersicht&action=edit&uid=${encodeURIComponent(String(personUid))}`, {
    waitUntil: "domcontentloaded",
  });
  try {
    await page.locator(KONTAKT_FORMULAR).first().waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
  } catch (error) {
    if (isPlaywrightTimeout(error)) throw new IscBotError("FORM_CHANGED", "Kontaktformular der Person nicht gefunden", { step });
    throw error;
  }
  const zeilen = await page.locator(KONTAKT_ZEILEN).evaluateAll((elemente) =>
    elemente.map((element) => ({
      typ: (element.querySelector("select[name$='[contact_type]']") as HTMLSelectElement | null)?.value ?? "",
      wert: (element.querySelector("[name$='[contact_entry]']") as HTMLInputElement | null)?.value ?? "",
    })),
  );
  const adressen = zeilen.filter((z) => z.typ === TYP_EMAIL).map((z) => z.wert.trim()).filter((wert) => EMAIL.test(wert));
  return [...new Set(adressen)];
}
