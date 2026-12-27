import type { Page } from "playwright";
import { OHNE_SERVICEWORKER, anmelden, fehlerbericht, imBrowser, meldung, sperreAnfragen, type BrowserLauncher } from "./browser.js";
import { IscBotError, errorCodeOf, type ErrorCode } from "./errors.js";
import { ladeSeminare, ladeZeilen, type Seminar } from "./isc/seminar.js";
import type { IscSessionConfig } from "./isc/session.js";
import { ladeUrkundenListe } from "./isc/urkunden.js";
import type { Logger } from "./logger.js";
import type { RunLock } from "./mutex.js";
import type { Route } from "./server.js";
import { normalisiereUrkunde } from "./urkunden.js";

const GESAMT_TIMEOUT_MS = 600_000;
const LESENDE_AKTIONEN = new Set(["edit", "new", "list", "offenetn", "seminarAdminList", "loadpersonlist"]);
const LESENDE_POSTS = new Set(["loadpersonlist", "loadpersonlocation"]);

export type PruefStatus = "ok" | "fehler" | "uebersprungen";
export type PruefSchritt = { name: string; status: PruefStatus; errorCode?: ErrorCode; meldung?: string; durationMs: number };
export type PruefErgebnis = {
  ok: boolean;
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  schritte: PruefSchritt[];
  blockiert: string[];
  durationMs: number;
};

export type Uebersprungen = { uebersprungen: string };
export type Pruefschritt = { name: string; pruefe: (page: Page) => Promise<Uebersprungen | void> };
export type Erlaubt = (methode: string, url: string, body: string | null) => boolean;

export type PruefOptionen = {
  cfg: IscSessionConfig;
  launch: BrowserLauncher;
  lock: RunLock;
  log: Logger;
  erlaubt: Erlaubt;
  schritte: Pruefschritt[];
};

export function nurLesend(dienste: string[] = []): Erlaubt {
  return (methode, url, body) => {
    const { searchParams } = new URL(url);
    if (searchParams.has("actionMain")) return false;
    const aktionen = searchParams.getAll("action");
    if (methode === "GET" || methode === "HEAD") return aktionen.every((aktion) => LESENDE_AKTIONEN.has(aktion));
    if (methode !== "POST") return false;
    if (LESENDE_POSTS.has(aktionen.join())) return true;
    return dienste.some((dienst) => `${url} ${body ?? ""}`.includes(dienst));
  };
}

function beschreibe(methode: string, url: string): string {
  const { pathname, searchParams } = new URL(url);
  const teile = ["page", "action", "actionMain"].flatMap((name) => (searchParams.has(name) ? [`${name}=${searchParams.get(name)}`] : []));
  return `${methode} ${pathname}${teile.length > 0 ? `?${teile.join("&")}` : ""}`;
}

export async function pruefeIsc({ cfg, launch, lock, log, erlaubt, schritte }: PruefOptionen): Promise<PruefErgebnis> {
  const started = Date.now();
  const ergebnisse: PruefSchritt[] = [];
  const blockiert = new Set<string>();
  const stand = () => ({ schritte: ergebnisse, blockiert: [...blockiert], durationMs: Date.now() - started });

  const lauf = await imBrowser(
    { launch, lock, timeoutMs: GESAMT_TIMEOUT_MS, stepTimeoutMs: cfg.stepTimeoutMs, kontext: OHNE_SERVICEWORKER },
    async (sitzung) => {
      await anmelden(sitzung, cfg);
      await sperreAnfragen(sitzung.context, log, (methode, url, body) => {
        const ok = erlaubt(methode, url, body);
        if (!ok) blockiert.add(beschreibe(methode, url));
        return ok;
      });
      for (const schritt of schritte) {
        sitzung.step = schritt.name;
        const begonnen = Date.now();
        try {
          const ergebnis = await schritt.pruefe(sitzung.page);
          ergebnisse.push({
            name: schritt.name,
            ...(ergebnis ? { status: "uebersprungen", meldung: ergebnis.uebersprungen } : { status: "ok" }),
            durationMs: Date.now() - begonnen,
          });
        } catch (error) {
          const errorCode = errorCodeOf(error);
          ergebnisse.push({ name: schritt.name, status: "fehler", errorCode, meldung: meldung(error, log), durationMs: Date.now() - begonnen });
          log.error("Prüfschritt fehlgeschlagen", { step: schritt.name, errorCode });
        }
      }
    },
  );

  if (!lauf.ok) {
    const { errorCode, step, error } = fehlerbericht(lauf, log);
    log.error("Prüfung fehlgeschlagen", { step, errorCode });
    return { ok: false, errorCode, step, error, ...stand() };
  }
  const gescheitert = ergebnisse.filter((e) => e.status === "fehler");
  const erster = gescheitert[0];
  if (!erster) return { ok: true, ...stand() };
  const error = `${gescheitert.length} von ${ergebnisse.length} Prüfungen fehlgeschlagen`;
  return { ok: false, errorCode: erster.errorCode ?? "INTERNAL", step: erster.name, error, ...stand() };
}

export async function vorhanden(page: Page, selektoren: string[], timeoutMs: number): Promise<void> {
  const treffer = await Promise.all(
    selektoren.map((selektor) =>
      page
        .locator(selektor)
        .first()
        .waitFor({ state: "attached", timeout: timeoutMs })
        .then(() => undefined)
        .catch(() => selektor),
    ),
  );
  const fehlen = treffer.filter((selektor) => selektor !== undefined);
  if (fehlen.length > 0) throw new IscBotError("FORM_CHANGED", `Elemente fehlen: ${fehlen.join(", ")}`);
}

export function erwarte(bedingung: boolean, text: string): asserts bedingung {
  if (!bedingung) throw new IscBotError("FORM_CHANGED", text);
}

export function seminarSchritte(
  cfg: IscSessionConfig & { listeSettleMs: number },
  detail: (page: Page, seminarId: string, anmNr: string) => Promise<void>,
): Pruefschritt[] {
  let seminare: Seminar[] = [];
  let teilnehmer: { seminarId: string; anmNr: string } | undefined;
  return [
    {
      name: "seminarliste",
      pruefe: async (page) => {
        const jahr = new Date().getFullYear();
        seminare = await ladeSeminare(page, cfg, [jahr, jahr + 1]);
        erwarte(seminare.length > 0, "Seminarliste ist leer");
      },
    },
    {
      name: "teilnehmerliste",
      pruefe: async (page) => {
        const seminar = seminare.find((s) => s.anmeldungen > 0);
        if (!seminar) return { uebersprungen: "kein Seminar mit Anmeldungen" };
        const zeile = (await ladeZeilen(page, cfg, seminar.id))[0];
        erwarte(zeile !== undefined, "Teilnehmerliste ist trotz Anmeldungen leer");
        teilnehmer = { seminarId: seminar.id, anmNr: zeile.anmNr };
      },
    },
    {
      name: "teilnehmerseite",
      pruefe: async (page) => {
        if (!teilnehmer) return { uebersprungen: "kein Teilnehmer gefunden" };
        await detail(page, teilnehmer.seminarId, teilnehmer.anmNr);
      },
    },
  ];
}

export function urkundenSchritte(cfg: IscSessionConfig, detail: (page: Page, qualiUid: number) => Promise<void>): Pruefschritt[] {
  let uid: number | undefined;
  return [
    {
      name: "urkundenliste",
      pruefe: async (page) => {
        const jahr = new Date().getFullYear();
        let liste = await ladeUrkundenListe(page, cfg, String(jahr));
        if (liste.length === 0) liste = await ladeUrkundenListe(page, cfg, String(jahr - 1));
        erwarte(liste.length > 0, "Urkundenliste ist für dieses und letztes Jahr leer");
        const urkunden = liste.map(normalisiereUrkunde).filter((u) => u !== undefined);
        erwarte(urkunden.some((u) => u.poNr !== "" && u.name !== "" && u.pruefungAm !== ""), "Felder der Urkunden nicht erkannt");
        uid = Number(urkunden[0]!.uid);
      },
    },
    {
      name: "urkunde",
      pruefe: async (page) => {
        if (uid === undefined) return { uebersprungen: "keine Urkunde gefunden" };
        await detail(page, uid);
      },
    },
  ];
}

export function pruefRoute(pruefung: (() => Promise<PruefErgebnis>) | undefined): Record<string, Route> {
  return pruefung ? { "GET /pruefung": () => pruefung() } : {};
}
