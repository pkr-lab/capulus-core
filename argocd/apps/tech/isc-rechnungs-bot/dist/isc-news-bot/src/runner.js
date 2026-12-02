import { chromium } from "playwright";
import { IscBotError } from "./errors.js";
import { resolveCategories } from "./categories.js";
import { overallTimeoutMs } from "./timeout.js";
import { login, ensureGliederung } from "./isc/session.js";
import { openCreateForm, readCategoryOptions, fillNewsForm } from "./isc/news-form.js";
import { saveDraft } from "./isc/save.js";
import { setMediaOptions, uploadImages } from "./isc/media.js";
import { findDuplicate } from "./isc/duplicates.js";
import { publishNews } from "./isc/publish.js";
import { SEL, editUrl } from "./isc/selectors.js";
import { isPlaywrightTimeout, logoutQuietly } from "./isc/helpers.js";
import { ladeUrkundenListe } from "./isc/urkunden.js";
import { filtereUrkunden } from "./urkunden.js";
export const launchChromium = () => chromium.launch({ headless: true, chromiumSandbox: false, args: ["--disable-dev-shm-usage"] });
export function withDeadline(work, ms) {
    let timer;
    const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new IscBotError("TIMEOUT", `Gesamt-Timeout von ${ms} ms überschritten`)), ms);
    });
    return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}
async function captureScreenshot(page) {
    if (!page || page.isClosed())
        return undefined;
    try {
        const buffer = await page.screenshot({ type: "png", timeout: 5000 });
        return buffer.toString("base64");
    }
    catch {
        return undefined;
    }
}
function errorCodeOf(error) {
    if (error instanceof IscBotError)
        return error.code;
    if (isPlaywrightTimeout(error))
        return "TIMEOUT";
    return "INTERNAL";
}
export class IscNewsRunner {
    cfg;
    launch;
    lock;
    log;
    constructor(cfg, launch, lock, log) {
        this.cfg = cfg;
        this.launch = launch;
        this.lock = lock;
        this.log = log;
    }
    async createNews(news) {
        const started = Date.now();
        const releaseLock = await this.lock.acquire();
        const state = { step: "start", newsId: undefined };
        let browser;
        let context;
        let page;
        try {
            browser = await this.launch();
            context = await browser.newContext({
                locale: "de-DE",
                timezoneId: "Europe/Berlin",
                viewport: { width: 1366, height: 900 },
                acceptDownloads: false,
            });
            page = await context.newPage();
            page.setDefaultTimeout(this.cfg.stepTimeoutMs);
            const deadlineMs = overallTimeoutMs(news.images.length, this.cfg.uploadSettleMs);
            const outcome = await withDeadline(this.runCreate(page, news, state), deadlineMs);
            return this.success(outcome, news, started);
        }
        catch (error) {
            const screenshotBase64 = await captureScreenshot(page);
            return this.failure(error, state, news, started, screenshotBase64);
        }
        finally {
            await this.cleanup(page, context, browser);
            releaseLock();
        }
    }
    async listCategories() {
        const started = Date.now();
        const releaseLock = await this.lock.acquire();
        const state = { step: "start", newsId: undefined };
        let browser;
        let context;
        let page;
        try {
            browser = await this.launch();
            context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
            page = await context.newPage();
            page.setDefaultTimeout(this.cfg.stepTimeoutMs);
            const categories = await withDeadline((async () => {
                state.step = "login";
                await login(page, this.cfg);
                state.step = "gliederung";
                await ensureGliederung(page, this.cfg);
                state.step = "form";
                await openCreateForm(page, this.cfg);
                return readCategoryOptions(page, this.cfg);
            })(), overallTimeoutMs(0, this.cfg.uploadSettleMs));
            await logoutQuietly(page);
            return { ok: true, categories, durationMs: Date.now() - started };
        }
        catch (error) {
            this.log.error("Kategorien konnten nicht gelesen werden", { step: state.step, errorCode: errorCodeOf(error) });
            return {
                ok: false,
                errorCode: errorCodeOf(error),
                error: this.log.redact(error instanceof Error ? error.message : String(error)),
                step: error.step ?? state.step,
                durationMs: Date.now() - started,
            };
        }
        finally {
            await this.cleanup(page, context, browser);
            releaseLock();
        }
    }
    async listUrkunden(query) {
        const started = Date.now();
        const releaseLock = await this.lock.acquire();
        const state = { step: "start", newsId: undefined };
        let browser;
        let context;
        let page;
        try {
            browser = await this.launch();
            context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
            page = await context.newPage();
            page.setDefaultTimeout(this.cfg.stepTimeoutMs);
            const liste = await withDeadline((async () => {
                state.step = "login";
                await login(page, this.cfg);
                state.step = "gliederung";
                await ensureGliederung(page, this.cfg);
                state.step = "urkunden";
                return ladeUrkundenListe(page, this.cfg, query.jahr);
            })(), overallTimeoutMs(0, this.cfg.uploadSettleMs));
            await logoutQuietly(page);
            const urkunden = filtereUrkunden(liste, query.poNummern);
            const durationMs = Date.now() - started;
            this.log.info("Urkunden gelesen", { jahr: query.jahr, gelesen: liste.length, passend: urkunden.length, durationMs });
            return { ok: true, jahr: query.jahr, poNummern: query.poNummern, gelesen: liste.length, urkunden, durationMs };
        }
        catch (error) {
            this.log.error("Urkunden konnten nicht gelesen werden", { step: state.step, errorCode: errorCodeOf(error) });
            return {
                ok: false,
                errorCode: errorCodeOf(error),
                error: this.log.redact(error instanceof Error ? error.message : String(error)),
                step: error.step ?? state.step,
                durationMs: Date.now() - started,
            };
        }
        finally {
            await this.cleanup(page, context, browser);
            releaseLock();
        }
    }
    async runCreate(page, news, state) {
        const cfg = this.cfg;
        state.step = "login";
        await login(page, cfg);
        state.step = "gliederung";
        await ensureGliederung(page, cfg);
        if (!news.force) {
            state.step = "duplicate";
            const existing = await findDuplicate(page, cfg, news.title);
            if (existing !== undefined) {
                await logoutQuietly(page);
                return { kind: "duplicate", newsId: existing };
            }
        }
        state.step = "form";
        await openCreateForm(page, cfg);
        const categoryValues = resolveCategories(news.categories, await readCategoryOptions(page, cfg));
        await fillNewsForm(page, news, categoryValues, cfg);
        if (news.dryRun) {
            state.step = "dry-run";
            const screenshotBase64 = await captureScreenshot(page);
            await logoutQuietly(page);
            return { kind: "dry-run", screenshotBase64 };
        }
        state.step = "save";
        const newsId = await saveDraft(page, cfg);
        state.newsId = newsId;
        let uploaded = [];
        if (news.images.length > 0) {
            state.step = "media";
            await page.locator(SEL.tabs.asset).first().click({ timeout: cfg.stepTimeoutMs });
            if (await setMediaOptions(page, news, cfg)) {
                state.step = "save-media-options";
                await saveDraft(page, cfg, "save-media-options");
                await page.locator(SEL.tabs.asset).first().click({ timeout: cfg.stepTimeoutMs });
            }
            state.step = "upload";
            uploaded = await uploadImages(page, cfg, newsId, news.images, "upload");
        }
        let socialText;
        if (news.mode === "publish") {
            state.step = "publish";
            socialText = await publishNews(page, cfg);
        }
        state.step = "logout";
        await logoutQuietly(page);
        return { kind: "saved", newsId, uploaded, socialText };
    }
    success(outcome, news, started) {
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
    failure(error, state, news, started, screenshotBase64) {
        const durationMs = Date.now() - started;
        const code = errorCodeOf(error);
        const iscError = error instanceof IscBotError ? error : undefined;
        const newsId = iscError?.newsId ?? state.newsId;
        const step = iscError?.step ?? state.step;
        const message = this.log.redact(error instanceof Error ? error.message : String(error));
        this.log.error("Lauf fehlgeschlagen", { errorCode: code, step, newsId, durationMs, mode: news.mode });
        return {
            ok: false,
            mode: news.mode,
            dryRun: news.dryRun,
            ...(newsId !== undefined ? { newsId, editUrl: editUrl(this.cfg.iscBaseUrl, newsId) } : {}),
            errorCode: code,
            step,
            error: message,
            ...(iscError && iscError.details.length > 0 ? { details: iscError.details } : {}),
            ...(screenshotBase64 ? { screenshotBase64 } : {}),
            durationMs,
        };
    }
    async cleanup(page, context, browser) {
        await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
        await context?.close().catch(() => undefined);
        await browser?.close().catch(() => undefined);
    }
}
