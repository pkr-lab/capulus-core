import type { Page } from "playwright";
import { IscBotError, isPlaywrightTimeout } from "../errors.js";
import { requireAttached } from "./helpers.js";
import { ISC_SEL } from "./selectors.js";

type SeitenConfig = { iscBaseUrl: string; stepTimeoutMs: number };

export async function ladeSeminarRohdaten(page: Page, cfg: SeitenConfig, jahre: number[], step = "seminare"): Promise<Array<{ jahr: number; roh: string | undefined }>> {
  const tabelle = ISC_SEL.seminar.planung;
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung`, { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(tabelle), cfg.stepTimeoutMs, tabelle, step);
  const ergebnis: Array<{ jahr: number; roh: string | undefined }> = [];
  for (const jahr of jahre) {
    const roh = await page.evaluate(
      async ({ tabelle, jahr }) => {
        const datenUrl = document.querySelector(tabelle)?.getAttribute("data-url");
        if (!datenUrl) return undefined;
        const url = new URL(datenUrl, location.href);
        url.searchParams.set("planungUebersichtFilterJahr", jahr);
        url.searchParams.set("planungUebersichtFilterVergangene", "1");
        const antwort = await fetch(url, { headers: { "X-Requested-With": "XMLHttpRequest" } });
        return antwort.ok ? antwort.text() : undefined;
      },
      { tabelle, jahr: String(jahr) },
    );
    ergebnis.push({ jahr, roh });
  }
  return ergebnis;
}

export async function zeigeAlleZeilen(page: Page, tabelle: string, wartenMs: number): Promise<void> {
  const geaendert = await page.evaluate((selector) => {
    const jq = (window as unknown as { jQuery?: (sel: string) => { bootstrapTable?: (cmd: string, opts: object) => void } }).jQuery;
    const element = jq?.(selector);
    if (typeof element?.bootstrapTable !== "function") return false;
    try {
      element.bootstrapTable("refreshOptions", { pageSize: 1000 });
      return true;
    } catch {
      return false;
    }
  }, tabelle);
  if (geaendert) await page.waitForTimeout(wartenMs);
}

export async function oeffneApp(page: Page, cfg: SeitenConfig, pfad: string, app: string, step: string): Promise<void> {
  await page.goto(`${cfg.iscBaseUrl}${pfad}`, { waitUntil: "domcontentloaded", timeout: cfg.stepTimeoutMs });
  try {
    await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).dlrg_DoPost === "function", null, {
      timeout: cfg.stepTimeoutMs,
    });
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new IscBotError("FORM_CHANGED", `${app} ohne dlrg_DoPost, keine Berechtigung oder Seite geändert`, { step });
    }
    throw error;
  }
}

type DienstAntwort = { ok: true; data: unknown } | { ok: false; error: string };

export async function rufeDienst(
  page: Page,
  cfg: { stepTimeoutMs: number },
  aufruf: { dienst: string; aktion: string; daten?: Record<string, unknown>; name: string; step: string },
): Promise<unknown> {
  const antwort = await page.evaluate(
    ({ dienst, aktion, daten, name, timeoutMs }) =>
      new Promise<DienstAntwort>((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, error: `Keine Antwort von ${name} nach ${timeoutMs} ms` }), timeoutMs);
        const post = (window as unknown as { dlrg_DoPost: (...args: unknown[]) => void }).dlrg_DoPost;
        try {
          post(
            dienst,
            aktion,
            daten,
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
    { dienst: aufruf.dienst, aktion: aufruf.aktion, daten: aufruf.daten ?? {}, name: aufruf.name, timeoutMs: cfg.stepTimeoutMs },
  );
  if (!antwort.ok) throw new IscBotError("FORM_CHANGED", antwort.error, { step: aufruf.step });
  return antwort.data;
}

export type TeilnehmerSeite = { nachweise: unknown; offene: unknown; antworten: string };

export async function ladeTeilnehmerSeite(page: Page, cfg: SeitenConfig, seminarId: string, anmNr: string): Promise<TeilnehmerSeite> {
  const warte = (name: string, aktion: string) =>
    page.waitForResponse((r) => r.url().includes(`page=${name}&action=${aktion}`), { timeout: cfg.stepTimeoutMs }).then(
      async (r) => {
        const daten = (await r.json().catch(() => undefined)) as unknown;
        const art = daten === undefined ? "kein JSON" : Array.isArray(daten) ? "Liste" : "keine Liste";
        return { daten, antwort: `${name} HTTP ${r.status()}, ${art}` };
      },
      () => ({ daten: undefined, antwort: `${name} ohne Antwort` }),
    );
  const nachweise = warte("restNachweise", "list");
  const offene = warte("restVoraussetzungen", "offenetn");
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung&id=${seminarId}&anm_nr=${anmNr}`, { waitUntil: "domcontentloaded" });
  const bereich = ISC_SEL.seminar.voraussetzungen;
  await requireAttached(page.locator(bereich), cfg.stepTimeoutMs, bereich, "teilnehmer");
  const [erfasst, fehlend] = await Promise.all([nachweise, offene]);
  return { nachweise: erfasst.daten, offene: fehlend.daten, antworten: `${erfasst.antwort}; ${fehlend.antwort}` };
}

export async function leseEmails(page: Page): Promise<string[]> {
  return page.evaluate((sel) => {
    return Array.from(document.querySelectorAll(sel.zeilen))
      .filter((zeile) => zeile.querySelector<HTMLSelectElement>(sel.typ)?.value === sel.typEmail)
      .map((zeile) => zeile.querySelector<HTMLInputElement>(sel.wert)?.value ?? "");
  }, ISC_SEL.kontakt);
}
