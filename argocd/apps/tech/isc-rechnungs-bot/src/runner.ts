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
import {
  alterStatus,
  anzeigeName,
  brauchtDetail,
  entscheide,
  istNachruecker,
  STATUS_ERINNERUNG,
  type AktionArt,
  type Detail,
  type Plan,
  type Rechnung,
  type Regeln,
  type SeminarDaten,
  type Teilnehmer,
} from "./domain.js";
import { pruefeFreigabe } from "./freigabe.js";
import { ladeDetail, ladeRechnungen, ladeSeminarStand } from "./isc/lesen.js";
import { legeRechnungAn, setzeStatus, setzeZahlungsziel } from "./isc/schreiben.js";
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
  nachruecker: boolean;
  grund: string;
  errorCode?: ErrorCode;
  fehler?: string;
};

export type LaufResult = {
  ok: boolean;
  dryRun: boolean;
  seminarId: string;
  stichtag?: string;
  meldeschlussVorbei?: boolean;
  zahlungszielSeminar?: number;
  zahlungszielZurueckgesetzt?: boolean;
  zaehler?: Record<Ergebnis, number>;
  aktionen: AktionBericht[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type RechnungsApi = {
  lauf(request: ParsedLauf): Promise<LaufResult>;
};

type Eintrag = { teilnehmer: Teilnehmer; plan: Plan; bericht: AktionBericht };

const AUSZUFUEHREN: AktionArt[] = ["rechnung_und_bestaetigung", "bestaetigung", "erinnerung", "mahnung"];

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

  private get regeln(): Regeln {
    return {
      faelligVorBeginnTage: this.cfg.faelligVorBeginnTage,
      erinnerungNachTagen: this.cfg.erinnerungNachTagen,
      mahnfristTage: this.cfg.mahnfristTage,
    };
  }

  async lauf(request: ParsedLauf): Promise<LaufResult> {
    const started = Date.now();
    pruefeFreigabe(this.cfg, request.seminarId);
    const releaseLock = await this.lock.acquire();
    const state = { step: "start" };
    const jetzt = request.stichtag ?? jetztBerlin(this.now());
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    try {
      browser = await this.launch();
      context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 900 }, acceptDownloads: false });
      page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const livePage = page;
      return await withDeadline(this.durchlauf(livePage, request, jetzt, state, started), this.cfg.laufTimeoutMs);
    } catch (error) {
      return this.fehlschlag(error, state.step, request, jetzt, started);
    } finally {
      await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      releaseLock();
    }
  }

  private async durchlauf(page: Page, request: ParsedLauf, jetzt: Jetzt, state: { step: string }, started: number): Promise<LaufResult> {
    const { seminarId, dryRun } = request;

    state.step = "login";
    await login(page, this.cfg);
    state.step = "gliederung";
    await ensureGliederung(page, this.cfg);

    state.step = "liste";
    const stand = await ladeSeminarStand(page, this.cfg, seminarId);
    const { seminar } = stand;

    const details = new Map<string, Detail>();
    const berichte: AktionBericht[] = [];
    const lesefehler = new Set<string>();
    for (const teilnehmer of stand.teilnehmer) {
      if (!brauchtDetail(teilnehmer)) continue;
      state.step = "detail";
      try {
        details.set(teilnehmer.anmNr, await ladeDetail(page, this.cfg, seminarId, teilnehmer.anmNr));
      } catch (error) {
        lesefehler.add(teilnehmer.anmNr);
        berichte.push(this.fehlerBericht(teilnehmer, error));
      }
    }

    let rechnungen: Rechnung[] = [];
    if ([...details.values()].some((detail) => detail.rechnungsNummern.length > 0)) {
      state.step = "rechnungen";
      rechnungen = await ladeRechnungen(page, this.cfg, seminarId, seminar.beginn.j);
    }

    const eintraege: Eintrag[] = [];
    for (const teilnehmer of stand.teilnehmer) {
      if (lesefehler.has(teilnehmer.anmNr)) continue;
      const plan = entscheide({ seminar, teilnehmer, detail: details.get(teilnehmer.anmNr), rechnungen, jetzt, regeln: this.regeln });
      const bericht = this.planBericht(teilnehmer, plan);
      eintraege.push({ teilnehmer, plan, bericht });
      berichte.push(bericht);
      this.protokoll(seminarId, bericht, dryRun);
    }

    let zurueckgesetzt: boolean | undefined;
    if (!dryRun) {
      state.step = "ausfuehren";
      zurueckgesetzt = await this.fuehreAus(page, seminarId, seminar, eintraege, rechnungen, jetzt);
    }

    const zaehler: Record<Ergebnis, number> = { geplant: 0, ausgefuehrt: 0, uebersprungen: 0, manuell: 0, fehler: 0 };
    for (const bericht of berichte) zaehler[bericht.ergebnis] += 1;
    const durationMs = Date.now() - started;
    this.log.info("Lauf abgeschlossen", { seminarId, dryRun, ...zaehler, durationMs });
    return {
      ok: true,
      dryRun,
      seminarId,
      stichtag: stempel(jetzt),
      meldeschlussVorbei: istNachruecker(seminar, jetzt),
      zahlungszielSeminar: seminar.zahlungsziel,
      ...(zurueckgesetzt !== undefined ? { zahlungszielZurueckgesetzt: zurueckgesetzt } : {}),
      zaehler,
      aktionen: berichte,
      durationMs,
    };
  }

  private planBericht(teilnehmer: Teilnehmer, plan: Plan): AktionBericht {
    const ergebnis: Ergebnis = plan.aktion === "keine" ? "uebersprungen" : plan.aktion === "manuell" ? "manuell" : "geplant";
    return {
      anmNr: teilnehmer.anmNr,
      teilnehmer: anzeigeName(teilnehmer),
      aktion: plan.aktion,
      ergebnis,
      alterStatus: alterStatus(teilnehmer),
      ...(plan.status ? { neuerStatus: plan.status.name } : {}),
      ...(plan.zahlungsziel !== undefined ? { zahlungsziel: plan.zahlungsziel } : {}),
      nachruecker: plan.nachruecker,
      grund: plan.grund,
    };
  }

  private fehlerBericht(teilnehmer: Teilnehmer, error: unknown): AktionBericht {
    const code = errorCodeOf(error);
    const text = this.log.redact(error instanceof Error ? error.message : String(error));
    this.log.error("Teilnehmer konnte nicht gelesen werden", { anmNr: teilnehmer.anmNr, errorCode: code });
    return {
      anmNr: teilnehmer.anmNr,
      teilnehmer: anzeigeName(teilnehmer),
      aktion: "keine",
      ergebnis: "fehler",
      alterStatus: alterStatus(teilnehmer),
      nachruecker: false,
      grund: "Details nicht lesbar",
      errorCode: code,
      fehler: text,
    };
  }

  private protokoll(seminarId: string, bericht: AktionBericht, dryRun: boolean): void {
    this.log.info("Aktion", {
      seminarId,
      anmNr: bericht.anmNr,
      aktion: bericht.aktion,
      ergebnis: bericht.ergebnis,
      neuerStatus: bericht.neuerStatus ?? null,
      zahlungsziel: bericht.zahlungsziel ?? null,
      dryRun,
    });
  }

  private async fuehreAus(page: Page, seminarId: string, seminar: SeminarDaten, eintraege: Eintrag[], rechnungen: Rechnung[], jetzt: Jetzt): Promise<boolean> {
    const original = seminar.zahlungsziel;
    const ziel = { aktuell: original };
    let zurueckgesetzt = true;
    try {
      for (const eintrag of eintraege) {
        if (!AUSZUFUEHREN.includes(eintrag.plan.aktion)) continue;
        try {
          await this.fuehreEinzelnAus(page, seminarId, eintrag, rechnungen, jetzt, ziel);
          eintrag.bericht.ergebnis = "ausgefuehrt";
        } catch (error) {
          const code = errorCodeOf(error);
          eintrag.bericht.ergebnis = code === "STATE_CHANGED" ? "uebersprungen" : "fehler";
          eintrag.bericht.errorCode = code;
          eintrag.bericht.fehler = this.log.redact(error instanceof Error ? error.message : String(error));
          if (code === "STATE_CHANGED") eintrag.bericht.grund = `Stand im ISC hat sich geändert: ${eintrag.bericht.fehler}`;
        }
        this.protokoll(seminarId, eintrag.bericht, false);
      }
    } finally {
      if (ziel.aktuell !== original) {
        try {
          await setzeZahlungsziel(page, this.cfg, seminarId, original, "zahlungsziel-zurueck");
          this.log.info("Zahlungsziel zurückgesetzt", { seminarId, zahlungsziel: original });
        } catch (error) {
          zurueckgesetzt = false;
          this.log.error("Zahlungsziel konnte nicht zurückgesetzt werden", { seminarId, zahlungsziel: original, errorCode: errorCodeOf(error) });
        }
      }
    }
    return zurueckgesetzt;
  }

  private async fuehreEinzelnAus(
    page: Page,
    seminarId: string,
    eintrag: Eintrag,
    rechnungen: Rechnung[],
    jetzt: Jetzt,
    ziel: { aktuell: number },
  ): Promise<void> {
    const { teilnehmer, plan } = eintrag;
    const cfg = this.cfg;

    const frisch = await ladeSeminarStand(page, cfg, seminarId, "pruefen");
    const aktuell = frisch.teilnehmer.find((kandidat) => kandidat.anmNr === teilnehmer.anmNr);
    if (!aktuell) throw new IscBotError("STATE_CHANGED", "Teilnehmer steht nicht mehr in der Liste", { step: "pruefen" });
    const detail = brauchtDetail(aktuell) ? await ladeDetail(page, cfg, seminarId, aktuell.anmNr, "pruefen-detail") : undefined;
    const neuerPlan = entscheide({ seminar: frisch.seminar, teilnehmer: aktuell, detail, rechnungen, jetzt, regeln: this.regeln });
    if (neuerPlan.aktion !== plan.aktion) {
      throw new IscBotError("STATE_CHANGED", `geplant ${plan.aktion}, jetzt ${neuerPlan.aktion}`, { step: "pruefen" });
    }
    const vorherigeErinnerungen = detail ? detail.historie.filter((eintragHistorie) => eintragHistorie.status === STATUS_ERINNERUNG.name).length : 0;

    if (plan.rechnungAnlegen) {
      if (plan.zahlungsziel !== undefined && ziel.aktuell !== plan.zahlungsziel) {
        await setzeZahlungsziel(page, cfg, seminarId, plan.zahlungsziel);
        ziel.aktuell = plan.zahlungsziel;
        this.log.info("Zahlungsziel gesetzt", { seminarId, anmNr: teilnehmer.anmNr, zahlungsziel: plan.zahlungsziel });
      }
      await legeRechnungAn(page, cfg, seminarId, teilnehmer.anmNr);
      const nachher = await ladeDetail(page, cfg, seminarId, teilnehmer.anmNr, "rechnung-pruefen");
      if (nachher.rechnungsNummern.length === 0) {
        throw new IscBotError("SAVE_UNCONFIRMED", "Rechnung wurde nicht angelegt", { step: "rechnung-anlegen" });
      }
      this.log.info("Rechnung angelegt", { seminarId, anmNr: teilnehmer.anmNr });
    }

    if (!plan.status) return;
    const mail = plan.aktion === "erinnerung" || plan.aktion === "mahnung" ? true : cfg.statusMail;
    await setzeStatus(page, cfg, seminarId, teilnehmer.anmNr, plan.status.id, mail);

    if (plan.aktion === "erinnerung" || plan.aktion === "mahnung") {
      const nachher = await ladeDetail(page, cfg, seminarId, teilnehmer.anmNr, "status-pruefen");
      const jetztAnzahl = nachher.historie.filter((eintragHistorie) => eintragHistorie.status === STATUS_ERINNERUNG.name).length;
      if (jetztAnzahl !== vorherigeErinnerungen + 1) {
        throw new IscBotError("SAVE_UNCONFIRMED", "Zahlungserinnerung steht nicht in der Statushistorie", { step: "status" });
      }
      return;
    }
    const nachher = await ladeSeminarStand(page, cfg, seminarId, "status-pruefen");
    if (!nachher.teilnehmer.find((kandidat) => kandidat.anmNr === teilnehmer.anmNr)?.verwalter) {
      throw new IscBotError("SAVE_UNCONFIRMED", "Bestätigung durch Verwalter ist in der Liste nicht sichtbar", { step: "status" });
    }
  }

  private fehlschlag(error: unknown, step: string, request: ParsedLauf, jetzt: Jetzt, started: number): LaufResult {
    const durationMs = Date.now() - started;
    const code = errorCodeOf(error);
    const iscError = error instanceof IscBotError ? error : undefined;
    const errorStep = iscError?.step ?? step;
    const message = this.log.redact(error instanceof Error ? error.message : String(error));
    this.log.error("Lauf fehlgeschlagen", { seminarId: request.seminarId, errorCode: code, step: errorStep, dryRun: request.dryRun, durationMs });
    return {
      ok: false,
      dryRun: request.dryRun,
      seminarId: request.seminarId,
      stichtag: stempel(jetzt),
      aktionen: [],
      errorCode: code,
      step: errorStep,
      error: message,
      ...(iscError && iscError.details.length > 0 ? { details: iscError.details } : {}),
      durationMs,
    };
  }
}
