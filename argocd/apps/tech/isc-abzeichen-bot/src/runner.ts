import type { Page } from "playwright";
import type { Config } from "./config.js";
import { abnahmenAm, type AbnahmenQuery } from "./abfrage.js";
import { normalisiereDetails, type Details } from "./details.js";
import {
  anmelden,
  errorCodeOf,
  fehlerbericht,
  filtereUrkunden,
  imBrowser,
  ladeUrkunde,
  ladeUrkundenListe,
  launchChromium,
  screenshotWenn,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
  type Urkunde,
} from "./basis.js";

export type Abnahme = Urkunde & { details: Details | null; detailsFehler?: ErrorCode };

export { launchChromium };

export type AbnahmenResult =
  | { ok: true; datum: string; poNummern: string[]; gelesen: number; abnahmen: Abnahme[]; durationMs: number }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; screenshotBase64?: string; durationMs: number };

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
    const lauf = await imBrowser(
      {
        launch: this.launch,
        lock: this.lock,
        timeoutMs: this.cfg.laufTimeoutMs,
        stepTimeoutMs: this.cfg.stepTimeoutMs,
        screenshot: screenshotWenn(this.cfg.screenshotBeiFehler),
      },
      async (sitzung) => {
        await anmelden(sitzung, this.cfg);
        sitzung.step = "urkunden";
        const liste = await ladeUrkundenListe(sitzung.page, this.cfg, query.datum.slice(0, 4));
        const treffer = abnahmenAm(filtereUrkunden(liste, query.poNummern), query.datum);
        sitzung.step = "details";
        return { gelesen: liste.length, abnahmen: await this.mitDetails(sitzung.page, treffer) };
      },
    );
    const durationMs = Date.now() - started;
    if (!lauf.ok) {
      const bericht = fehlerbericht(lauf, this.log);
      this.log.error("Abnahmen konnten nicht gelesen werden", { step: bericht.step, errorCode: bericht.errorCode });
      return { ok: false, ...bericht, durationMs };
    }
    const { gelesen, abnahmen } = lauf.wert;
    this.log.info("Abnahmen gelesen", { datum: query.datum, gelesen, passend: abnahmen.length, durationMs });
    return { ok: true, datum: query.datum, poNummern: query.poNummern, gelesen, abnahmen, durationMs };
  }

  private async mitDetails(page: Page, urkunden: Urkunde[]): Promise<Abnahme[]> {
    const ergebnis: Abnahme[] = [];
    for (const urkunde of urkunden) {
      try {
        ergebnis.push({ ...urkunde, details: normalisiereDetails(await ladeUrkunde(page, this.cfg, Number(urkunde.uid))) });
      } catch (error) {
        this.log.error("Details konnten nicht gelesen werden", { errorCode: errorCodeOf(error) });
        ergebnis.push({ ...urkunde, details: null, detailsFehler: errorCodeOf(error) });
      }
    }
    return ergebnis;
  }
}
