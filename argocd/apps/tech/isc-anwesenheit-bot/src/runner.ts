import type { Browser } from "playwright";
import type { Config } from "./config.js";
import type { AnwesenheitenQuery } from "./abfrage.js";
import { auswerten, normalisierePersonen, type Ergebnis } from "./auswertung.js";
import { ladeTrainingsdaten } from "./training.js";
import {
  IscBotError,
  RunLock,
  ensureGliederung,
  login,
  logoutQuietly,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
} from "./basis.js";
import { tageZurueck } from "./abfrage.js";

export { launchChromium } from "./basis.js";

export type AnwesenheitenResult =
  | {
      ok: true;
      von: string;
      bis: string;
      tage: number;
      gelesen: { personen: number; gruppen: number; tabellenzeilen: number };
      ergebnisse: Ergebnis[];
      durationMs: number;
    }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; durationMs: number };

export type AnwesenheitApi = {
  anwesenheiten(query: AnwesenheitenQuery): Promise<AnwesenheitenResult>;
};

export class AnwesenheitRunner implements AnwesenheitApi {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
  ) {}

  async anwesenheiten(query: AnwesenheitenQuery): Promise<AnwesenheitenResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    let step = "start";
    let browser: Browser | undefined;
    try {
      browser = await this.launch();
      const context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const daten = await withDeadline(
        (async () => {
          step = "login";
          await login(page, this.cfg);
          step = "gliederung";
          await ensureGliederung(page, this.cfg);
          step = "training";
          return ladeTrainingsdaten(page, this.cfg);
        })(),
        this.cfg.laufTimeoutMs,
      );
      await logoutQuietly(page);
      const personen = normalisierePersonen(daten.teilnehmer);
      const ergebnisse = auswerten(personen, daten.gruppen, query);
      const durationMs = Date.now() - started;
      if (daten.tabellenzeilen !== personen.length) {
        this.log.warn("Tabelle und Teilnehmerliste weichen ab", { tabellenzeilen: daten.tabellenzeilen, personen: personen.length });
      }
      this.log.info("Anwesenheiten gelesen", { personen: personen.length, gruppen: daten.gruppen.length, ids: query.managerIds.length, durationMs });
      return {
        ok: true,
        von: tageZurueck(query.heute, query.tage),
        bis: query.heute,
        tage: query.tage,
        gelesen: { personen: personen.length, gruppen: daten.gruppen.length, tabellenzeilen: daten.tabellenzeilen },
        ergebnisse,
        durationMs,
      };
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : "INTERNAL";
      this.log.error("Anwesenheiten konnten nicht gelesen werden", { step, errorCode });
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
}
