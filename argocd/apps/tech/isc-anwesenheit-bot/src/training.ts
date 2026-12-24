import type { Page } from "playwright";
import { IscBotError, isPlaywrightTimeout } from "./basis.js";
import type { Config } from "./config.js";

const TRAINING_SEITE = "/apps/training?page=gruppen&ID=-1";
const TEILNEHMER_SERVICE = "/apps/training?page=teilnehmerService";
const ALLE_GRUPPEN = "Alle aktiven Gruppen";
const ALLE_GRUPPEN_MUSTER = /^\s*alle\s+(aktiven?\s+)?gruppen\s*$/i;
const GRUPPEN_KNOPF = 'button[role="combobox"]';
const TEILNEHMER_TABELLE = ".bootstrap-table:has(#teilnehmerListe)";
const SPALTEN = [
  { feld: "nachname", name: "Name" },
  { feld: "vorname", name: "Vorname" },
  { feld: "managerId", name: "DLRG-Manager-ID" },
] as const;
const ANWESENHEIT_SERVICE = "/apps/training?page=service&format=json&ent=gruppenAnwesenheiten";

type Antwort = { ok: true; data: unknown } | { ok: false; error: string };
type TrainingConfig = Pick<Config, "iscBaseUrl" | "stepTimeoutMs">;

async function rufeService(page: Page, cfg: TrainingConfig, service: string, aktion: string, name: string, step: string): Promise<unknown[]> {
  const antwort = await page.evaluate(
    ({ service, aktion, name, timeoutMs }) =>
      new Promise<Antwort>((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, error: `Keine Antwort von ${name} nach ${timeoutMs} ms` }), timeoutMs);
        const post = (window as unknown as { dlrg_DoPost: (...args: unknown[]) => void }).dlrg_DoPost;
        try {
          post(
            service,
            aktion,
            {},
            (data: unknown) => {
              clearTimeout(timer);
              resolve({ ok: true, data });
            },
            () => {
              clearTimeout(timer);
              resolve({ ok: false, error: `${name} meldet einen Fehler` });
            },
          );
        } catch (error) {
          clearTimeout(timer);
          resolve({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }),
    { service, aktion, name, timeoutMs: cfg.stepTimeoutMs },
  );
  if (!antwort.ok) throw new IscBotError("FORM_CHANGED", antwort.error, { step });
  if (!Array.isArray(antwort.data)) throw new IscBotError("FORM_CHANGED", `${name} lieferte keine Liste`, { step });
  return antwort.data;
}

async function gruppenAuswahl(page: Page): Promise<string> {
  return ((await page.locator(GRUPPEN_KNOPF).first().getAttribute("title")) ?? "").trim();
}

async function warteAufTabelle(page: Page, cfg: TrainingConfig, step: string): Promise<void> {
  try {
    await page.locator("#teilnehmerListe").waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
    await page.locator(GRUPPEN_KNOPF).first().waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
  } catch (error) {
    if (isPlaywrightTimeout(error)) throw new IscBotError("FORM_CHANGED", "Teilnehmertabelle der Trainingsgruppen nicht gefunden", { step });
    throw error;
  }
}

export async function ansichtHerstellen(page: Page, cfg: TrainingConfig, step = "ansicht"): Promise<{ zeilen: number; hinweise: string[] }> {
  await warteAufTabelle(page, cfg, step);

  if (!ALLE_GRUPPEN_MUSTER.test(await gruppenAuswahl(page))) {
    await page.locator(GRUPPEN_KNOPF).first().click({ timeout: cfg.stepTimeoutMs });
    await page.getByRole("option", { name: ALLE_GRUPPEN_MUSTER }).click({ timeout: cfg.stepTimeoutMs });
    await page.waitForLoadState("domcontentloaded");
    await warteAufTabelle(page, cfg, step);
    const gewaehlt = await gruppenAuswahl(page);
    if (!ALLE_GRUPPEN_MUSTER.test(gewaehlt)) {
      throw new IscBotError("FORM_CHANGED", `Gruppenauswahl zeigt „${gewaehlt}“ statt „${ALLE_GRUPPEN}“`, { step });
    }
  }

  const hinweise: string[] = [];
  try {
    await page.locator(`${TEILNEHMER_TABELLE} button[name="clearSearch"]`).first().click({ timeout: cfg.stepTimeoutMs });
  } catch (error) {
    if (!isPlaywrightTimeout(error)) throw error;
    hinweise.push("Suche lässt sich nicht zurücksetzen");
  }

  const spaltenKnopf = page.locator(`${TEILNEHMER_TABELLE} .fixed-table-toolbar .keep-open > button`).first();
  for (const { feld, name } of SPALTEN) {
    const kopf = page.locator(`#teilnehmerListe th[data-field="${feld}"]`);
    if (await kopf.first().isVisible()) continue;
    const kasten = page.locator(`${TEILNEHMER_TABELLE} .dropdown-menu input[data-field="${feld}"]`).first();
    try {
      if (!(await kasten.isVisible())) await spaltenKnopf.click({ timeout: cfg.stepTimeoutMs });
      await kasten.check({ timeout: cfg.stepTimeoutMs });
      await page.keyboard.press("Escape");
    } catch (error) {
      if (!isPlaywrightTimeout(error)) throw error;
      hinweise.push(`Spalte „${name}“ lässt sich nicht einschalten`);
      break;
    }
    if (!(await kopf.first().isVisible())) hinweise.push(`Spalte „${name}“ ist trotz Auswahl nicht sichtbar`);
  }
  return { zeilen: await zaehleGeladeneZeilen(page, cfg), hinweise };
}

async function zaehleGeladeneZeilen(page: Page, cfg: TrainingConfig): Promise<number> {
  const zeilen = page.locator("#teilnehmerListe tbody tr:not(.no-records-found)");
  const ende = Date.now() + cfg.stepTimeoutMs;
  let letzte = -1;
  while (Date.now() < ende) {
    const aktuell = await zeilen.count();
    if (aktuell > 0 && aktuell === letzte) return aktuell;
    letzte = aktuell;
    await page.waitForTimeout(300);
  }
  return Math.max(letzte, 0);
}

export async function ladeTrainingsdaten(
  page: Page,
  cfg: TrainingConfig,
  step = "training",
): Promise<{ teilnehmer: unknown[]; gruppen: unknown[]; tabellenzeilen: number; hinweise: string[] }> {
  await page.goto(`${cfg.iscBaseUrl}${TRAINING_SEITE}`, { waitUntil: "domcontentloaded" });
  try {
    await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).dlrg_DoPost === "function", null, {
      timeout: cfg.stepTimeoutMs,
    });
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new IscBotError("FORM_CHANGED", "Training-App ohne dlrg_DoPost, keine Berechtigung oder Seite geändert", { step });
    }
    throw error;
  }
  const { zeilen: tabellenzeilen, hinweise } = await ansichtHerstellen(page, cfg);
  const teilnehmer = await rufeService(page, cfg, TEILNEHMER_SERVICE, "loadTeilnehmerListe", "loadTeilnehmerListe", step);
  const gruppen = await rufeService(page, cfg, ANWESENHEIT_SERVICE, "", "gruppenAnwesenheiten", step);
  return { teilnehmer, gruppen, tabellenzeilen, hinweise };
}
