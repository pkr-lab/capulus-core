import type { Page } from "playwright";
import type { Config } from "./config.js";
import { IscBotError, requireAttached } from "./basis.js";

const PLANUNG = "#LehrgangUebersicht";
const LISTE = "#seminarTeilnehmerEventsTable";
const AUSWAHL = 'input[name="teilnehmerAuswahlAusTeilnehmerList[]"]';
const VORAUS = "#teilnehmerVoraussetzungNachweisliste";
const PFLICHT = ["nachname", "vorname", "status", "bestaetigtTn", "bestaetigtVerwalter"] as const;
const SPALTEN = [...PFLICHT, "hasRechnung", "bezahlt"] as const;

export type Seminar = { id: string; nummer?: string; titel: string; beginn: string; anmeldungen: number };
export type Zeile = {
  anmNr: string;
  vorname: string;
  nachname: string;
  status: string;
  bestaetigtTn: boolean;
  bestaetigtVerwalter: boolean;
  rechnung: boolean | null;
  bezahlt: boolean | null;
};
export type Voraussetzung = { text: string; erfuellt: boolean };
export type Detail = { emails: string[]; voraussetzungen: Voraussetzung[] };

export async function ladeSeminare(page: Page, cfg: Config, jahre: number[]): Promise<Seminar[]> {
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung`, { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(PLANUNG), cfg.stepTimeoutMs, PLANUNG, "seminare");
  const alle: Seminar[] = [];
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
      { tabelle: PLANUNG, jahr: String(jahr) },
    );
    let zeilen: unknown;
    try {
      zeilen = JSON.parse(roh ?? "");
    } catch {
      zeilen = undefined;
    }
    if (!Array.isArray(zeilen)) throw new IscBotError("FORM_CHANGED", `Seminarliste ${jahr} nicht lesbar`, { step: "seminare" });
    for (const zeile of zeilen as Record<string, unknown>[]) {
      const id = String(zeile.id ?? "");
      if (!/^\d{1,12}$/.test(id) || /abgesagt|storniert|gelöscht/i.test(String(zeile.status_text ?? ""))) continue;
      alle.push({
        id,
        nummer: String(zeile.lehrgang_nr ?? "").trim(),
        titel: String(zeile.titel ?? "").replace(/\s+/g, " ").trim(),
        beginn: String(zeile.start ?? "").slice(0, 10),
        anmeldungen: Number(zeile.anzahlTnAngemeldetExclWarteliste ?? 0) + Number(zeile.anzahlTnWarteliste ?? 0),
      });
    }
  }
  return alle;
}

export async function ladeZeilen(page: Page, cfg: Config, seminarId: string): Promise<Zeile[]> {
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung&id=${seminarId}&sub=lehrgangTabTeilnehmer`, { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(`${LISTE} tbody tr ${AUSWAHL}`).first(), cfg.stepTimeoutMs, AUSWAHL, "liste");
  const vergroessert = await page.evaluate((tabelle) => {
    const jq = (window as unknown as { jQuery?: (s: string) => { bootstrapTable?: (c: string, o: object) => void } }).jQuery;
    const element = jq?.(tabelle);
    if (typeof element?.bootstrapTable !== "function") return false;
    element.bootstrapTable("refreshOptions", { pageSize: 1000 });
    return true;
  }, LISTE);
  if (vergroessert) await page.waitForTimeout(cfg.listeSettleMs);

  const roh = await page.evaluate(
    ({ tabelle, auswahl, spalten, pflicht }) => {
      const felder = Array.from(document.querySelectorAll(`${tabelle} thead th`)).map((th) => th.getAttribute("data-field") ?? "");
      if (pflicht.some((feld) => !felder.includes(feld))) return undefined;
      return Array.from(document.querySelectorAll<HTMLTableRowElement>(`${tabelle} tbody tr`)).map((zeile) => {
        const werte: Record<string, string> = { anmNr: zeile.querySelector<HTMLInputElement>(auswahl)?.value ?? "" };
        for (const feld of spalten.filter((f) => felder.includes(f))) {
          const zelle = zeile.cells[felder.indexOf(feld)];
          werte[feld] = (zelle?.querySelector("span.d-none")?.textContent ?? zelle?.textContent ?? "").replace(/\s+/g, " ").trim();
        }
        return werte;
      });
    },
    { tabelle: LISTE, auswahl: AUSWAHL, spalten: [...SPALTEN], pflicht: [...PFLICHT] },
  );
  if (!roh) throw new IscBotError("FORM_CHANGED", "Spalten der Teilnehmerliste nicht erkannt", { step: "liste" });
  const ja = (wert: string | undefined): boolean => wert?.toLowerCase() === "ja";
  return roh
    .filter((w) => /^\d{1,12}$/.test(w.anmNr ?? ""))
    .map((w) => ({
      anmNr: w.anmNr!,
      vorname: w.vorname!,
      nachname: w.nachname!,
      status: w.status!,
      bestaetigtTn: ja(w.bestaetigtTn),
      bestaetigtVerwalter: ja(w.bestaetigtVerwalter),
      rechnung: w.hasRechnung === undefined ? null : ja(w.hasRechnung),
      bezahlt: w.bezahlt === undefined ? null : ja(w.bezahlt),
    }));
}

function eintraege(daten: unknown): Record<string, unknown>[] {
  if (!Array.isArray(daten) || daten.some((eintrag) => !eintrag || typeof eintrag !== "object")) {
    throw new IscBotError("FORM_CHANGED", "Voraussetzungen nicht erkannt", { step: "teilnehmer" });
  }
  return daten as Record<string, unknown>[];
}

function bezeichnung(eintrag: unknown): string {
  const text = (eintrag as { beschreibungPublic?: unknown } | undefined)?.beschreibungPublic;
  if (typeof text !== "string" || !text.trim()) {
    throw new IscBotError("FORM_CHANGED", "Bezeichnung einer Voraussetzung fehlt", { step: "teilnehmer" });
  }
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

export function werteVoraussetzungen(nachweise: unknown, offene: unknown): Voraussetzung[] {
  const erfasst = eintraege(nachweise).map((nachweis) => {
    if (typeof nachweis.isErfuellt !== "boolean") {
      throw new IscBotError("FORM_CHANGED", "Stand einer Voraussetzung fehlt", { step: "teilnehmer" });
    }
    return { text: bezeichnung(nachweis.voraussetzungZuErbringen), erfuellt: nachweis.isErfuellt };
  });
  const gruppen = new Map<unknown, string[]>();
  eintraege(offene).forEach((offen, index) => {
    const schluessel = offen.gruppenSchluessel ?? `einzeln-${index}`;
    gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), bezeichnung(offen)]);
  });
  const fehlend = [...gruppen.values()].map((texte) => ({ text: texte.join(" oder "), erfuellt: false }));
  return [...erfasst, ...fehlend];
}

export async function ladeDetail(page: Page, cfg: Config, seminarId: string, anmNr: string): Promise<Detail> {
  const warte = (abfrage: string) =>
    page
      .waitForResponse((r) => r.url().includes(abfrage), { timeout: cfg.stepTimeoutMs })
      .then((r) => r.json() as Promise<unknown>)
      .catch(() => undefined);
  const nachweise = warte("page=restNachweise&action=list");
  const offene = warte("page=restVoraussetzungen&action=offenetn");
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung&id=${seminarId}&anm_nr=${anmNr}`, { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(VORAUS), cfg.stepTimeoutMs, VORAUS, "teilnehmer");
  const voraussetzungen = werteVoraussetzungen(await nachweise, await offene);

  const emails = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#personcontactform [id^="personcontactrow"]'))
      .filter((z) => z.querySelector<HTMLSelectElement>("select[name$='[contact_type]']")?.value === "3")
      .map((z) => z.querySelector<HTMLInputElement>("[name$='[contact_entry]']")?.value ?? ""),
  );
  return { emails, voraussetzungen };
}
