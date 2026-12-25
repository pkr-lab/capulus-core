import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, isPlaywrightTimeout, requireAttached } from "../basis.js";
import type { SeminarDaten, Teilnehmer } from "../domain.js";
import { parseGesamtzeilen, parseRechnungsNummern, parseSeminar, parseSeminarListe, parseTeilnehmer, type RohSeminar, type RohZeile } from "../parse.js";
import { parseIscGebuehren, type IscRegeln } from "../regeln.js";
import type { SeminarListenEintrag } from "../seminare.js";
import { detailsUrl, listeUrl, planungUrl, SEL, teilnehmerUrl } from "./selectors.js";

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

export type SeminarStand = { seminar: SeminarDaten; teilnehmer: Teilnehmer[]; kostenfrei: boolean };

type RohListe = {
  seminar: RohSeminar;
  kopf: string[];
  felder: string[];
  zeilen: RohZeile[];
  fuss: string;
  keineEintraege: boolean;
  kostenfrei: string;
};

export async function ladeSeminarStand(page: Page, cfg: Config, seminarId: string, step = "liste"): Promise<SeminarStand> {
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
      kostenfrei: wert(sel.kostenfrei),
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
  return { seminar, teilnehmer, kostenfrei: roh.kostenfrei === "1" };
}

export async function ladeSeminarListe(page: Page, cfg: Config, jahre: number[], step = "seminare"): Promise<SeminarListenEintrag[]> {
  await page.goto(planungUrl(cfg.iscBaseUrl), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.planung.tabelle), cfg.stepTimeoutMs, SEL.planung.tabelle, step);

  const eintraege: SeminarListenEintrag[] = [];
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
      { tabelle: SEL.planung.tabelle, jahr: String(jahr) },
    );
    const zeilen = parseSeminarListe(roh);
    if (!zeilen) throw new IscBotError("FORM_CHANGED", `Seminarliste ${jahr} nicht lesbar`, { step });
    eintraege.push(...zeilen);
  }
  return eintraege;
}

export type GebuehrStand = { zugeordnet: boolean; angeboten: string[]; gewaehlt: string[] };

export async function ladeGebuehren(page: Page, cfg: Config, seminarId: string, anmNr: string, step = "gebuehr"): Promise<GebuehrStand> {
  await page.goto(teilnehmerUrl(cfg.iscBaseUrl, seminarId, anmNr), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.teilnehmer.rechnungForm), cfg.stepTimeoutMs, SEL.teilnehmer.rechnungForm, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  const formular = page.locator(SEL.teilnehmer.rechnungForm).first();
  const bereinigt = (texte: string[]): string[] => texte.map((text) => text.replace(/\s+/g, " ").trim());
  const gewaehlt = bereinigt(await formular.locator(SEL.teilnehmer.gewaehlteGebuehr).allTextContents());
  return {
    zugeordnet: gewaehlt.length > 0,
    angeboten: bereinigt(await formular.locator(`${SEL.teilnehmer.position} option`).allTextContents()),
    gewaehlt,
  };
}

export async function ladeIscRegeln(page: Page, cfg: Config, seminarId: string, step = "gebuehrenregeln"): Promise<IscRegeln> {
  await page.goto(detailsUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.details.gebuehrToken), cfg.stepTimeoutMs, SEL.details.gebuehrToken, step);
  const roh = await page.evaluate(
    async ({ sel, id }) => {
      const token = (document.querySelector(sel.gebuehrToken) as HTMLInputElement | null)?.value ?? "";
      const rollen = Array.from(document.querySelectorAll(`${sel.regelRolle} option`)).map((o) => [(o.textContent ?? "").trim(), (o as HTMLOptionElement).value]);
      const url = new URL("/apps/seminar", location.href);
      url.search = new URLSearchParams({ page: "restGebuehren", noheader: "1", format: "json", action: "list", lehrgang_id: id, csrf: token }).toString();
      const antwort = await fetch(url, { headers: { "X-Requested-With": "XMLHttpRequest" } });
      return { text: antwort.ok ? await antwort.text() : undefined, rollen };
    },
    { sel: SEL.details, id: seminarId },
  );
  const gebuehren = parseIscGebuehren(roh.text);
  if (!gebuehren) throw new IscBotError("FORM_CHANGED", "Gebühren des Seminars nicht lesbar", { step });
  return { gebuehren, rollen: Object.fromEntries(roh.rollen.filter(([, wert]) => wert)) };
}

export async function ladeZahlungsziel(page: Page, cfg: Config, seminarId: string, step = "zahlungsziel-lesen"): Promise<number> {
  await page.goto(detailsUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.liste.zahlungsziel), cfg.stepTimeoutMs, SEL.liste.zahlungsziel, step);
  const roh = await page.locator(SEL.liste.zahlungsziel).first().inputValue({ timeout: cfg.stepTimeoutMs });
  const wert = Number(roh);
  if (!Number.isInteger(wert) || wert < 0) {
    throw new IscBotError("FORM_CHANGED", "Zahlungsziel des Seminars nicht lesbar", { step });
  }
  return wert;
}

export async function ladeRechnungsNummern(page: Page, cfg: Config, seminarId: string, anmNr: string, step = "rechnung-pruefen"): Promise<string[]> {
  await page.goto(teilnehmerUrl(cfg.iscBaseUrl, seminarId, anmNr), { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(SEL.teilnehmer.finanzen), cfg.stepTimeoutMs, SEL.teilnehmer.finanzen, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  return parseRechnungsNummern((await page.locator(SEL.teilnehmer.finanzen).first().textContent()) ?? "");
}
