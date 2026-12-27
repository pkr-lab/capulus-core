import {
  erwarte,
  ladeUrkunde,
  nurLesend,
  pruefeIsc,
  urkundenSchritte,
  vorhanden,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type Pruefschritt,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { openCreateForm, readCategoryOptions } from "./isc/news-form.js";
import { SEL } from "./isc/selectors.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  const formular: Pruefschritt = {
    name: "newsformular",
    pruefe: async (page) => {
      await openCreateForm(page, cfg);
      erwarte((await readCategoryOptions(page, cfg)).length > 0, "Keine News-Kategorien erkannt");
      const { news, tabs, media } = SEL;
      await vorhanden(
        page,
        [
          news.startDate,
          news.archiveDate,
          news.endDate,
          news.type,
          news.subtitle,
          news.text,
          news.author,
          news.authorEmail,
          news.save,
          tabs.start,
          tabs.asset,
          tabs.social,
          ...SEL.typeBlocks,
          media.disallowResize,
          media.firstAssetOnlyTeaser,
          media.uploadRibbonButton,
          media.dropzone,
        ],
        cfg.stepTimeoutMs,
      );
    },
  };
  const urkunden = urkundenSchritte(cfg, async (page, qualiUid) => {
    await ladeUrkunde(page, cfg, qualiUid);
  });
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: nurLesend(["ladeUrkunde"]), schritte: [formular, ...urkunden] });
}
