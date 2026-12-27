import {
  istLesend,
  pruefeIsc,
  seminarSchritte,
  vorhanden,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { ladeStand } from "./isc.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  const schritte = seminarSchritte(cfg, async (page, seminarId, anmNr) => {
    await ladeStand(page, cfg, seminarId, anmNr);
    await vorhanden(page, ["#csrf"], cfg.stepTimeoutMs);
  });
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: istLesend, schritte });
}
