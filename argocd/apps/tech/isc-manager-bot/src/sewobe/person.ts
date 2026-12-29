import type { FrameLocator, Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError } from "../basis.js";
import type { SewobePerson } from "../sync/types.js";
import { isPlaywrightTimeout, requireAttached } from "../basis.js";
import type { Hit } from "./search.js";
import { SEWOBE } from "./selectors.js";

const EINTRITT_ZEILE_MS = 2000;

async function selectedText(frame: FrameLocator, selector: string): Promise<string> {
  return frame
    .locator(selector)
    .first()
    .evaluate((el) => {
      const select = el as HTMLSelectElement;
      return select.options[select.selectedIndex]?.text ?? "";
    });
}

async function readMitgliedsdatum(frame: FrameLocator, cfg: Config, label: RegExp): Promise<string> {
  const fields = SEWOBE.detail;
  const widget = frame.frameLocator(fields.mitgliedsdatenFrame);
  try {
    await widget.locator(fields.mitgliedsdatenTabelle).first().waitFor({ state: "attached", timeout: cfg.stepTimeoutMs });
    const row = widget.locator(fields.eintrittZeile).filter({ hasText: label }).locator(fields.eintrittWert).first();
    return (await row.textContent({ timeout: EINTRITT_ZEILE_MS })) ?? "";
  } catch (error) {
    if (isPlaywrightTimeout(error)) return "";
    throw error;
  }
}

export async function readPerson(page: Page, cfg: Config, hit: Hit, mitAustritt = false): Promise<SewobePerson> {
  const step = "sewobe-person";
  if (hit.href === "") throw new IscBotError("FORM_CHANGED", "Treffer in SEWOBE enthält keinen Link zur Personenseite", { step });
  const target = new URL(hit.href, page.url()).toString();
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: cfg.stepTimeoutMs });

  const frame = page.frameLocator(SEWOBE.frames.detail);
  const fields = SEWOBE.detail;
  await requireAttached(frame.locator(fields.vorname), cfg.stepTimeoutMs, "Personenformular in SEWOBE", step);

  const read = (selector: string): Promise<string> => frame.locator(selector).first().inputValue({ timeout: cfg.stepTimeoutMs });
  return {
    vorname: await read(fields.vorname),
    nachname: await read(fields.nachname),
    geburtstag: await read(fields.geburtstag),
    anrede: await selectedText(frame, fields.anrede),
    mitgliedsnummer: hit.number,
    strasse: await read(fields.strasse),
    plz: await read(fields.plz),
    ort: await read(fields.ort),
    land: await selectedText(frame, fields.land),
    telefon: await read(fields.telefon),
    mobil: await read(fields.mobil),
    email: await read(fields.email),
    eintritt: await readMitgliedsdatum(frame, cfg, fields.eintrittLabel),
    ...(hit.active && !mitAustritt ? {} : { austritt: await readMitgliedsdatum(frame, cfg, fields.austrittLabel) }),
  };
}
