import type { Browser, Page } from "playwright";
import type { Config } from "./config.js";
import type { AnwesenheitenQuery, EmailsQuery, NichtMitgliederQuery } from "./abfrage.js";
import { auswerten, nichtMitglieder, normalisierePersonen, type Ergebnis, type NichtMitglied } from "./auswertung.js";
import { aendereZuordnung, ladeTeilnehmer, ladeTrainingsdaten } from "./training.js";
import { jahresende, zuordnungenVon, type AenderungQuery, type Jahresende, type JahresendeQuery } from "./jahresende.js";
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
  anmelden,
  errorCodeOf,
  fehlerbericht,
  imBrowser,
  launchChromium,
  screenshotWenn,
  type BrowserLauncher,
  type ErrorCode,
  type Fehlerbericht,
  type Logger,
  type RunLock,
  type Sitzung,
} from "./basis.js";
import { tageZurueck } from "./abfrage.js";

export { launchChromium };

type Fehlschlag = { ok: false; durationMs: number } & Fehlerbericht;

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
  | Fehlschlag;

export type Kontakt = { personUid: number; emails: string[]; emailFehler?: boolean; errorCode?: ErrorCode };

export type EmailsResult =
  | { ok: true; kontakte: Kontakt[]; durationMs: number }
  | Fehlschlag;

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
  | Fehlschlag;

export type NichtMitgliederResult =
  | { ok: true; gelesen: number; personen: NichtMitglied[]; durationMs: number }
  | Fehlschlag;

export type JahresendeResult = ({ ok: true; gelesen: number; durationMs: number } & Jahresende) | Fehlschlag;

export type AenderungStatus = "erledigt" | "geplant" | "nicht_gefunden" | "fehlgeschlagen";

export type AenderungResult =
  | { ok: true; dryRun: boolean; ergebnisse: { personUid: number; teilnehmerId: number; gruppenId: number; status: AenderungStatus }[]; durationMs: number }
  | Fehlschlag;

export type AnwesenheitApi = {
  jahresende(query: JahresendeQuery): Promise<JahresendeResult>;
  gruppenAendern(query: AenderungQuery): Promise<AenderungResult>;
  nichtMitglieder(query: NichtMitgliederQuery): Promise<NichtMitgliederResult>;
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
    const lauf = await this.imIsc("Anwesenheiten konnten nicht gelesen werden", async (sitzung) => {
      sitzung.step = "training";
      return ladeTrainingsdaten(sitzung.page, this.cfg);
    });
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs: Date.now() - started };
    const daten = lauf.wert;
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
  }

  async nichtMitglieder(query: NichtMitgliederQuery): Promise<NichtMitgliederResult> {
    const started = Date.now();
    const lauf = await this.imIsc("Nicht-Mitglieder konnten nicht gelesen werden", async (sitzung) => {
      sitzung.step = "training";
      return ladeTrainingsdaten(sitzung.page, this.cfg);
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs };
    const alle = normalisierePersonen(lauf.wert.teilnehmer);
    const personen = nichtMitglieder(alle, query.praefix);
    this.log.info("Nicht-Mitglieder gelesen", { gelesen: alle.length, treffer: personen.length, durationMs });
    return { ok: true, gelesen: alle.length, personen, durationMs };
  }

  async jahresende(query: JahresendeQuery): Promise<JahresendeResult> {
    const started = Date.now();
    const lauf = await this.imIsc("Jahresende-Liste konnte nicht gelesen werden", async (sitzung) => {
      sitzung.step = "training";
      const daten = await ladeTrainingsdaten(sitzung.page, this.cfg);
      const liste = jahresende(daten.teilnehmer, daten.gruppen, query);
      if ("fehler" in liste) throw new IscBotError("FORM_CHANGED", liste.fehler, { step: "training" });
      return { liste, gelesen: normalisierePersonen(daten.teilnehmer).length };
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs };
    const { liste, gelesen } = lauf.wert;
    this.log.info("Jahresende-Liste gelesen", { gelesen, mitglieder: liste.mitglieder.length, abwesend: liste.abwesend.length, durationMs });
    return { ok: true, gelesen, ...liste, durationMs };
  }

  async gruppenAendern(query: AenderungQuery): Promise<AenderungResult> {
    const started = Date.now();
    const lauf = await this.imIsc("Gruppen konnten nicht geändert werden", async (sitzung) => {
      sitzung.step = "training";
      const vorher = zuordnungenVon((await ladeTrainingsdaten(sitzung.page, this.cfg)).teilnehmer);
      const gleich = (a: (typeof vorher)[number], b: (typeof vorher)[number]) =>
        a.personUid === b.personUid && a.teilnehmerId === b.teilnehmerId && a.gruppenId === b.gruppenId;
      const ergebnisse: Extract<AenderungResult, { ok: true }>["ergebnisse"] = [];
      for (const zuordnung of query.zuordnungen) {
        if (!vorher.some((eintrag) => gleich(eintrag, zuordnung))) {
          ergebnisse.push({ ...zuordnung, status: "nicht_gefunden" });
          continue;
        }
        if (query.dryRun) {
          ergebnisse.push({ ...zuordnung, status: "geplant" });
          continue;
        }
        sitzung.step = "gruppen";
        try {
          await aendereZuordnung(sitzung.page, this.cfg, query.aktion, zuordnung, query.zielGruppenId);
          const nachher = zuordnungenVon(await ladeTeilnehmer(sitzung.page, this.cfg));
          const weg = !nachher.some((e) => e.personUid === zuordnung.personUid && e.gruppenId === zuordnung.gruppenId);
          const da = query.aktion === "entfernen" || nachher.some((e) => e.personUid === zuordnung.personUid && e.gruppenId === query.zielGruppenId);
          ergebnisse.push({ ...zuordnung, status: weg && da ? "erledigt" : "fehlgeschlagen" });
        } catch (error) {
          this.log.warn("Zuordnung nicht geändert", { errorCode: errorCodeOf(error) });
          ergebnisse.push({ ...zuordnung, status: "fehlgeschlagen" });
        }
      }
      return ergebnisse;
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs };
    this.log.info("Gruppen geändert", { aktion: query.aktion, dryRun: query.dryRun, anzahl: lauf.wert.length, durationMs });
    return { ok: true, dryRun: query.dryRun, ergebnisse: lauf.wert, durationMs };
  }

  async ausbildungsstunden(query: AusbildungQuery): Promise<AusbildungResult> {
    const started = Date.now();
    const lauf = await this.imIsc("Ausbildungsstunden konnten nicht gelesen werden", async (sitzung) => {
      sitzung.step = "training";
      const { gruppen } = await ladeTrainingsdaten(sitzung.page, this.cfg);
      sitzung.step = "seminare";
      const liste = await ladeSeminarListe(sitzung.page, this.cfg, [query.jahr - 1, query.jahr]);
      sitzung.step = "termine";
      const seminare: Seminar[] = [];
      for (const eintrag of waehleSeminare(liste, query)) {
        const seminar = werteSeminarAus(eintrag, await ladeTerminDaten(sitzung.page, this.cfg, eintrag.id), query);
        if (seminar) seminare.push(seminar);
      }
      return { gruppen, seminare };
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs };
    const trainingsteil = training(lauf.wert.gruppen, query);
    const summe = summen(trainingsteil, lauf.wert.seminare);
    this.log.info("Ausbildungsstunden gelesen", { jahr: query.jahr, seminare: summe.seminare, ohneStunden: summe.ohneStunden, durationMs });
    return { ok: true, jahr: query.jahr, ...zeitraum(query), training: trainingsteil, seminare: lauf.wert.seminare, summe, durationMs };
  }

  async emails(query: EmailsQuery): Promise<EmailsResult> {
    const started = Date.now();
    const lauf = await this.imIsc("E-Mail-Adressen konnten nicht gelesen werden", async (sitzung) => {
      sitzung.step = "kontakt";
      return this.leseKontakte(sitzung.page, query.personUids);
    });
    const durationMs = Date.now() - started;
    if (!lauf.ok) return { ok: false, ...lauf.bericht, durationMs };
    const kontakte = lauf.wert;
    this.log.info("Kontakte gelesen", { personen: kontakte.length, ohneEmail: kontakte.filter((k) => k.emails.length === 0).length, durationMs });
    return { ok: true, kontakte, durationMs };
  }

  private async imIsc<T>(fehlertext: string, arbeit: (sitzung: Sitzung) => Promise<T>): Promise<{ ok: true; wert: T } | { ok: false; bericht: Fehlerbericht }> {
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
        return arbeit(sitzung);
      },
    );
    if (lauf.ok) return lauf;
    const bericht = fehlerbericht(lauf, this.log);
    this.log.error(fehlertext, { step: bericht.step, errorCode: bericht.errorCode });
    return { ok: false, bericht };
  }

  private async leseKontakte(page: Page, personUids: readonly number[]): Promise<Kontakt[]> {
    const kontakte: Kontakt[] = [];
    for (const personUid of personUids) {
      try {
        kontakte.push({ personUid, emails: await ladeEmails(page, this.cfg, personUid) });
      } catch (error) {
        this.log.warn("Kontakt der Person nicht lesbar", { errorName: error instanceof Error ? error.name : "unbekannt" });
        kontakte.push({ personUid, emails: [], emailFehler: true, errorCode: errorCodeOf(error) });
      }
    }
    return kontakte;
  }
}
