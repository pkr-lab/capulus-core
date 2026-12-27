import type { Page } from "playwright";
import { IscBotError } from "../errors.js";
import { oeffneApp, rufeDienst } from "./seiten.js";

const URKUNDEN_SEITE = "/apps/urkunden?page=uebersicht";
const URKUNDEN_SERVICE = "/apps/urkunden?page=service";
const URKUNDEN_AKTION = "ladeUrkundenListe";
const URKUNDE_AKTION = "ladeUrkunde";

type UrkundenConfig = { iscBaseUrl: string; stepTimeoutMs: number };

export async function ladeUrkundenListe(page: Page, cfg: UrkundenConfig, jahr: string, step = "urkunden"): Promise<unknown[]> {
  await oeffneApp(page, cfg, URKUNDEN_SEITE, "Urkunden-App", step);
  const daten = { jahr, ausbildungId: "", inaktiveAnzeigen: false, mitVerlaengerungen: false };
  const liste = await rufeDienst(page, cfg, { dienst: URKUNDEN_SERVICE, aktion: URKUNDEN_AKTION, daten, name: URKUNDEN_AKTION, step });
  if (!Array.isArray(liste)) {
    throw new IscBotError("FORM_CHANGED", `${URKUNDEN_AKTION} lieferte keine Liste`, { step });
  }
  return liste;
}

export async function ladeUrkunde(page: Page, cfg: UrkundenConfig, qualiUid: number, step = "details"): Promise<unknown> {
  return rufeDienst(page, cfg, { dienst: URKUNDEN_SERVICE, aktion: URKUNDE_AKTION, daten: { qualiUid }, name: URKUNDE_AKTION, step });
}
