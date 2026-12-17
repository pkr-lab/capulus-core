import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError } from "../errors.js";
import { isPlaywrightTimeout } from "./helpers.js";

const URKUNDEN_SEITE = "/apps/urkunden?page=uebersicht";
const URKUNDEN_SERVICE = "/apps/urkunden?page=service";
const URKUNDEN_AKTION = "ladeUrkundenListe";
const URKUNDE_AKTION = "ladeUrkunde";

type Antwort = { ok: true; data: unknown } | { ok: false; error: string };

type UrkundenConfig = Pick<Config, "iscBaseUrl" | "stepTimeoutMs">;

async function rufeService(page: Page, cfg: UrkundenConfig, aktion: string, daten: Record<string, unknown>, step: string): Promise<unknown> {
  const antwort = await page.evaluate(
    ({ service, aktion, daten, timeoutMs }) =>
      new Promise<Antwort>((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, error: `Keine Antwort von ${aktion} nach ${timeoutMs} ms` }), timeoutMs);
        const post = (window as unknown as { dlrg_DoPost: (...args: unknown[]) => void }).dlrg_DoPost;
        try {
          post(
            service,
            aktion,
            daten,
            (data: unknown) => {
              clearTimeout(timer);
              resolve({ ok: true, data });
            },
            () => {
              clearTimeout(timer);
              resolve({ ok: false, error: `${aktion} meldet einen Fehler` });
            },
          );
        } catch (error) {
          clearTimeout(timer);
          resolve({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }),
    { service: URKUNDEN_SERVICE, aktion, daten, timeoutMs: cfg.stepTimeoutMs },
  );

  if (!antwort.ok) throw new IscBotError("FORM_CHANGED", antwort.error, { step });
  return antwort.data;
}

export async function ladeUrkundenListe(page: Page, cfg: UrkundenConfig, jahr: string, step = "urkunden"): Promise<unknown[]> {
  await page.goto(`${cfg.iscBaseUrl}${URKUNDEN_SEITE}`, { waitUntil: "domcontentloaded" });
  try {
    await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).dlrg_DoPost === "function", null, {
      timeout: cfg.stepTimeoutMs,
    });
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new IscBotError("FORM_CHANGED", "Urkunden-App ohne dlrg_DoPost, keine Berechtigung oder Seite geändert", { step });
    }
    throw error;
  }

  const daten = { jahr, ausbildungId: "", inaktiveAnzeigen: false, mitVerlaengerungen: false };
  const liste = await rufeService(page, cfg, URKUNDEN_AKTION, daten, step);
  if (!Array.isArray(liste)) {
    throw new IscBotError("FORM_CHANGED", `${URKUNDEN_AKTION} lieferte keine Liste`, { step });
  }
  return liste;
}

export async function ladeUrkunde(page: Page, cfg: UrkundenConfig, qualiUid: number, step = "details"): Promise<unknown> {
  return rufeService(page, cfg, URKUNDE_AKTION, { qualiUid }, step);
}
