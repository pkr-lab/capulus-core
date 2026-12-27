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
import type { Page } from "playwright";
import type { Config } from "./config.js";
import { sucheNews } from "./isc/duplicates.js";
import { openCreateForm, readCategoryOptions } from "./isc/news-form.js";
import { SEL, editUrl } from "./isc/selectors.js";

const SUCHWOERTER = ["DLRG", "Schwimm", "Rettung"];

async function irgendeineNews(page: Page, cfg: Config): Promise<number | undefined> {
  for (const wort of SUCHWOERTER) {
    const [treffer] = await sucheNews(page, cfg, wort, "bearbeitungsseite");
    if (treffer) return treffer[1];
  }
  return undefined;
}

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  const formular: Pruefschritt = {
    name: "newsformular",
    pruefe: async (page) => {
      await openCreateForm(page, cfg);
      erwarte((await readCategoryOptions(page, cfg)).length > 0, "Keine News-Kategorien erkannt");
      const { news, tabs } = SEL;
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
          ...SEL.typeBlocks,
        ],
        cfg.stepTimeoutMs,
      );
    },
  };
  const bearbeitung: Pruefschritt = {
    name: "bearbeitungsseite",
    pruefe: async (page) => {
      const newsId = await irgendeineNews(page, cfg);
      if (newsId === undefined) return { uebersprungen: "keine vorhandene News gefunden" };
      await page.goto(editUrl(cfg.iscBaseUrl, newsId), { waitUntil: "domcontentloaded" });
      const { tabs, media } = SEL;
      await vorhanden(page, [SEL.news.form, tabs.asset, media.disallowResize, media.firstAssetOnlyTeaser, media.uploadRibbonButton, media.dropzone], cfg.stepTimeoutMs);
    },
  };
  const urkunden = urkundenSchritte(cfg, async (page, qualiUid) => {
    await ladeUrkunde(page, cfg, qualiUid);
  });
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: nurLesend(["ladeUrkunde"]), schritte: [formular, bearbeitung, ...urkunden] });
}
