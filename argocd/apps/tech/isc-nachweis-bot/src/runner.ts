import type { Browser, BrowserContext, Page } from "playwright";
import type { Config, Modus } from "./config.js";
import {
  IscBotError,
  ensureGliederung,
  isPlaywrightTimeout,
  ladeSeminare,
  ladeZeilen,
  login,
  logoutQuietly,
  passtName,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
  type Seminar,
} from "./basis.js";
import { beurteile, type Anmeldung, type Urteil } from "./entscheidung.js";
import { hakeAb, ladeStand } from "./isc.js";
import { sperre } from "./schreibschutz.js";

export type Status = "geprueft" | "seminar_unbekannt" | "nicht_gefunden" | "mehrdeutig" | "fehler";
export type Ergebnis = { seminar: string; person: string; status: Status; voraussetzungen: Urteil[] };

export type NachweisResult = {
  ok: boolean;
  modus: Modus;
  ergebnisse: Ergebnis[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  durationMs: number;
};

export type NachweisApi = { pruefe(anmeldungen: Anmeldung[]): Promise<NachweisResult> };

const INAKTIV = /storn|abgesagt|abgemeldet|abgelehnt/i;

export class NachweisRunner {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
  ) {}

  async pruefe(anmeldungen: Anmeldung[]): Promise<NachweisResult> {
    const started = Date.now();
    const release = await this.lock.acquire();
    const state = { step: "start" };
    const ergebnisse: Ergebnis[] = [];
    const fertig = (rest: Partial<NachweisResult>): NachweisResult => ({
      ok: true,
      modus: this.cfg.modus,
      ergebnisse,
      durationMs: Date.now() - started,
      ...rest,
    });
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    try {
      browser = await this.launch();
      context = await browser.newContext({
        locale: "de-DE",
        timezoneId: "Europe/Berlin",
        viewport: { width: 1366, height: 900 },
        acceptDownloads: false,
        serviceWorkers: "block",
      });
      page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      await withDeadline(this.durchlauf(context, page, anmeldungen, ergebnisse, state), this.cfg.abfrageTimeoutMs);
      this.log.info("Prüfung abgeschlossen", { modus: this.cfg.modus, anmeldungen: ergebnisse.length });
      return fertig({});
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : isPlaywrightTimeout(error) ? "TIMEOUT" : "INTERNAL";
      const step = (error instanceof IscBotError ? error.step : undefined) ?? state.step;
      this.log.error("Prüfung fehlgeschlagen", { errorCode, step });
      return fertig({ ok: false, errorCode, step, error: this.meldung(error) });
    } finally {
      await context?.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
      await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      release();
    }
  }

  private meldung(error: unknown): string {
    return this.log.redact(error instanceof Error ? error.message.split("\n")[0]! : String(error));
  }

  private async durchlauf(
    context: BrowserContext,
    page: Page,
    anmeldungen: Anmeldung[],
    ergebnisse: Ergebnis[],
    state: { step: string },
  ): Promise<void> {
    state.step = "login";
    await login(page, this.cfg);
    state.step = "gliederung";
    await ensureGliederung(page, this.cfg);
    const freigegeben = new Set<string>();
    await sperre(context, this.log, freigegeben);

    state.step = "seminare";
    const jahre = [...new Set(anmeldungen.map((a) => Number(a.seminar.slice(0, 4))))];
    const seminare = await ladeSeminare(page, this.cfg, jahre);

    for (const anmeldung of anmeldungen) {
      const ergebnis: Ergebnis = {
        seminar: anmeldung.seminar,
        person: `${anmeldung.vorname} ${anmeldung.nachname}`,
        status: "fehler",
        voraussetzungen: [],
      };
      ergebnisse.push(ergebnis);
      try {
        state.step = "anmeldung";
        await this.bearbeite(page, anmeldung, seminare, freigegeben, ergebnis);
      } catch (error) {
        this.log.error("Anmeldung konnte nicht bearbeitet werden", { seminar: anmeldung.seminar, meldung: this.meldung(error) });
      } finally {
        freigegeben.clear();
      }
    }
  }

  private async bearbeite(
    page: Page,
    anmeldung: Anmeldung,
    seminare: Seminar[],
    freigegeben: Set<string>,
    ergebnis: Ergebnis,
  ): Promise<void> {
    const passend = seminare.filter((s) => s.nummer?.toLowerCase() === anmeldung.seminar.toLowerCase());
    if (passend.length !== 1) {
      ergebnis.status = "seminar_unbekannt";
      return;
    }
    const seminar = passend[0]!;
    const zeilen = (await ladeZeilen(page, this.cfg, seminar.id)).filter(
      (z) => !INAKTIV.test(z.status) && passtName(anmeldung, z.vorname, z.nachname),
    );
    if (zeilen.length !== 1) {
      ergebnis.status = zeilen.length === 0 ? "nicht_gefunden" : "mehrdeutig";
      return;
    }
    const { anmNr } = zeilen[0]!;
    const stand = await ladeStand(page, this.cfg, seminar.id, anmNr);
    ergebnis.voraussetzungen = [
      ...stand.offen.map((offen) => beurteile(offen, anmeldung, seminar.beginn, stand.geburtsdatum)),
      ...stand.abgelehnt.map((o): Urteil => ({ ...o, aktion: "von_hand", grund: "im ISC als nicht erfüllt vermerkt" })),
    ];
    ergebnis.status = "geprueft";
    const faellig = ergebnis.voraussetzungen.filter((v) => v.aktion === "wuerde_markieren");
    if (this.cfg.modus !== "active" || faellig.length === 0) return;

    freigegeben.add(anmNr);
    for (const urteil of faellig) {
      urteil.aktion = "fehlgeschlagen";
      if (await hakeAb(page, seminar.id, anmNr, urteil.id).catch(() => false)) urteil.aktion = "markiert";
    }
    const danach = await ladeStand(page, this.cfg, seminar.id, anmNr);
    for (const urteil of faellig.filter((u) => u.aktion === "markiert")) {
      if (!danach.erfuellt.includes(urteil.id)) urteil.aktion = "fehlgeschlagen";
    }
  }
}
