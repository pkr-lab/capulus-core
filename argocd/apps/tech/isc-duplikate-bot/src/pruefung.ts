import {
  pruefeIsc,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type Pruefschritt,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { teileEin } from "./einteilung.js";
import { ladeDuplikate, oeffneVergleich } from "./isc/lesen.js";
import { istErlaubt } from "./waechter.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  let paar: [string, string] | undefined;
  const schritte: Pruefschritt[] = [
    {
      name: "duplikatliste",
      pruefe: async (page) => {
        const { kandidaten, pruefen } = teileEin(await ladeDuplikate(page, cfg), cfg.gliederungName, cfg.platzhalterAnschriften);
        const gruppe = [...kandidaten, ...pruefen][0];
        if (gruppe) paar = [gruppe.personen[0]!.id, gruppe.personen[1]!.id];
      },
    },
    {
      name: "vergleichsmaske",
      pruefe: async (page) => {
        if (!paar) return { uebersprungen: "keine Duplikate vorhanden" };
        await oeffneVergleich(page, cfg, paar);
      },
    },
  ];
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: (methode, url, body) => istErlaubt(methode, url, body, undefined), schritte });
}
