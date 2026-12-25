import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, requireAttached } from "../basis.js";
import { ladeZahlungsziel, warteAufTeilnehmerzeilen } from "./lesen.js";
import { detailsUrl, listeUrl, SEL, teilnehmerUrl } from "./selectors.js";

export function pruefeSeite(page: Page, seminarId: string, step: string): void {
  const id = new URL(page.url()).searchParams.get("id");
  if (id !== seminarId) {
    throw new IscBotError("STATE_CHANGED", `Geöffnete Seite gehört zu Seminar ${id ?? "unbekannt"}, erwartet ${seminarId}`, { step });
  }
}

async function absendenUndWarten(page: Page, ausloeser: () => Promise<unknown>, warteMs: number): Promise<void> {
  const navigation = page.waitForEvent("framenavigated", { predicate: (frame) => frame === page.mainFrame(), timeout: warteMs }).catch(() => undefined);
  await ausloeser();
  await navigation;
  await page.waitForLoadState("load", { timeout: warteMs }).catch(() => undefined);
}

export async function setzeZahlungsziel(page: Page, cfg: Config, seminarId: string, tage: number, step = "zahlungsziel"): Promise<void> {
  if (!Number.isInteger(tage) || tage < 0 || tage > 3650) {
    throw new IscBotError("VALIDATION_FAILED", `Zahlungsziel ${tage} ist ungültig`, { step });
  }
  await page.goto(detailsUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  pruefeSeite(page, seminarId, step);
  await requireAttached(page.locator(SEL.liste.zahlungsziel), cfg.stepTimeoutMs, SEL.liste.zahlungsziel, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);

  const antwort = page.waitForResponse((response) => response.url().includes("page=restFinanzen"), { timeout: cfg.stepTimeoutMs }).catch(() => undefined);
  await page.locator(SEL.liste.zahlungsziel).first().evaluate((feld, wert) => {
    const eingabe = feld as HTMLInputElement;
    eingabe.value = wert;
    eingabe.dispatchEvent(new Event("input", { bubbles: true }));
    eingabe.dispatchEvent(new Event("change", { bubbles: true }));
  }, String(tage));
  const gespeichert = await antwort;
  if (!gespeichert || !gespeichert.ok()) {
    throw new IscBotError("SAVE_UNCONFIRMED", "Keine erfolgreiche Antwort beim Speichern des Zahlungsziels", { step });
  }
  const gelesen = await ladeZahlungsziel(page, cfg, seminarId, `${step}-pruefen`);
  if (gelesen !== tage) {
    throw new IscBotError("SAVE_UNCONFIRMED", `Zahlungsziel ist nach dem Speichern ${gelesen}, erwartet ${tage}`, { step });
  }
}

export async function legeRechnungAn(page: Page, cfg: Config, seminarId: string, anmNr: string, step = "rechnung-anlegen"): Promise<void> {
  await page.goto(teilnehmerUrl(cfg.iscBaseUrl, seminarId, anmNr), { waitUntil: "domcontentloaded" });
  pruefeSeite(page, seminarId, step);
  await requireAttached(page.locator(SEL.teilnehmer.rechnungForm), cfg.stepTimeoutMs, SEL.teilnehmer.rechnungForm, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);

  const formular = page.locator(SEL.teilnehmer.rechnungForm).first();
  const gewaehlteGebuehren = await formular.locator(`${SEL.teilnehmer.position} option:checked`).count();
  if (gewaehlteGebuehren === 0) {
    throw new IscBotError("STATE_CHANGED", "Dem Teilnehmer ist keine Gebühr zugeordnet", { step });
  }
  const bestaetigung = formular.locator(SEL.teilnehmer.statusBdV);
  if ((await bestaetigung.count()) > 0 && (await bestaetigung.first().isChecked())) {
    await bestaetigung.first().uncheck({ force: true, timeout: cfg.stepTimeoutMs });
  }
  const anlegen = formular.locator(SEL.teilnehmer.anlegen).first();
  await requireAttached(anlegen, cfg.stepTimeoutMs, SEL.teilnehmer.anlegen, step);
  await absendenUndWarten(page, () => anlegen.evaluate((knopf) => (knopf as HTMLInputElement).click()), cfg.stepTimeoutMs);
}

async function waehleNurTeilnehmer(page: Page, cfg: Config, seminarId: string, anmNr: string, step: string): Promise<void> {
  await page.goto(listeUrl(cfg.iscBaseUrl, seminarId), { waitUntil: "domcontentloaded" });
  pruefeSeite(page, seminarId, step);
  await warteAufTeilnehmerzeilen(page, cfg, step);
  await page.waitForLoadState("load", { timeout: cfg.stepTimeoutMs }).catch(() => undefined);

  const auswahl = page.locator(`${SEL.liste.auswahl}[value="${anmNr}"]`);
  if ((await auswahl.count()) !== 1) {
    throw new IscBotError("STATE_CHANGED", `Teilnehmer ${anmNr} steht nicht in der Liste`, { step });
  }
  const ausgewaehlt = await page.evaluate(
    ({ liste, nr }) => {
      const alle = Array.from(document.querySelectorAll(liste)) as HTMLInputElement[];
      for (const feld of alle) {
        if (feld.checked && feld.value !== nr) feld.click();
      }
      const ziel = alle.find((feld) => feld.value === nr);
      if (ziel && !ziel.checked) ziel.click();
      return alle.filter((feld) => feld.checked).map((feld) => feld.value);
    },
    { liste: SEL.liste.auswahl, nr: anmNr },
  );
  if (ausgewaehlt.length !== 1 || ausgewaehlt[0] !== anmNr) {
    throw new IscBotError("STATE_CHANGED", "Auswahl in der Teilnehmerliste ist nicht eindeutig", { step });
  }
}

export async function ordneGebuehrZu(page: Page, cfg: Config, seminarId: string, anmNr: string, gebuehr: string, step = "gebuehr-zuordnen"): Promise<void> {
  if (!/^\d+$/.test(anmNr)) throw new IscBotError("VALIDATION_FAILED", "Anmeldenummer ungültig", { step });
  await waehleNurTeilnehmer(page, cfg, seminarId, anmNr, step);
  await requireAttached(page.locator(SEL.gebuehrDialog.auswahl), cfg.stepTimeoutMs, SEL.gebuehrDialog.auswahl, step);

  const gesetzt = await page.evaluate(
    ({ auswahlSel, name }) => {
      const feld = document.querySelector(auswahlSel) as HTMLSelectElement | null;
      if (!feld) return false;
      const optionen = Array.from(feld.options);
      const passend = optionen.filter((o) => (o.textContent ?? "").replace(/\s+/g, " ").trim() === name);
      if (passend.length !== 1) return false;
      for (const option of optionen) option.selected = option === passend[0];
      feld.dispatchEvent(new Event("change", { bubbles: true }));
      return feld.selectedOptions.length === 1;
    },
    { auswahlSel: SEL.gebuehrDialog.auswahl, name: gebuehr },
  );
  if (!gesetzt) throw new IscBotError("FORM_CHANGED", `Gebühr „${gebuehr}“ steht im Dialog nicht eindeutig zur Auswahl`, { step });

  const zuordnen = page.locator(SEL.gebuehrDialog.zuordnen).first();
  await requireAttached(zuordnen, cfg.stepTimeoutMs, SEL.gebuehrDialog.zuordnen, step);
  await absendenUndWarten(page, () => zuordnen.evaluate((knopf) => (knopf as HTMLElement).click()), cfg.stepTimeoutMs);
}

export async function setzeStatus(
  page: Page,
  cfg: Config,
  seminarId: string,
  anmNr: string,
  statusId: string,
  mail: boolean,
  step = "status",
): Promise<void> {
  if (!/^\d+$/.test(anmNr) || !/^\d+$/.test(statusId)) {
    throw new IscBotError("VALIDATION_FAILED", "Anmeldenummer oder Status ungültig", { step });
  }
  await waehleNurTeilnehmer(page, cfg, seminarId, anmNr, step);

  await requireAttached(page.locator(SEL.status.oeffnen), cfg.stepTimeoutMs, SEL.status.oeffnen, step);
  await page.locator(SEL.status.oeffnen).first().evaluate((knopf) => (knopf as HTMLElement).click());
  await page.locator(SEL.status.modal).first().waitFor({ state: "visible", timeout: cfg.stepTimeoutMs }).catch(() => {
    throw new IscBotError("FORM_CHANGED", "Dialog „Status setzen“ öffnet sich nicht", { step });
  });

  const gesetzt = await page.evaluate(
    ({ auswahlSel, wert }) => {
      const feld = document.querySelector(auswahlSel) as HTMLSelectElement | null;
      if (!feld || !Array.from(feld.options).some((option) => option.value === wert)) return false;
      feld.value = wert;
      feld.dispatchEvent(new Event("change", { bubbles: true }));
      const jq = (window as unknown as { jQuery?: (el: Element) => { selectpicker?: (cmd: string, val?: string) => void } }).jQuery;
      const picker = jq ? jq(feld) : undefined;
      if (picker && typeof picker.selectpicker === "function") {
        picker.selectpicker("val", wert);
        picker.selectpicker("refresh");
      }
      return feld.value === wert;
    },
    { auswahlSel: SEL.status.auswahl, wert: statusId },
  );
  if (!gesetzt) {
    throw new IscBotError("FORM_CHANGED", `Status ${statusId} steht im Dialog nicht zur Auswahl`, { step });
  }

  const mailKnopf = page.locator(mail ? SEL.status.mailJa : SEL.status.mailNein).first();
  await requireAttached(mailKnopf, cfg.stepTimeoutMs, mail ? SEL.status.mailJa : SEL.status.mailNein, step);
  await mailKnopf.evaluate((knopf) => (knopf as HTMLElement).click());

  const absenden = page.locator(SEL.status.absenden).first();
  await requireAttached(absenden, cfg.stepTimeoutMs, SEL.status.absenden, step);
  await absendenUndWarten(page, () => absenden.evaluate((knopf) => (knopf as HTMLElement).click()), cfg.stepTimeoutMs);
}
