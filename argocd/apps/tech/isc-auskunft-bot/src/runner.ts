import type { Browser, BrowserContext, Page } from "playwright";
import type { Config } from "./config.js";
import {
  IscBotError,
  ensureGliederung,
  isPlaywrightTimeout,
  login,
  logoutQuietly,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
} from "./basis.js";
import { gleicheEmail, passtName, type Anfrage } from "./abgleich.js";
import { ladeDetail, ladeSeminare, ladeZeilen, type Detail, type Seminar, type Voraussetzung, type Zeile } from "./isc.js";
import { sperreSchreibzugriffe } from "./nurlesen.js";

export type Treffer = Omit<Zeile, "anmNr"> & {
  sicherheit: "email" | "name";
  seminarId: string;
  titel: string;
  beginn: string;
  voraussetzungen: Voraussetzung[] | null;
};

export type AuskunftResult = {
  ok: boolean;
  nurLesen: true;
  treffer: Treffer[];
  geprueft: number;
  unvollstaendig: boolean;
  blockierteZugriffe?: number;
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  durationMs: number;
};

export type AuskunftApi = { auskunft(anfrage: Anfrage): Promise<AuskunftResult> };

const TAG_MS = 86_400_000;

export function waehleSeminare(liste: Seminar[], heute: Date, rueckblickTage: number, horizontTage: number): Seminar[] {
  const tag = (versatz: number): string => new Date(heute.getTime() + versatz * TAG_MS).toISOString().slice(0, 10);
  const von = tag(-rueckblickTage);
  const bis = tag(horizontTage);
  return [...new Map(liste.map((s) => [s.id, s])).values()]
    .filter((s) => s.anmeldungen > 0 && s.beginn >= von && s.beginn <= bis)
    .sort((a, b) => a.beginn.localeCompare(b.beginn));
}

export class AuskunftRunner {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async auskunft(anfrage: Anfrage): Promise<AuskunftResult> {
    const started = Date.now();
    const release = await this.lock.acquire();
    const state = { step: "start" };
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
      return await withDeadline(this.durchlauf(context, page, anfrage, state, started), this.cfg.abfrageTimeoutMs);
    } catch (error) {
      const code: ErrorCode = error instanceof IscBotError ? error.code : isPlaywrightTimeout(error) ? "TIMEOUT" : "INTERNAL";
      const step = (error instanceof IscBotError ? error.step : undefined) ?? state.step;
      this.log.error("Abfrage fehlgeschlagen", { errorCode: code, step });
      return {
        ok: false,
        nurLesen: true,
        treffer: [],
        geprueft: 0,
        unvollstaendig: true,
        errorCode: code,
        step,
        error: this.log.redact(error instanceof Error ? error.message.split("\n")[0]! : String(error)),
        durationMs: Date.now() - started,
      };
    } finally {
      await context?.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
      await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      release();
    }
  }

  private meldeFehler(text: string, seminarId: string, step: string, error: unknown): void {
    const meldung = this.log.redact(error instanceof Error ? error.message.split("\n")[0]! : String(error));
    this.log.error(text, { seminarId, step, meldung });
  }

  private async durchlauf(
    context: BrowserContext,
    page: Page,
    anfrage: Anfrage,
    state: { step: string },
    started: number,
  ): Promise<AuskunftResult> {
    state.step = "login";
    await login(page, this.cfg);
    state.step = "gliederung";
    await ensureGliederung(page, this.cfg);
    const blockiert = await sperreSchreibzugriffe(context, this.log);

    state.step = "seminare";
    const heute = this.now();
    const jahr = heute.getUTCFullYear();
    const jahre = [jahr - 1, jahr, jahr + 1];
    const alle = waehleSeminare(await ladeSeminare(page, this.cfg, jahre), heute, this.cfg.rueckblickTage, this.cfg.horizontTage);
    const seminare = alle.slice(0, this.cfg.maxSeminare);
    let unvollstaendig = alle.length > seminare.length;

    const treffer: Treffer[] = [];
    let geprueft = 0;
    for (const seminar of seminare) {
      try {
        state.step = "liste";
        const passende = (await ladeZeilen(page, this.cfg, seminar.id)).filter((zeile) =>
          anfrage.personen.some((person) => passtName(person, zeile.vorname, zeile.nachname)),
        );
        for (const { anmNr, ...zeile } of passende) {
          state.step = "teilnehmer";
          let detail: Detail | undefined;
          try {
            detail = await ladeDetail(page, this.cfg, seminar.id, anmNr);
          } catch (error) {
            unvollstaendig = true;
            this.meldeFehler("Teilnehmerseite konnte nicht gelesen werden", seminar.id, state.step, error);
          }
          treffer.push({
            sicherheit: detail && gleicheEmail(anfrage.email, detail.emails) ? "email" : "name",
            seminarId: seminar.id,
            titel: seminar.titel,
            beginn: seminar.beginn.split("-").reverse().join("."),
            ...zeile,
            voraussetzungen: detail?.voraussetzungen ?? null,
          });
        }
        geprueft += 1;
      } catch (error) {
        unvollstaendig = true;
        this.meldeFehler("Seminar konnte nicht gelesen werden", seminar.id, state.step, error);
      }
    }
    if (seminare.length > 0 && geprueft === 0) throw new IscBotError("FORM_CHANGED", "Kein Seminar lesbar", { step: state.step });
    const durationMs = Date.now() - started;
    this.log.info("Abfrage abgeschlossen", { geprueft, treffer: treffer.length, unvollstaendig, durationMs });
    return { ok: true, nurLesen: true, treffer, geprueft, unvollstaendig, blockierteZugriffe: blockiert(), durationMs };
  }
}
