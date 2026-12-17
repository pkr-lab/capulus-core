import type { Browser } from "playwright";
import type { Config } from "./config.js";
import { abnahmenAm, type AbnahmenQuery } from "./abfrage.js";
import { normalisiereDetails, type Details } from "./details.js";
import {
  IscBotError,
  RunLock,
  ensureGliederung,
  filtereUrkunden,
  ladeUrkunde,
  ladeUrkundenListe,
  login,
  logoutQuietly,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type Urkunde,
} from "./basis.js";
import type { Page } from "playwright";

export type Abnahme = Urkunde & { details: Details | null };

export { launchChromium } from "./basis.js";

export type AbnahmenResult =
  | { ok: true; datum: string; poNummern: string[]; gelesen: number; abnahmen: Abnahme[]; durationMs: number }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; durationMs: number };

export type AbzeichenApi = {
  abnahmen(query: AbnahmenQuery): Promise<AbnahmenResult>;
};

export class AbzeichenRunner implements AbzeichenApi {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
  ) {}

  async abnahmen(query: AbnahmenQuery): Promise<AbnahmenResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    let step = "start";
    let browser: Browser | undefined;
    try {
      browser = await this.launch();
      const context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const { gelesen, abnahmen } = await withDeadline(
        (async () => {
          step = "login";
          await login(page, this.cfg);
          step = "gliederung";
          await ensureGliederung(page, this.cfg);
          step = "urkunden";
          const liste = await ladeUrkundenListe(page, this.cfg, query.datum.slice(0, 4));
          const treffer = abnahmenAm(filtereUrkunden(liste, query.poNummern), query.datum);
          step = "details";
          return { gelesen: liste.length, abnahmen: await this.mitDetails(page, treffer) };
        })(),
        this.cfg.laufTimeoutMs,
      );
      await logoutQuietly(page);
      const durationMs = Date.now() - started;
      this.log.info("Abnahmen gelesen", { datum: query.datum, gelesen, passend: abnahmen.length, durationMs });
      return { ok: true, datum: query.datum, poNummern: query.poNummern, gelesen, abnahmen, durationMs };
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : "INTERNAL";
      this.log.error("Abnahmen konnten nicht gelesen werden", { step, errorCode });
      return {
        ok: false,
        errorCode,
        error: this.log.redact(error instanceof Error ? error.message : String(error)),
        step: (error instanceof IscBotError ? error.step : undefined) ?? step,
        durationMs: Date.now() - started,
      };
    } finally {
      await browser?.close().catch(() => undefined);
      releaseLock();
    }
  }

  private async mitDetails(page: Page, urkunden: Urkunde[]): Promise<Abnahme[]> {
    const ergebnis: Abnahme[] = [];
    for (const urkunde of urkunden) {
      let details: Details | null = null;
      try {
        details = normalisiereDetails(await ladeUrkunde(page, this.cfg, Number(urkunde.uid)));
      } catch (error) {
        this.log.error("Details konnten nicht gelesen werden", { errorCode: error instanceof IscBotError ? error.code : "INTERNAL" });
      }
      ergebnis.push({ ...urkunde, details });
    }
    return ergebnis;
  }
}
