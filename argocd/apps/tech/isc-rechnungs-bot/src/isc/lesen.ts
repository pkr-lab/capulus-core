import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, isPlaywrightTimeout, requireAttached } from "../basis.js";
import type { Detail, Rechnung, SeminarDaten, Teilnehmer } from "../domain.js";
import { pruefeFreigabe } from "../freigabe.js";
import {
  parseGesamtzeilen,
  parseHistorie,
  parseRechnungsNummern,
  parseRechnungsZeilen,
  parseSeminar,
  parseTeilnehmer,
  type RohSeminar,
  type RohZeile,
} from "../parse.js";
import { detailsUrl, finanzenUrl, listeUrl, SEL, teilnehmerUrl } from "./selectors.js";

async function zeigeAlleZeilen(page: Page, tabelle: string, settleMs: number): Promise<void> {
  const geaendert = await page.evaluate((selector) => {
    const jq = (window as unknown as { jQuery?: (sel: string) => { bootstrapTable?: (cmd: string, opts: object) => void } }).jQuery;
    const tabelleJq = jq ? jq(selector) : undefined;
    if (!tabelleJq || typeof tabelleJq.bootstrapTable !== "function") return false;
    try {
      tabelleJq.bootstrapTable("refreshOptions", { pageSize: 1000 });
      return true;
    } catch {
      return false;
    }
  }, tabelle);
  if (geaendert) await page.waitForTimeout(Math.min(settleMs, 2000));
}

export async function warteAufTeilnehmerzeilen(page: Page, cfg: Config, step: string): Promise<void> {
  const mitDaten = page.locator(`${SEL.liste.zeilen} ${SEL.liste.auswahl}`).first();
  for (let versuch = 0; versuch < 2; versuch += 1) {
    try {
      await mitDaten.waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
      return;
    } catch (error) {
      if (!isPlaywrightTimeout(error)) throw error;
      if (versuch === 0) await page.reload({ waitUntil: "domcontentloaded" });
    }
  }
  const leer = `${SEL.liste.zeilen}.${SEL.liste.keineEintraege}`;
  await requireAttached(page.locator(leer), cfg.stepTimeoutMs, leer, step);
}

export type SeminarStand = { seminar: SeminarDaten; teilnehmer: Teilnehmer[] };

type RohListe = {
  seminar: RohSeminar;
  kopf: string[];
  felder: string[];
  zeilen: RohZeile[];
  fuss: string;
  keineEintraege: boolean;
};

export async function ladeSeminarStand(page: Page, cfg: Config, seminarId: string, step = "liste"): Promise<SeminarStand> {
  pruefeFreigabe(cfg, seminarId, step);
  await page.goto(listeUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  await warteAufTeilnehmerzeilen(page, cfg, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  await zeigeAlleZeilen(page, SEL.liste.tabelle, cfg.listeSettleMs);

  const roh: RohListe = await page.evaluate((sel) => {
    const text = (el: Element | null): string => (el instanceof HTMLElement ? el.innerText : (el?.textContent ?? ""));
    const wert = (selector: string): string => (document.querySelector(selector) as HTMLInputElement | null)?.value ?? "";
    const zeilen = Array.from(document.querySelectorAll(sel.zeilen));
    return {
      seminar: {
        meldeDatum: wert(sel.meldeDatum),
        meldeZeit: wert(sel.meldeZeit),
        zahlungsziel: wert(sel.zahlungsziel),
        kopfText: text(document.querySelector(sel.seminarKopf)).slice(0, 4000),
      },
      kopf: Array.from(document.querySelectorAll(sel.kopf)).map((th) => text(th)),
      felder: Array.from(document.querySelectorAll(sel.kopf)).map((th) => th.getAttribute("data-field") ?? ""),
      zeilen: zeilen
        .filter((zeile) => !zeile.classList.contains(sel.keineEintraege))
        .map((zeile) => ({
          anmNr: (zeile.querySelector(sel.auswahl) as HTMLInputElement | null)?.value ?? "",
          zellen: Array.from(zeile.querySelectorAll("td")).map((td) => ({
            t: text(td),
            f: td.querySelector("span.d-none")?.textContent ?? null,
          })),
        })),
      fuss: text(document.querySelector(sel.fuss)),
      keineEintraege: zeilen.length > 0 && zeilen.every((zeile) => zeile.classList.contains(sel.keineEintraege)),
    };
  }, SEL.liste);

  const seminar = parseSeminar(roh.seminar);
  if (!seminar) {
    throw new IscBotError("FORM_CHANGED", "Meldeschluss, Beginn oder Zahlungsziel des Seminars nicht lesbar", { step });
  }
  const gueltig = roh.zeilen.filter((zeile) => zeile.anmNr !== "");
  const teilnehmer = roh.keineEintraege && gueltig.length === 0 ? [] : parseTeilnehmer(roh.kopf, gueltig, roh.felder);
  if (!teilnehmer) {
    throw new IscBotError("FORM_CHANGED", "Spalten der Teilnehmerliste nicht erkannt", { step });
  }
  const gesamt = parseGesamtzeilen(roh.fuss);
  if (gesamt !== undefined && gesamt > teilnehmer.length) {
    throw new IscBotError("FORM_CHANGED", `Teilnehmerliste unvollständig: ${teilnehmer.length} von ${gesamt} Zeilen sichtbar`, { step });
  }
  return { seminar, teilnehmer };
}

export async function ladeZahlungsziel(page: Page, cfg: Config, seminarId: string, step = "zahlungsziel-lesen"): Promise<number> {
  pruefeFreigabe(cfg, seminarId, step);
  await page.goto(detailsUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.liste.zahlungsziel), cfg.stepTimeoutMs, SEL.liste.zahlungsziel, step);
  const roh = await page.locator(SEL.liste.zahlungsziel).first().inputValue({ timeout: cfg.stepTimeoutMs });
  const wert = Number(roh);
  if (!Number.isInteger(wert) || wert < 0) {
    throw new IscBotError("FORM_CHANGED", "Zahlungsziel des Seminars nicht lesbar", { step });
  }
  return wert;
}

export async function ladeDetail(page: Page, cfg: Config, seminarId: string, anmNr: string, step = "detail"): Promise<Detail> {
  pruefeFreigabe(cfg, seminarId, step);
  await page.goto(teilnehmerUrl(cfg.iscBaseUrl, seminarId, anmNr), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.teilnehmer.statusTab), cfg.stepTimeoutMs, SEL.teilnehmer.statusTab, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);

  const roh = await page.evaluate((sel) => {
    const finanzen = document.querySelector(sel.finanzen);
    const tabellen = Array.from(document.querySelectorAll("table"));
    const historie = tabellen.find((tabelle) => {
      const kopf = Array.from(tabelle.querySelectorAll("th")).map((th) => (th.textContent ?? "").trim());
      return kopf.includes("Am") && kopf.includes("Status") && kopf.includes("durch");
    });
    return {
      finanzenText: finanzen?.textContent ?? "",
      linkText: Array.from(finanzen?.querySelectorAll("a") ?? []).map((a) => a.textContent ?? ""),
      historie: historie
        ? Array.from(historie.querySelectorAll("tbody tr")).map((zeile) => Array.from(zeile.querySelectorAll("td")).map((td) => td.textContent ?? ""))
        : [],
      hatHistorie: historie !== undefined,
    };
  }, SEL.teilnehmer);

  if (!roh.hatHistorie) {
    throw new IscBotError("FORM_CHANGED", "Statushistorie des Teilnehmers nicht gefunden", { step });
  }
  return {
    rechnungsNummern: parseRechnungsNummern([roh.finanzenText, ...roh.linkText].join(" ")),
    historie: parseHistorie(roh.historie),
  };
}

async function tabellenText(page: Page, cfg: Config): Promise<string> {
  return page.locator("main table tbody").first().innerText({ timeout: cfg.stepTimeoutMs }).catch(() => "");
}

async function stabilerText(page: Page, cfg: Config): Promise<string> {
  const start = Date.now();
  let letzter = await tabellenText(page, cfg);
  let stabil = 0;
  while (Date.now() - start < cfg.stepTimeoutMs) {
    await page.waitForTimeout(600);
    const aktuell = await tabellenText(page, cfg);
    stabil = aktuell === letzter ? stabil + 1 : 0;
    letzter = aktuell;
    if (stabil >= 3) return letzter;
  }
  return letzter;
}

async function warteBisAktualisiert(page: Page, cfg: Config, vorher: string, step: string): Promise<void> {
  const start = Date.now();
  let letzter = vorher;
  let stabil = 0;
  let geaendert = false;
  while (Date.now() - start < cfg.stepTimeoutMs * 2) {
    await page.waitForTimeout(600);
    const aktuell = await tabellenText(page, cfg);
    if (aktuell !== vorher) geaendert = true;
    stabil = aktuell === letzter ? stabil + 1 : 0;
    letzter = aktuell;
    if (geaendert && stabil >= 3 && Date.now() - start >= cfg.listeSettleMs) return;
  }
  throw new IscBotError("FORM_CHANGED", "Rechnungsliste hat sich nach dem Filtern nicht aktualisiert", { step });
}

export async function ladeRechnungen(page: Page, cfg: Config, seminarId: string, jahr: number, step = "rechnungen"): Promise<Rechnung[]> {
  pruefeFreigabe(cfg, seminarId, step);
  await page.goto(finanzenUrl(cfg.iscBaseUrl), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.finanzen.seminar), cfg.stepTimeoutMs, SEL.finanzen.seminar, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);

  const vorher = await stabilerText(page, cfg);
  const gesetzt = await page.evaluate(
    ({ sel, seminar, jahr }) => {
      const setze = (selector: string, wert: string): boolean => {
        const feld = document.querySelector(selector) as HTMLSelectElement | null;
        if (!feld || !Array.from(feld.options).some((option) => option.value === wert)) return false;
        feld.value = wert;
        feld.dispatchEvent(new Event("change", { bubbles: true }));
        const jq = (window as unknown as { jQuery?: (el: Element) => { trigger: (name: string) => void } }).jQuery;
        if (jq) jq(feld).trigger("change");
        return true;
      };
      return { jahr: setze(sel.jahr, jahr), seminar: setze(sel.seminar, seminar) };
    },
    { sel: SEL.finanzen, seminar: seminarId, jahr: String(jahr) },
  );
  if (!gesetzt.jahr || !gesetzt.seminar) {
    throw new IscBotError("FORM_CHANGED", `Filter der Rechnungsliste kennt Jahr ${jahr} oder Seminar ${seminarId} nicht`, { step });
  }
  await warteBisAktualisiert(page, cfg, vorher, step);
  await zeigeAlleZeilen(page, "main table", cfg.listeSettleMs);

  const roh = await page.evaluate((sel) => {
    const text = (el: Element): string => (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ""));
    return {
      kopf: Array.from(document.querySelectorAll(sel.kopf)).map((th) => text(th)),
      felder: Array.from(document.querySelectorAll(sel.kopf)).map((th) => th.getAttribute("data-field") ?? ""),
      zeilen: Array.from(document.querySelectorAll(sel.zeilen)).map((zeile) => Array.from(zeile.querySelectorAll("td")).map((td) => text(td))),
      fuss: text(document.querySelector(sel.fuss) ?? document.body),
    };
  }, SEL.finanzen);
  const rechnungen = parseRechnungsZeilen(roh.kopf, roh.zeilen, roh.felder);
  const gesamt = parseGesamtzeilen(roh.fuss);
  if (gesamt !== undefined && gesamt > rechnungen.length) {
    throw new IscBotError("FORM_CHANGED", `Rechnungsliste unvollständig: ${rechnungen.length} von ${gesamt} Zeilen sichtbar`, { step });
  }
  return rechnungen;
}
