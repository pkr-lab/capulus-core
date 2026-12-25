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
import { PLATZHALTER_DATUM, teileEin, type Gruppe, type Person } from "./einteilung.js";
import { ladeDuplikate, leseVergleich, oeffneVergleich } from "./isc/lesen.js";
import { loescheEintrag, loeschePerson, verschiebeAlles } from "./isc/schreiben.js";
import type { Auftrag } from "./validation.js";
import { amDuplikat, fingerabdruck, offeneEintraege, platzhalter, sperren, widersprueche, type FeldWert } from "./vergleich.js";
import { sperreSchreibzugriffe, type Freigabe } from "./waechter.js";

export { launchChromium, type BrowserLauncher };

type Fehlschlag = { ok: false; errorCode: ErrorCode; error: string; step: string; durationMs: number };

export type DuplikateResult =
  | { ok: true; gelesen: number; ignoriert: number; sicher: Gruppe[]; pruefen: Gruppe[]; durationMs: number }
  | Fehlschlag;

export type Status = "geplant" | "abgelehnt" | "zusammengefuehrt" | "teilweise";

export type MergeBericht = {
  ok: true;
  status: Status;
  testlauf: boolean;
  original: string;
  duplikat: string;
  name?: string;
  stand?: string;
  gruende: string[];
  eintraege: FeldWert[];
  platzhalter: FeldWert[];
  offen: FeldWert[];
  durationMs: number;
};

export type MergeResult = MergeBericht | Fehlschlag;

export type AutomatikEintrag = MergeResult & { original: string; duplikat: string; name: string };

export type AutomatikResult =
  | {
      ok: true;
      testlauf: boolean;
      gelesen: number;
      ergebnisse: AutomatikEintrag[];
      ausstehend: Gruppe[];
      pruefen: Gruppe[];
      abgebrochen: boolean;
      durationMs: number;
    }
  | Fehlschlag;

export type DuplikateApi = {
  automatik(auftrag: { testlauf: boolean }): Promise<AutomatikResult>;
  duplikate(): Promise<DuplikateResult>;
  zusammenfuehren(auftrag: Auftrag): Promise<MergeResult>;
};

export class DuplikateRunner implements DuplikateApi {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
  ) {}

  duplikate(): Promise<DuplikateResult> {
    return this.sitzung(undefined, async (page, state, started) => {
      state.step = "liste";
      const zeilen = await ladeDuplikate(page, this.cfg);
      const { kandidaten, pruefen, ignoriert } = teileEin(zeilen, this.cfg.gliederungName, this.cfg.platzhalterAnschriften);
      const sicher: Gruppe[] = [];
      for (const gruppe of kandidaten) {
        state.step = "vergleich";
        const [original, duplikat] = gruppe.personen.map((p) => p.id) as [string, string];
        const gruende = widersprueche(await oeffneVergleich(page, this.cfg, [original, duplikat]), original, duplikat);
        if (gruende.length === 0) sicher.push(gruppe);
        else pruefen.push({ ...gruppe, gruende });
      }
      this.log.info("Duplikate gelesen", { gelesen: zeilen.length, sicher: sicher.length, pruefen: pruefen.length });
      return { ok: true as const, gelesen: zeilen.length, ignoriert, sicher, pruefen, durationMs: Date.now() - started };
    });
  }

  async automatik({ testlauf }: { testlauf: boolean }): Promise<AutomatikResult> {
    const started = Date.now();
    const liste = await this.duplikate();
    if (!liste.ok) return liste;
    const ergebnisse: AutomatikEintrag[] = [];
    let abgebrochen = false;
    let bearbeitet = 0;
    for (const gruppe of liste.sicher) {
      const [original, duplikat] = gruppe.personen.map((p) => p.id) as [string, string];
      const probe = await this.zusammenfuehren({ original, duplikat, testlauf: true, stand: undefined });
      const ergebnis =
        testlauf || !probe.ok || probe.status !== "geplant"
          ? probe
          : await this.zusammenfuehren({ original, duplikat, testlauf: false, stand: probe.stand });
      bearbeitet += 1;
      ergebnisse.push({ ...ergebnis, original, duplikat, name: gruppe.personen[0]?.name ?? "" });
      if (!ergebnis.ok || ergebnis.status === "teilweise") {
        abgebrochen = true;
        break;
      }
    }
    return {
      ok: true,
      testlauf,
      gelesen: liste.gelesen,
      ergebnisse,
      ausstehend: liste.sicher.slice(bearbeitet),
      pruefen: liste.pruefen,
      abgebrochen,
      durationMs: Date.now() - started,
    };
  }

  zusammenfuehren(auftrag: Auftrag): Promise<MergeResult> {
    const { original, duplikat, testlauf } = auftrag;
    const freigabe = testlauf ? undefined : { original, duplikat, platzhalter: new Set<string>() };
    return this.sitzung(freigabe, async (page, state, started) => {
      const bericht = (status: Status, rest: Partial<MergeBericht> = {}): MergeBericht => {
        this.log.info("Zusammenführen", { status, testlauf, original, duplikat });
        return { ok: true, status, testlauf, original, duplikat, gruende: [], eintraege: [], platzhalter: [], offen: [], ...rest, durationMs: Date.now() - started };
      };

      state.step = "liste";
      const { kandidaten, pruefen } = teileEin(await ladeDuplikate(page, this.cfg), this.cfg.gliederungName, this.cfg.platzhalterAnschriften);
      const gruppe = [...kandidaten, ...pruefen].find((g) => [original, duplikat].every((id) => g.personen.some((p) => p.id === id)));
      if (!gruppe) return bericht("abgelehnt", { gruende: ["Die beiden Datensätze sind keine Duplikate mit gleichem Geburtsdatum"] });
      const paar = [original, duplikat].map((id) => gruppe.personen.find((p) => p.id === id)) as [Person, Person];
      const name = paar[0].name;
      const verboten: string[] = [];
      if (paar.some((p) => p.geburtsdatum === PLATZHALTER_DATUM || p.geburtsdatum === "")) verboten.push("Kein echtes Geburtsdatum");
      if (paar.some((p) => p.fremdeGliederung)) verboten.push("Mitglied in anderer Gliederung");
      if (verboten.length > 0) return bericht("abgelehnt", { name, gruende: verboten });

      state.step = "vergleich";
      let vorher = await oeffneVergleich(page, this.cfg, [original, duplikat]);
      const stand = fingerabdruck(vorher, original, duplikat);
      const weg = platzhalter(vorher, [original, duplikat], {
        mails: this.cfg.platzhalterMails,
        anschriften: this.cfg.platzhalterAnschriften,
      });
      const zuLoeschen = weg.map((p) => ({ feld: `${p.feld} ${p.person}`, wert: p.wert }));
      const bleibt = (e: FeldWert): boolean => !weg.some((p) => p.person === duplikat && e.feld === p.feld && e.wert === p.wert);
      const eintraege = amDuplikat(vorher, duplikat).filter(bleibt);
      const befund = { name, eintraege, platzhalter: zuLoeschen };
      const konflikte = widersprueche(vorher, original, duplikat);
      if (konflikte.length > 0) return bericht("abgelehnt", { ...befund, gruende: konflikte });
      if (testlauf) return bericht("geplant", { ...befund, stand });
      if (auftrag.stand !== stand) {
        return bericht("abgelehnt", { ...befund, gruende: ["Die Datensätze haben sich seit dem Testlauf geändert, bitte Testlauf wiederholen"] });
      }

      if (weg.length > 0) {
        state.step = "platzhalter";
        for (const p of weg) {
          freigabe?.platzhalter.add(`${p.person}:${p.feld}:${p.eintrag}`);
          await loescheEintrag(page, this.cfg, p.feld, p.person, p.eintrag);
          vorher = await oeffneVergleich(page, this.cfg, [original, duplikat]);
          if (vorher.felder[p.feld]?.[p.person]?.some((e) => e.id === p.eintrag)) {
            throw new IscBotError("SAVE_UNCONFIRMED", "Der Platzhalter steht noch im ISC", { step: "platzhalter" });
          }
        }
      }

      state.step = "verschieben";
      if (eintraege.length > 0) await verschiebeAlles(page, this.cfg, vorher.person1 === original ? "links" : "rechts");
      const nachher = eintraege.length > 0 ? await leseVergleich(page, this.cfg, [original, duplikat]) : vorher;
      const offen = [...offeneEintraege(nachher, original, duplikat), ...sperren(nachher, duplikat)];
      if (offen.length > 0 || !nachher.loeschbar[duplikat]) {
        const gruende = ["Das Duplikat wurde nicht gelöscht, Rest bitte im ISC von Hand prüfen"];
        return bericht("teilweise", { ...befund, gruende, offen });
      }

      state.step = "loeschen";
      await loeschePerson(page, this.cfg, duplikat);
      state.step = "kontrolle";
      if ((await ladeDuplikate(page, this.cfg)).some((z) => z.id === duplikat)) {
        throw new IscBotError("SAVE_UNCONFIRMED", "Das Duplikat steht nach dem Löschen noch in der Liste", { step: "kontrolle" });
      }
      return bericht("zusammengefuehrt", befund);
    });
  }

  private async sitzung<T extends { ok: true }>(
    freigabe: Freigabe | undefined,
    arbeit: (page: Page, state: { step: string }, started: number) => Promise<T>,
  ): Promise<T | Fehlschlag> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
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
      const offen = context;
      const seite = page;
      return await withDeadline(
        (async () => {
          state.step = "login";
          await login(seite, this.cfg);
          state.step = "gliederung";
          await ensureGliederung(seite, this.cfg);
          await sperreSchreibzugriffe(offen, this.log, freigabe);
          return arbeit(seite, state, started);
        })(),
        this.cfg.laufTimeoutMs,
      );
    } catch (error) {
      const errorCode: ErrorCode = error instanceof IscBotError ? error.code : isPlaywrightTimeout(error) ? "TIMEOUT" : "INTERNAL";
      const step = (error instanceof IscBotError ? error.step : undefined) ?? state.step;
      this.log.error("Lauf fehlgeschlagen", { step, errorCode });
      return {
        ok: false,
        errorCode,
        error: this.log.redact(error instanceof Error ? error.message : String(error)),
        step,
        durationMs: Date.now() - started,
      };
    } finally {
      await context?.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
      await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      releaseLock();
    }
  }
}
