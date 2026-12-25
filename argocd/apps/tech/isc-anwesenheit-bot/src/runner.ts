import type { Browser, Page } from "playwright";
import type { Config } from "./config.js";
import type { AnwesenheitenQuery, EmailsQuery } from "./abfrage.js";
import { auswerten, normalisierePersonen, type Ergebnis } from "./auswertung.js";
import { ladeTrainingsdaten } from "./training.js";
import { ladeEmails } from "./kontakt.js";
import { ladeSeminarListe, ladeTerminDaten } from "./seminare.js";
import {
  summen,
  training,
  waehleSeminare,
  werteSeminarAus,
  zeitraum,
  type AusbildungQuery,
  type Seminar,
  type Training,
} from "./ausbildung.js";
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

export type Kontakt = { personUid: number; emails: string[]; emailFehler?: boolean };

export type EmailsResult =
  | { ok: true; kontakte: Kontakt[]; durationMs: number }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; durationMs: number };

export type AusbildungResult =
  | {
      ok: true;
      jahr: number;
      von: string;
      bis: string;
      training: Training;
      seminare: Seminar[];
      summe: ReturnType<typeof summen>;
      durationMs: number;
    }
  | { ok: false; errorCode: ErrorCode; error: string; step?: string; durationMs: number };

export type AnwesenheitApi = {
  ausbildungsstunden(query: AusbildungQuery): Promise<AusbildungResult>;
  anwesenheiten(query: AnwesenheitenQuery): Promise<AnwesenheitenResult>;
  emails(query: EmailsQuery): Promise<EmailsResult>;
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
      if (daten.hinweise.length > 0) {
        this.log.warn("Ansicht der Teilnehmerliste nicht vollständig hergestellt", { hinweise: daten.hinweise });
      }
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

  async ausbildungsstunden(query: AusbildungQuery): Promise<AusbildungResult> {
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
          const { gruppen } = await ladeTrainingsdaten(page, this.cfg);
          step = "seminare";
          const liste = await ladeSeminarListe(page, this.cfg, [query.jahr - 1, query.jahr]);
          step = "termine";
          const seminare: Seminar[] = [];
          for (const eintrag of waehleSeminare(liste, query)) {
            const seminar = werteSeminarAus(eintrag, await ladeTerminDaten(page, this.cfg, eintrag.id), query);
            if (seminar) seminare.push(seminar);
          }
          return { gruppen, seminare };
        })(),
        this.cfg.laufTimeoutMs,
      );
      await logoutQuietly(page);
      const trainingsteil = training(daten.gruppen, query);
      const summe = summen(trainingsteil, daten.seminare);
      const durationMs = Date.now() - started;
      this.log.info("Ausbildungsstunden gelesen", { jahr: query.jahr, seminare: summe.seminare, ohneStunden: summe.ohneStunden, durationMs });
      return { ok: true, jahr: query.jahr, ...zeitraum(query), training: trainingsteil, seminare: daten.seminare, summe, durationMs };
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : "INTERNAL";
      this.log.error("Ausbildungsstunden konnten nicht gelesen werden", { step, errorCode });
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

  async emails(query: EmailsQuery): Promise<EmailsResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    let step = "start";
    let browser: Browser | undefined;
    try {
      browser = await this.launch();
      const context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const kontakte = await withDeadline(
        (async () => {
          step = "login";
          await login(page, this.cfg);
          step = "gliederung";
          await ensureGliederung(page, this.cfg);
          step = "kontakt";
          return this.leseKontakte(page, query.personUids);
        })(),
        this.cfg.laufTimeoutMs,
      );
      await logoutQuietly(page);
      const durationMs = Date.now() - started;
      this.log.info("Kontakte gelesen", { personen: kontakte.length, ohneEmail: kontakte.filter((k) => k.emails.length === 0).length, durationMs });
      return { ok: true, kontakte, durationMs };
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : "INTERNAL";
      this.log.error("E-Mail-Adressen konnten nicht gelesen werden", { step, errorCode });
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

  private async leseKontakte(page: Page, personUids: readonly number[]): Promise<Kontakt[]> {
    const kontakte: Kontakt[] = [];
    for (const personUid of personUids) {
      try {
        kontakte.push({ personUid, emails: await ladeEmails(page, this.cfg, personUid) });
      } catch (error) {
        this.log.warn("Kontakt der Person nicht lesbar", { errorName: error instanceof Error ? error.name : "unbekannt" });
        kontakte.push({ personUid, emails: [], emailFehler: true });
      }
    }
    return kontakte;
  }
}
