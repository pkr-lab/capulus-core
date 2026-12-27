import {
  istLesend,
  pruefeIsc,
  seminarSchritte,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { ladeDetail } from "./isc.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  const schritte = seminarSchritte(cfg, async (page, seminarId, anmNr) => {
    await ladeDetail(page, cfg, seminarId, anmNr);
  });
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: istLesend, schritte });
}
