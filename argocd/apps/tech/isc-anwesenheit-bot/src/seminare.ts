import type { Page } from "playwright";
import { IscBotError, isPlaywrightTimeout, ladeSeminarRohdaten } from "./basis.js";
import type { Config } from "./config.js";
import { parseSeminarListe, terminDaten, type SeminarEintrag } from "./ausbildung.js";

const PLANUNG = "/apps/seminar?page=planung";
const ANWESENHEIT = "#seminarPlanungTeilnehmerAnwesenheitUebersicht";

type SeminarConfig = Pick<Config, "iscBaseUrl" | "stepTimeoutMs">;

async function warteAuf(page: Page, cfg: SeminarConfig, selector: string, step: string): Promise<void> {
  try {
    await page.locator(selector).first().waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
  } catch (error) {
    if (isPlaywrightTimeout(error)) throw new IscBotError("FORM_CHANGED", `${selector} nicht gefunden, keine Berechtigung oder Seite geändert`, { step });
    throw error;
  }
}

export async function ladeSeminarListe(page: Page, cfg: SeminarConfig, jahre: number[], step = "seminare"): Promise<SeminarEintrag[]> {
  const eintraege: SeminarEintrag[] = [];
  for (const { jahr, roh } of await ladeSeminarRohdaten(page, cfg, jahre, step)) {
    const zeilen = parseSeminarListe(roh ?? "");
    if (!zeilen) throw new IscBotError("FORM_CHANGED", `Seminarliste ${jahr} nicht lesbar`, { step });
    eintraege.push(...zeilen);
  }
  return eintraege;
}

export async function ladeTerminDaten(page: Page, cfg: SeminarConfig, seminarId: string, step = "termine"): Promise<string[]> {
  await page.goto(`${cfg.iscBaseUrl}${PLANUNG}&action=edit&id=${seminarId}&sub=lehrgangTabAnwesenheit`, { waitUntil: "domcontentloaded" });
  await warteAuf(page, cfg, `${ANWESENHEIT} thead th`, step);
  return terminDaten(await page.locator(`${ANWESENHEIT} thead th`).allTextContents());
}
