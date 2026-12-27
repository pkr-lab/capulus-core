import {
  erwarte,
  ladeUrkunde,
  nurLesend,
  pruefeIsc,
  urkundenSchritte,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { normalisiereDetails } from "./details.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  const schritte = urkundenSchritte(cfg, async (page, qualiUid) => {
    erwarte(normalisiereDetails(await ladeUrkunde(page, cfg, qualiUid)) !== null, "Details der Urkunde nicht erkannt");
  });
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: nurLesend(["ladeUrkunde"]), schritte });
}
