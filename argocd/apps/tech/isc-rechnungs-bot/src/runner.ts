import type { Browser, BrowserContext, Page } from "playwright";
import type { Config, Modus } from "./config.js";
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
import { waehleGebuehr, type GebuehrWahl } from "./gebuehr.js";
import { jetztBerlin, tagAlsText, type Jetzt } from "./datum.js";
import {
  STATUS_BESTAETIGT_ID,
  alterStatus,
  anzeigeName,
  brauchtGebuehr,
  entscheide,
  istNachruecker,
  type AktionArt,
  type Plan,
  type SeminarDaten,
  type Teilnehmer,
} from "./domain.js";
import { ladeGebuehren, ladeIscRegeln, ladeRechnungsNummern, ladeSeminarListe, ladeSeminarStand } from "./isc/lesen.js";
import { legeRechnungAn, ordneGebuehrZu, setzeStatus, setzeZahlungsziel } from "./isc/schreiben.js";
import { hatIscRegeln, waehleNachIscRegeln } from "./regeln.js";
import { sperreSchreibzugriffe } from "./nurlesen.js";
import { fenster, jahreIm, waehleSeminare, type SeminarListenEintrag } from "./seminare.js";
import type { ParsedLauf } from "./validation.js";

export { launchChromium, type BrowserLauncher };

export type Ergebnis = "geplant" | "ausgefuehrt" | "uebersprungen" | "manuell" | "fehler";

export type AktionBericht = {
  anmNr: string;
  teilnehmer: string;
  aktion: AktionArt;
  ergebnis: Ergebnis;
  alterStatus: string;
  neuerStatus?: string;
  zahlungsziel?: number;
  gebuehrVorschlag?: string;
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
  zahlungszielZurueckgesetzt?: boolean;
  aktionen: AktionBericht[];
  errorCode?: ErrorCode;
  error?: string;
};

export type LaufResult = {
  ok: boolean;
  modus: Modus;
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
    const blockiert = this.cfg.modus === "dry" ? await sperreSchreibzugriffe(context, this.log) : () => 0;

    state.step = "seminare";
    const zeitraum = fenster(jetzt.tag, this.cfg.rueckblickTage, this.cfg.horizontTage);
    const gewaehlt = waehleSeminare(await ladeSeminarListe(page, this.cfg, jahreIm(zeitraum)), zeitraum);
    const mitAnmeldungen = gewaehlt.filter((eintrag) => eintrag.anmeldungen > 0);

    state.step = "seminar";
    const seminare: SeminarBericht[] = [];
    for (const eintrag of mitAnmeldungen) seminare.push(await this.pruefeSeminar(page, eintrag, jetzt));

    const zaehler: Record<Ergebnis, number> = { geplant: 0, ausgefuehrt: 0, uebersprungen: 0, manuell: 0, fehler: 0 };
    for (const seminar of seminare) {
      if (seminar.errorCode) zaehler.fehler += 1;
      for (const bericht of seminar.aktionen) zaehler[bericht.ergebnis] += 1;
    }
    const durationMs = Date.now() - started;
    this.log.info("Lauf abgeschlossen", { seminare: seminare.length, ...zaehler, durationMs });
    return {
      ok: true,
      modus: this.cfg.modus,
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
          const plan = await this.plane(page, eintrag, seminar, person, jetzt);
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
      if (this.cfg.modus === "active") await this.fuehreAus(page, eintrag, seminar, bericht, jetzt);
      return bericht;
    } catch (error) {
      this.log.error("Seminar konnte nicht gelesen werden", { seminarId: eintrag.id, errorCode: errorCodeOf(error) });
      return { ...kopf, aktionen: [], errorCode: errorCodeOf(error), error: this.meldung(error) };
    }
  }

  private async fuehreAus(page: Page, eintrag: SeminarListenEintrag, seminar: SeminarDaten, bericht: SeminarBericht, jetzt: Jetzt): Promise<void> {
    const seminarId = eintrag.id;
    const original = seminar.zahlungsziel;
    const ziel = { aktuell: original };
    try {
      for (const aktion of bericht.aktionen) {
        if (aktion.ergebnis !== "geplant") continue;
        try {
          await this.fuehreEinzelnAus(page, eintrag, aktion, jetzt, ziel);
          aktion.ergebnis = "ausgefuehrt";
        } catch (error) {
          const code = errorCodeOf(error);
          aktion.ergebnis = code === "STATE_CHANGED" ? "uebersprungen" : "fehler";
          aktion.errorCode = code;
          aktion.fehler = this.meldung(error);
        }
        this.log.info("Ausgeführt", { seminarId, anmNr: aktion.anmNr, aktion: aktion.aktion, ergebnis: aktion.ergebnis, errorCode: aktion.errorCode ?? null });
      }
    } finally {
      if (ziel.aktuell !== original) {
        try {
          await setzeZahlungsziel(page, this.cfg, seminarId, original, "zahlungsziel-zurueck");
          bericht.zahlungszielZurueckgesetzt = true;
        } catch (error) {
          bericht.zahlungszielZurueckgesetzt = false;
          this.log.error("Zahlungsziel konnte nicht zurückgesetzt werden", { seminarId, zahlungsziel: original, errorCode: errorCodeOf(error) });
        }
      }
    }
  }

  private async fuehreEinzelnAus(page: Page, eintrag: SeminarListenEintrag, aktion: AktionBericht, jetzt: Jetzt, ziel: { aktuell: number }): Promise<void> {
    const seminarId = eintrag.id;
    const plan = await this.planeNeu(page, eintrag, aktion.anmNr, jetzt);
    if (plan.aktion !== aktion.aktion) {
      throw new IscBotError("STATE_CHANGED", `geplant ${aktion.aktion}, jetzt ${plan.aktion}`, { step: "pruefen" });
    }
    if (plan.gebuehrVorschlag !== aktion.gebuehrVorschlag) {
      throw new IscBotError("STATE_CHANGED", "Gebühr hat sich seit der Planung geändert", { step: "pruefen" });
    }

    if (plan.aktion === "rechnung_und_bestaetigung" || plan.aktion === "rechnung") {
      if (plan.zahlungsziel !== undefined && ziel.aktuell !== plan.zahlungsziel) {
        ziel.aktuell = plan.zahlungsziel;
        await setzeZahlungsziel(page, this.cfg, seminarId, plan.zahlungsziel);
      }
      if (plan.gebuehrVorschlag) {
        await ordneGebuehrZu(page, this.cfg, seminarId, aktion.anmNr, plan.gebuehrVorschlag);
        const stand = await ladeGebuehren(page, this.cfg, seminarId, aktion.anmNr, "gebuehr-pruefen");
        if (stand.gewaehlt.length !== 1 || stand.gewaehlt[0] !== plan.gebuehrVorschlag) {
          throw new IscBotError("SAVE_UNCONFIRMED", "Gebühr ist nach dem Zuordnen nicht wie erwartet hinterlegt", { step: "gebuehr-zuordnen" });
        }
      }
      await legeRechnungAn(page, this.cfg, seminarId, aktion.anmNr);
      if ((await ladeRechnungsNummern(page, this.cfg, seminarId, aktion.anmNr)).length === 0) {
        throw new IscBotError("SAVE_UNCONFIRMED", "Rechnung wurde nicht angelegt", { step: "rechnung-anlegen" });
      }
    }

    if (plan.aktion === "rechnung") return;

    await setzeStatus(page, this.cfg, seminarId, aktion.anmNr, STATUS_BESTAETIGT_ID, this.cfg.statusMail);
    const nachher = await ladeSeminarStand(page, this.cfg, seminarId, "status-pruefen");
    if (!nachher.teilnehmer.find((kandidat) => kandidat.anmNr === aktion.anmNr)?.verwalter) {
      throw new IscBotError("SAVE_UNCONFIRMED", "Bestätigung durch Verwalter ist in der Liste nicht sichtbar", { step: "status" });
    }
  }

  private async planeNeu(page: Page, eintrag: SeminarListenEintrag, anmNr: string, jetzt: Jetzt): Promise<Plan> {
    const { seminar, teilnehmer } = await ladeSeminarStand(page, this.cfg, eintrag.id, "pruefen");
    const person = teilnehmer.find((kandidat) => kandidat.anmNr === anmNr);
    if (!person) throw new IscBotError("STATE_CHANGED", "Teilnehmer steht nicht mehr in der Liste", { step: "pruefen" });
    return this.plane(page, eintrag, seminar, person, jetzt);
  }

  private async plane(page: Page, eintrag: SeminarListenEintrag, seminar: SeminarDaten, person: Teilnehmer, jetzt: Jetzt): Promise<Plan> {
    const stand = brauchtGebuehr(person) ? await ladeGebuehren(page, this.cfg, eintrag.id, person.anmNr) : undefined;
    let gebuehrWahl: GebuehrWahl | undefined;
    if (stand && !stand.zugeordnet) {
      const regeln = await ladeIscRegeln(page, this.cfg, eintrag.id);
      gebuehrWahl = hatIscRegeln(regeln)
        ? waehleNachIscRegeln(regeln, person.rolle, stand.angeboten)
        : waehleGebuehr(stand.angeboten, person.gliederung, eintrag.fachbereich);
    }
    return entscheide({ seminar, teilnehmer: person, hatGebuehr: stand?.zugeordnet, gebuehrWahl, jetzt, regeln: this.cfg });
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
      modus: this.cfg.modus,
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
