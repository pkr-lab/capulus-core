import type { Page } from "playwright";
import type { Config, Mode } from "./config.js";
import {
  IscBotError,
  anmelden,
  captureScreenshot,
  fehlerbericht,
  filtereUrkunden,
  imBrowser,
  ladeUrkundenListe,
  launchChromium,
  logoutQuietly,
  screenshotWenn,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
  type Sitzung,
  type Urkunde,
  type UrkundenQuery,
} from "./basis.js";
import { resolveCategories, type CategoryOption } from "./categories.js";
import { overallTimeoutMs } from "./timeout.js";
import type { ParsedNews } from "./validation.js";
import { openCreateForm, readCategoryOptions, fillNewsForm } from "./isc/news-form.js";
import { saveDraft } from "./isc/save.js";
import { setMediaOptions, uploadImages, type UploadedImage } from "./isc/media.js";
import { findDuplicate } from "./isc/duplicates.js";
import { publishNews } from "./isc/publish.js";
import { SEL, editUrl } from "./isc/selectors.js";

export { launchChromium, type BrowserLauncher };

export type NewsResult = {
  ok: boolean;
  mode: Mode;
  dryRun: boolean;
  newsId?: number;
  editUrl?: string;
  status?: string;
  duplicate?: boolean;
  uploaded?: UploadedImage[];
  socialText?: string;
  durationMs: number;
  step?: string;
  errorCode?: ErrorCode;
  error?: string;
  details?: string[];
  screenshotBase64?: string;
};

export type CategoriesResult =
  | { ok: true; categories: CategoryOption[]; durationMs: number }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; screenshotBase64?: string; durationMs: number };

export type UrkundenResult =
  | { ok: true; jahr: string; poNummern: string[]; gelesen: number; urkunden: Urkunde[]; durationMs: number }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; screenshotBase64?: string; durationMs: number };

type RunState = { newsId: number | undefined };

type Outcome =
  | { kind: "duplicate"; newsId: number }
  | { kind: "dry-run"; screenshotBase64: string | undefined }
  | { kind: "saved"; newsId: number; uploaded: UploadedImage[]; socialText: string | undefined };

export class IscNewsRunner {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
  ) {}

  async createNews(news: ParsedNews): Promise<NewsResult> {
    const started = Date.now();
    const state: RunState = { newsId: undefined };
    const lauf = await imBrowser(
      { ...this.optionen(overallTimeoutMs(news.images.length, this.cfg.uploadSettleMs)), screenshot: "ganz" },
      (sitzung) => this.runCreate(sitzung, news, state),
    );
    if (lauf.ok) return this.success(lauf.wert, news, started);
    const bericht = fehlerbericht(lauf, this.log);
    const newsId = (lauf.fehler instanceof IscBotError ? lauf.fehler.newsId : undefined) ?? state.newsId;
    const durationMs = Date.now() - started;
    this.log.error("Lauf fehlgeschlagen", { errorCode: bericht.errorCode, step: bericht.step, newsId, durationMs, mode: news.mode });
    return {
      ok: false,
      mode: news.mode,
      dryRun: news.dryRun,
      ...(newsId !== undefined ? { newsId, editUrl: editUrl(this.cfg.iscBaseUrl, newsId) } : {}),
      ...bericht,
      durationMs,
    };
  }

  async listCategories(): Promise<CategoriesResult> {
    const started = Date.now();
    const lauf = await imBrowser(this.optionen(overallTimeoutMs(0, this.cfg.uploadSettleMs)), async (sitzung) => {
      await anmelden(sitzung, this.cfg);
      sitzung.step = "form";
      await openCreateForm(sitzung.page, this.cfg);
      return readCategoryOptions(sitzung.page, this.cfg);
    });
    if (lauf.ok) return { ok: true, categories: lauf.wert, durationMs: Date.now() - started };
    const bericht = fehlerbericht(lauf, this.log);
    this.log.error("Kategorien konnten nicht gelesen werden", { step: bericht.step, errorCode: bericht.errorCode });
    return { ok: false, ...bericht, durationMs: Date.now() - started };
  }

  async listUrkunden(query: UrkundenQuery): Promise<UrkundenResult> {
    const started = Date.now();
    const lauf = await imBrowser(this.optionen(overallTimeoutMs(0, this.cfg.uploadSettleMs)), async (sitzung) => {
      await anmelden(sitzung, this.cfg);
      sitzung.step = "urkunden";
      return ladeUrkundenListe(sitzung.page, this.cfg, query.jahr);
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) {
      const bericht = fehlerbericht(lauf, this.log);
      this.log.error("Urkunden konnten nicht gelesen werden", { step: bericht.step, errorCode: bericht.errorCode });
      return { ok: false, ...bericht, durationMs };
    }
    const urkunden = filtereUrkunden(lauf.wert, query.poNummern);
    this.log.info("Urkunden gelesen", { jahr: query.jahr, gelesen: lauf.wert.length, passend: urkunden.length, durationMs });
    return { ok: true, jahr: query.jahr, poNummern: query.poNummern, gelesen: lauf.wert.length, urkunden, durationMs };
  }

  private optionen(timeoutMs: number) {
    return {
      launch: this.launch,
      lock: this.lock,
      timeoutMs,
      stepTimeoutMs: this.cfg.stepTimeoutMs,
      screenshot: screenshotWenn(this.cfg.screenshotBeiFehler),
    };
  }

  private async runCreate(sitzung: Sitzung, news: ParsedNews, state: RunState): Promise<Outcome> {
    const cfg = this.cfg;
    const page = sitzung.page;

    await anmelden(sitzung, cfg);

    if (!news.force) {
      sitzung.step = "duplicate";
      const existing = await findDuplicate(page, cfg, news.title);
      if (existing !== undefined) {
        await logoutQuietly(page);
        return { kind: "duplicate", newsId: existing };
      }
    }

    sitzung.step = "form";
    await openCreateForm(page, cfg);
    const categoryValues = resolveCategories(news.categories, await readCategoryOptions(page, cfg));
    await fillNewsForm(page, news, categoryValues, cfg);

    if (news.dryRun) {
      sitzung.step = "dry-run";
      const screenshotBase64 = await captureScreenshot(page);
      await logoutQuietly(page);
      return { kind: "dry-run", screenshotBase64 };
    }

    sitzung.step = "save";
    const newsId = await saveDraft(page, cfg);
    state.newsId = newsId;

    let uploaded: UploadedImage[] = [];
    if (news.images.length > 0) {
      sitzung.step = "media";
      await page.locator(SEL.tabs.asset).first().click({ timeout: cfg.stepTimeoutMs });
      if (await setMediaOptions(page, news, cfg)) {
        sitzung.step = "save-media-options";
        await saveDraft(page, cfg, "save-media-options");
        await page.locator(SEL.tabs.asset).first().click({ timeout: cfg.stepTimeoutMs });
      }
      sitzung.step = "upload";
      uploaded = await uploadImages(page, cfg, newsId, news.images, "upload");
    }

    let socialText: string | undefined;
    if (news.mode === "publish") {
      sitzung.step = "publish";
      socialText = await publishNews(page, cfg, [news.title, news.subtitle]);
    }

    sitzung.step = "logout";
    await logoutQuietly(page);
    return { kind: "saved", newsId, uploaded, socialText };
  }

  private success(outcome: Outcome, news: ParsedNews, started: number): NewsResult {
    const durationMs = Date.now() - started;
    if (outcome.kind === "duplicate") {
      this.log.info("Duplikat erkannt, nichts angelegt", { newsId: outcome.newsId, durationMs });
      return { ok: true, mode: news.mode, dryRun: false, duplicate: true, newsId: outcome.newsId, editUrl: editUrl(this.cfg.iscBaseUrl, outcome.newsId), durationMs };
    }
    if (outcome.kind === "dry-run") {
      this.log.info("Dry-Run abgeschlossen, nichts gespeichert", { images: news.images.length, durationMs });
      return { ok: true, mode: news.mode, dryRun: true, ...(outcome.screenshotBase64 ? { screenshotBase64: outcome.screenshotBase64 } : {}), durationMs };
    }
    this.log.info("News angelegt", {
      newsId: outcome.newsId,
      mode: news.mode,
      images: news.images.length,
      uploaded: outcome.uploaded.length,
      durationMs,
    });
    return {
      ok: true,
      mode: news.mode,
      dryRun: false,
      newsId: outcome.newsId,
      editUrl: editUrl(this.cfg.iscBaseUrl, outcome.newsId),
      status: news.mode === "publish" ? "veroeffentlicht" : "gesperrt",
      uploaded: outcome.uploaded,
      ...(outcome.socialText !== undefined ? { socialText: outcome.socialText } : {}),
      durationMs,
    };
  }
}
