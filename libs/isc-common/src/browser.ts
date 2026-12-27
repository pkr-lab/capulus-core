import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import { IscBotError, errorCodeOf, type ErrorCode } from "./errors.js";
import { logoutQuietly } from "./isc/helpers.js";
import { ensureGliederung, login, type IscSessionConfig } from "./isc/session.js";
import type { Logger } from "./logger.js";
import type { RunLock } from "./mutex.js";

export type BrowserLauncher = () => Promise<Browser>;

export const launchChromium: BrowserLauncher = () =>
  chromium.launch({ headless: true, chromiumSandbox: false, args: ["--disable-dev-shm-usage"] });

export const CONTEXT_OPTIONS = {
  locale: "de-DE",
  timezoneId: "Europe/Berlin",
  viewport: { width: 1366, height: 900 },
  acceptDownloads: false,
} as const;

export const OHNE_SERVICEWORKER = { serviceWorkers: "block" } as const;

const SCHLIESSEN_TIMEOUT_MS = 10_000;

const PERSOENLICHE_FELDER = "input, textarea, select, table tbody, [contenteditable]";

export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IscBotError("TIMEOUT", `Gesamt-Timeout von ${ms} ms überschritten`)), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

export async function captureScreenshot(page: Page | undefined, schwaerzen = false): Promise<string | undefined> {
  if (!page || page.isClosed()) return undefined;
  try {
    const mask = schwaerzen ? [page.locator(PERSOENLICHE_FELDER)] : [];
    return (await page.screenshot({ type: "png", timeout: 5000, mask })).toString("base64");
  } catch {
    return undefined;
  }
}

export type Sitzung = {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  step: string;
};

export type Lauf<T> = { ok: true; wert: T } | { ok: false; fehler: unknown; step: string; screenshotBase64?: string };

export type LaufOptionen = {
  launch: BrowserLauncher;
  lock: RunLock;
  timeoutMs: number;
  stepTimeoutMs: number;
  screenshot?: "ganz" | "geschwaerzt" | undefined;
  kontext?: BrowserContextOptions;
  abmelden?: (sitzung: Sitzung) => Promise<unknown>;
};

export function screenshotWenn(aktiv: boolean | undefined): "geschwaerzt" | undefined {
  return aktiv ? "geschwaerzt" : undefined;
}

export async function imBrowser<T>(optionen: LaufOptionen, arbeit: (sitzung: Sitzung) => Promise<T>): Promise<Lauf<T>> {
  const release = await optionen.lock.acquire();
  let browser: Browser | undefined;
  let sitzung: Sitzung | undefined;
  try {
    browser = await optionen.launch();
    const context = await browser.newContext({ ...CONTEXT_OPTIONS, ...optionen.kontext });
    const page = await context.newPage();
    page.setDefaultTimeout(optionen.stepTimeoutMs);
    sitzung = { browser, context, page, step: "start" };
    return { ok: true, wert: await withDeadline(arbeit(sitzung), optionen.timeoutMs) };
  } catch (fehler) {
    const screenshotBase64 = optionen.screenshot ? await captureScreenshot(sitzung?.page, optionen.screenshot === "geschwaerzt") : undefined;
    const step = (fehler instanceof IscBotError ? fehler.step : undefined) ?? sitzung?.step ?? "start";
    return { ok: false, fehler, step, ...(screenshotBase64 ? { screenshotBase64 } : {}) };
  } finally {
    if (sitzung) {
      await sitzung.context.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
      if (optionen.abmelden) await optionen.abmelden(sitzung).catch(() => undefined);
      else await withDeadline(logoutQuietly(sitzung.page), 5000).catch(() => undefined);
      await withDeadline(sitzung.context.close(), SCHLIESSEN_TIMEOUT_MS).catch(() => undefined);
    }
    if (browser) await withDeadline(browser.close(), SCHLIESSEN_TIMEOUT_MS).catch(() => undefined);
    release();
  }
}

export async function anmelden(sitzung: Sitzung, cfg: IscSessionConfig): Promise<void> {
  sitzung.step = "login";
  await login(sitzung.page, cfg);
  sitzung.step = "gliederung";
  await ensureGliederung(sitzung.page, cfg);
}

export function meldung(error: unknown, log: Logger): string {
  return log.redact(error instanceof Error ? error.message.split("\n")[0]! : String(error));
}

export type Fehlerbericht = {
  errorCode: ErrorCode;
  step: string;
  error: string;
  details?: string[];
  screenshotBase64?: string;
};

export function fehlerbericht(lauf: { fehler: unknown; step: string; screenshotBase64?: string }, log: Logger): Fehlerbericht {
  const details = lauf.fehler instanceof IscBotError ? lauf.fehler.details : [];
  return {
    errorCode: errorCodeOf(lauf.fehler),
    step: lauf.step,
    error: meldung(lauf.fehler, log),
    ...(details.length > 0 ? { details } : {}),
    ...(lauf.screenshotBase64 ? { screenshotBase64: lauf.screenshotBase64 } : {}),
  };
}

export async function sperreAnfragen(context: BrowserContext, log: Logger, erlaubt: (methode: string, url: string, body: string | null) => boolean): Promise<() => number> {
  let blockiert = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (erlaubt(request.method(), request.url(), request.postData())) return route.continue();
    blockiert += 1;
    log.info("Zugriff blockiert", { method: request.method(), path: new URL(request.url()).pathname });
    return route.abort("blockedbyclient");
  });
  return () => blockiert;
}
