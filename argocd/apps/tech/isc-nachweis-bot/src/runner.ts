import type { Page } from "playwright";
import type { Config, Modus } from "./config.js";
import {
  OHNE_SERVICEWORKER,
  anmelden,
  errorCodeOf,
  fehlerbericht,
  imBrowser,
  ladeSeminare,
  ladeZeilen,
  meldung,
  passtName,
  screenshotWenn,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
  type Seminar,
  type Sitzung,
} from "./basis.js";
import { beurteile, type Anmeldung, type Urteil } from "./entscheidung.js";
import { hakeAb, ladeStand } from "./isc.js";
import { sperre } from "./schreibschutz.js";

export type Status = "geprueft" | "seminar_unbekannt" | "nicht_gefunden" | "mehrdeutig" | "fehler";
export type Ergebnis = { seminar: string; person: string; status: Status; voraussetzungen: Urteil[]; errorCode?: ErrorCode; step?: string };

export type NachweisResult = {
  ok: boolean;
  modus: Modus;
  ergebnisse: Ergebnis[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  screenshotBase64?: string;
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
    const ergebnisse: Ergebnis[] = [];
    const fertig = (rest: Partial<NachweisResult>): NachweisResult => ({
      ok: true,
      modus: this.cfg.modus,
      ergebnisse,
      durationMs: Date.now() - started,
      ...rest,
    });
    const lauf = await imBrowser(
      {
        launch: this.launch,
        lock: this.lock,
        timeoutMs: this.cfg.abfrageTimeoutMs,
        stepTimeoutMs: this.cfg.stepTimeoutMs,
        screenshot: screenshotWenn(this.cfg.screenshotBeiFehler),
        kontext: OHNE_SERVICEWORKER,
      },
      (sitzung) => this.durchlauf(sitzung, anmeldungen, ergebnisse),
    );
    if (!lauf.ok) {
      const bericht = fehlerbericht(lauf, this.log);
      this.log.error("Prüfung fehlgeschlagen", { errorCode: bericht.errorCode, step: bericht.step });
      return fertig({ ok: false, ...bericht });
    }
    this.log.info("Prüfung abgeschlossen", { modus: this.cfg.modus, anmeldungen: ergebnisse.length });
    const gescheitert = ergebnisse.filter((e) => e.status === "fehler");
    const erster = gescheitert[0];
    if (erster && gescheitert.length === ergebnisse.length) {
      return fertig({ ok: false, errorCode: erster.errorCode ?? "INTERNAL", step: erster.step ?? "anmeldung", error: "Keine Anmeldung konnte geprüft werden" });
    }
    return fertig({});
  }

  private async durchlauf(sitzung: Sitzung, anmeldungen: Anmeldung[], ergebnisse: Ergebnis[]): Promise<void> {
    const { context, page } = sitzung;
    await anmelden(sitzung, this.cfg);
    const freigegeben = new Set<string>();
    await sperre(context, this.log, freigegeben);

    sitzung.step = "seminare";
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
        sitzung.step = "anmeldung";
        await this.bearbeite(page, anmeldung, seminare, freigegeben, ergebnis);
      } catch (error) {
        ergebnis.errorCode = errorCodeOf(error);
        ergebnis.step = sitzung.step;
        this.log.error("Anmeldung konnte nicht bearbeitet werden", { seminar: anmeldung.seminar, errorCode: ergebnis.errorCode, meldung: meldung(error, this.log) });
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
      try {
        if (await hakeAb(page, seminar.id, anmNr, urteil.id)) urteil.aktion = "markiert";
        else urteil.grund += "; ISC hat das Abhaken abgelehnt";
      } catch (error) {
        urteil.grund += `; Abhaken fehlgeschlagen (${errorCodeOf(error)})`;
        this.log.error("Abhaken fehlgeschlagen", { errorCode: errorCodeOf(error), meldung: meldung(error, this.log) });
      }
    }
    const danach = await ladeStand(page, this.cfg, seminar.id, anmNr);
    for (const urteil of faellig.filter((u) => u.aktion === "markiert")) {
      if (!danach.erfuellt.includes(urteil.id)) urteil.aktion = "fehlgeschlagen";
    }
  }
}
