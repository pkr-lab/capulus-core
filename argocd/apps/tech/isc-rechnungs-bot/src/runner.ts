import type { Browser, BrowserContext, Page } from "playwright";
import type { Config } from "./config.js";
import {
  IscBotError,
  ensureGliederung,
  isPlaywrightTimeout,
  launchChromium,
  login,
  logoutQuietly,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
} from "./basis.js";
import { jetztBerlin, tagAlsText, type Jetzt } from "./datum.js";
import { alterStatus, anzeigeName, brauchtGebuehr, entscheide, istNachruecker, type AktionArt, type Teilnehmer } from "./domain.js";
import { ladeHatGebuehr, ladeSeminarListe, ladeSeminarStand } from "./isc/lesen.js";
import { sperreSchreibzugriffe } from "./nurlesen.js";
import { fenster, jahreIm, waehleSeminare, type SeminarListenEintrag } from "./seminare.js";
import type { ParsedLauf } from "./validation.js";

export { launchChromium, type BrowserLauncher };

export type Ergebnis = "geplant" | "uebersprungen" | "manuell" | "fehler";

export type AktionBericht = {
  anmNr: string;
  teilnehmer: string;
  aktion: AktionArt;
  ergebnis: Ergebnis;
  alterStatus: string;
  neuerStatus?: string;
  zahlungsziel?: number;
  nachruecker: boolean;
  grund: string;
  errorCode?: ErrorCode;
  fehler?: string;
};

export type SeminarBericht = {
  seminarId: string;
  titel: string;
  beginn: string;
  meldeschlussVorbei?: boolean;
  zahlungszielSeminar?: number;
  kostenfrei?: boolean;
  aktionen: AktionBericht[];
  errorCode?: ErrorCode;
  error?: string;
};

export type LaufResult = {
  ok: boolean;
  nurLesen: true;
  stichtag: string;
  von?: string;
  bis?: string;
  seminare: SeminarBericht[];
  ohneAnmeldungen?: number;
  zaehler?: Record<Ergebnis, number>;
  blockierteZugriffe?: number;
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type RechnungsApi = {
  lauf(request: ParsedLauf): Promise<LaufResult>;
};

function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof IscBotError) return error.code;
  if (isPlaywrightTimeout(error)) return "TIMEOUT";
  return "INTERNAL";
}

function stempel(jetzt: Jetzt): string {
  const stunden = Math.floor((jetzt.minuten % 1440) / 60);
  const minuten = Math.floor(jetzt.minuten % 60);
  return `${tagAlsText(jetzt.tag)} ${String(stunden).padStart(2, "0")}:${String(minuten).padStart(2, "0")}`;
}

export class RechnungsRunner {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async lauf(request: ParsedLauf): Promise<LaufResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    const state = { step: "start" };
    const jetzt = request.stichtag ?? jetztBerlin(this.now());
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
      return await withDeadline(this.durchlauf(context, page, jetzt, state, started), this.cfg.laufTimeoutMs);
    } catch (error) {
      return this.fehlschlag(error, state.step, jetzt, started);
    } finally {
      await context?.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
      await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      releaseLock();
    }
  }

  private async durchlauf(context: BrowserContext, page: Page, jetzt: Jetzt, state: { step: string }, started: number): Promise<LaufResult> {
    state.step = "login";
    await login(page, this.cfg);
    state.step = "gliederung";
    await ensureGliederung(page, this.cfg);
    const blockiert = await sperreSchreibzugriffe(context, this.log);

    state.step = "seminare";
    const zeitraum = fenster(jetzt.tag, this.cfg.vorlaufTage, this.cfg.horizontTage);
    const gewaehlt = waehleSeminare(await ladeSeminarListe(page, this.cfg, jahreIm(zeitraum)), zeitraum);
    const mitAnmeldungen = gewaehlt.filter((eintrag) => eintrag.anmeldungen > 0);

    state.step = "seminar";
    const seminare: SeminarBericht[] = [];
    for (const eintrag of mitAnmeldungen) seminare.push(await this.pruefeSeminar(page, eintrag, jetzt));

    const zaehler: Record<Ergebnis, number> = { geplant: 0, uebersprungen: 0, manuell: 0, fehler: 0 };
    for (const seminar of seminare) {
      if (seminar.errorCode) zaehler.fehler += 1;
      for (const bericht of seminar.aktionen) zaehler[bericht.ergebnis] += 1;
    }
    const durationMs = Date.now() - started;
    this.log.info("Lauf abgeschlossen", { seminare: seminare.length, ...zaehler, durationMs });
    return {
      ok: true,
      nurLesen: true,
      stichtag: stempel(jetzt),
      von: tagAlsText(zeitraum.von),
      bis: tagAlsText(zeitraum.bis),
      seminare,
      ohneAnmeldungen: gewaehlt.length - mitAnmeldungen.length,
      zaehler,
      blockierteZugriffe: blockiert(),
      durationMs,
    };
  }

  private async pruefeSeminar(page: Page, eintrag: SeminarListenEintrag, jetzt: Jetzt): Promise<SeminarBericht> {
    const kopf = { seminarId: eintrag.id, titel: eintrag.titel, beginn: eintrag.beginn.split("-").reverse().join(".") };
    try {
      const { seminar, teilnehmer, kostenfrei } = await ladeSeminarStand(page, this.cfg, eintrag.id);
      const bericht: SeminarBericht = {
        ...kopf,
        meldeschlussVorbei: istNachruecker(seminar, jetzt),
        zahlungszielSeminar: seminar.zahlungsziel,
        kostenfrei,
        aktionen: [],
      };
      if (kostenfrei) return bericht;
      for (const person of teilnehmer) {
        try {
          const hatGebuehr = brauchtGebuehr(person) ? await ladeHatGebuehr(page, this.cfg, eintrag.id, person.anmNr) : undefined;
          const plan = entscheide({ seminar, teilnehmer: person, hatGebuehr, jetzt, regeln: this.cfg });
          const ergebnis: Ergebnis = plan.aktion === "keine" ? "uebersprungen" : plan.aktion === "manuell" ? "manuell" : "geplant";
          bericht.aktionen.push({ ...this.stammdaten(person), ergebnis, ...plan });
          this.log.info("Aktion", { seminarId: eintrag.id, anmNr: person.anmNr, aktion: plan.aktion, ergebnis, zahlungsziel: plan.zahlungsziel ?? null });
        } catch (error) {
          bericht.aktionen.push({
            ...this.stammdaten(person),
            aktion: "keine",
            ergebnis: "fehler",
            nachruecker: false,
            grund: "Gebühr nicht lesbar",
            errorCode: errorCodeOf(error),
            fehler: this.meldung(error),
          });
          this.log.error("Teilnehmer konnte nicht gelesen werden", { seminarId: eintrag.id, anmNr: person.anmNr, errorCode: errorCodeOf(error) });
        }
      }
      return bericht;
    } catch (error) {
      this.log.error("Seminar konnte nicht gelesen werden", { seminarId: eintrag.id, errorCode: errorCodeOf(error) });
      return { ...kopf, aktionen: [], errorCode: errorCodeOf(error), error: this.meldung(error) };
    }
  }

  private stammdaten(teilnehmer: Teilnehmer): Pick<AktionBericht, "anmNr" | "teilnehmer" | "alterStatus"> {
    return { anmNr: teilnehmer.anmNr, teilnehmer: anzeigeName(teilnehmer), alterStatus: alterStatus(teilnehmer) };
  }

  private meldung(error: unknown): string {
    return this.log.redact(error instanceof Error ? error.message : String(error));
  }

  private fehlschlag(error: unknown, step: string, jetzt: Jetzt, started: number): LaufResult {
    const durationMs = Date.now() - started;
    const code = errorCodeOf(error);
    const iscError = error instanceof IscBotError ? error : undefined;
    const errorStep = iscError?.step ?? step;
    this.log.error("Lauf fehlgeschlagen", { errorCode: code, step: errorStep, durationMs });
    return {
      ok: false,
      nurLesen: true,
      stichtag: stempel(jetzt),
      seminare: [],
      errorCode: code,
      step: errorStep,
      error: this.meldung(error),
      ...(iscError && iscError.details.length > 0 ? { details: iscError.details } : {}),
      durationMs,
    };
  }
}
