import type { Page } from "playwright";
import { IscBotError } from "../errors.js";
import { requireAttached } from "./helpers.js";
import { ladeSeminarRohdaten, zeigeAlleZeilen } from "./seiten.js";
import { ISC_SEL } from "./selectors.js";

type SeminarConfig = { iscBaseUrl: string; stepTimeoutMs: number };

const LISTE = ISC_SEL.seminar.teilnehmerTabelle;
const AUSWAHL = ISC_SEL.seminar.auswahl;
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

export async function ladeSeminare(page: Page, cfg: SeminarConfig, jahre: number[]): Promise<Seminar[]> {
  const alle: Seminar[] = [];
  for (const { jahr, roh } of await ladeSeminarRohdaten(page, cfg, jahre)) {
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

export async function ladeZeilen(page: Page, cfg: SeminarConfig & { listeSettleMs: number }, seminarId: string): Promise<Zeile[]> {
  await page.goto(`${cfg.iscBaseUrl}/apps/seminar?page=planung&id=${seminarId}&sub=lehrgangTabTeilnehmer`, { waitUntil: "domcontentloaded" });
  await requireAttached(page.locator(`${LISTE} tbody tr ${AUSWAHL}`).first(), cfg.stepTimeoutMs, AUSWAHL, "liste");
  await zeigeAlleZeilen(page, LISTE, cfg.listeSettleMs);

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
