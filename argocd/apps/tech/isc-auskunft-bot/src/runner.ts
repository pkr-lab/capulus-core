import type { Config } from "./config.js";
import {
  IscBotError,
  OHNE_SERVICEWORKER,
  anmelden,
  errorCodeOf,
  fehlerbericht,
  gleicheEmail,
  imBrowser,
  ladeSeminare,
  ladeZeilen,
  meldung,
  passtName,
  screenshotWenn,
  type Anfrage,
  type BrowserLauncher,
  type ErrorCode,
  type Logger,
  type RunLock,
  type Seminar,
  type Sitzung,
  type Zeile,
} from "./basis.js";
import { ladeDetail, type Detail, type Voraussetzung } from "./isc.js";
import { sperreSchreibzugriffe } from "./nurlesen.js";

export type Treffer = Omit<Zeile, "anmNr"> & {
  sicherheit: "email" | "name";
  seminarId: string;
  titel: string;
  beginn: string;
  voraussetzungen: Voraussetzung[] | null;
};

export type Teilfehler = { seminarId: string; step: string; errorCode: ErrorCode };

export type AuskunftResult = {
  ok: boolean;
  nurLesen: true;
  treffer: Treffer[];
  geprueft: number;
  unvollstaendig: boolean;
  fehler?: Teilfehler[];
  screenshotBase64?: string;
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
    const lauf = await imBrowser(
      {
        launch: this.launch,
        lock: this.lock,
        timeoutMs: this.cfg.abfrageTimeoutMs,
        stepTimeoutMs: this.cfg.stepTimeoutMs,
        screenshot: screenshotWenn(this.cfg.screenshotBeiFehler),
        kontext: OHNE_SERVICEWORKER,
      },
      (sitzung) => this.durchlauf(sitzung, anfrage, started),
    );
    if (lauf.ok) return lauf.wert;
    const bericht = fehlerbericht(lauf, this.log);
    this.log.error("Abfrage fehlgeschlagen", { errorCode: bericht.errorCode, step: bericht.step });
    return { ok: false, nurLesen: true, treffer: [], geprueft: 0, unvollstaendig: true, ...bericht, durationMs: Date.now() - started };
  }

  private teilfehler(text: string, seminarId: string, step: string, error: unknown): Teilfehler {
    const fehler = { seminarId, step, errorCode: errorCodeOf(error) };
    this.log.error(text, { ...fehler, meldung: meldung(error, this.log) });
    return fehler;
  }

  private async durchlauf(sitzung: Sitzung, anfrage: Anfrage, started: number): Promise<AuskunftResult> {
    const { context, page } = sitzung;
    await anmelden(sitzung, this.cfg);
    const blockiert = await sperreSchreibzugriffe(context, this.log);

    sitzung.step = "seminare";
    const heute = this.now();
    const jahr = heute.getUTCFullYear();
    const jahre = [jahr - 1, jahr, jahr + 1];
    const alle = waehleSeminare(await ladeSeminare(page, this.cfg, jahre), heute, this.cfg.rueckblickTage, this.cfg.horizontTage);
    const seminare = alle.slice(0, this.cfg.maxSeminare);
    let unvollstaendig = alle.length > seminare.length;

    const treffer: Treffer[] = [];
    const fehler: Teilfehler[] = [];
    let geprueft = 0;
    for (const seminar of seminare) {
      try {
        sitzung.step = "liste";
        const passende = (await ladeZeilen(page, this.cfg, seminar.id)).filter((zeile) =>
          anfrage.personen.some((person) => passtName(person, zeile.vorname, zeile.nachname)),
        );
        for (const { anmNr, ...zeile } of passende) {
          sitzung.step = "teilnehmer";
          let detail: Detail | undefined;
          try {
            detail = await ladeDetail(page, this.cfg, seminar.id, anmNr);
          } catch (error) {
            unvollstaendig = true;
            fehler.push(this.teilfehler("Teilnehmerseite konnte nicht gelesen werden", seminar.id, sitzung.step, error));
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
        fehler.push(this.teilfehler("Seminar konnte nicht gelesen werden", seminar.id, sitzung.step, error));
      }
    }
    if (seminare.length > 0 && geprueft === 0) throw new IscBotError(fehler[0]?.errorCode ?? "FORM_CHANGED", "Kein Seminar lesbar", { step: fehler[0]?.step ?? sitzung.step });
    const durationMs = Date.now() - started;
    this.log.info("Abfrage abgeschlossen", { geprueft, treffer: treffer.length, unvollstaendig, durationMs });
    return { ok: true, nurLesen: true, treffer, geprueft, unvollstaendig, ...(fehler.length > 0 ? { fehler } : {}), blockierteZugriffe: blockiert(), durationMs };
  }
}
