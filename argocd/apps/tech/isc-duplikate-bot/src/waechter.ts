import type { BrowserContext } from "playwright";
import type { Logger } from "./basis.js";

export type Freigabe = { original: string; duplikat: string; platzhalter: Set<string> };

const SEITE = "/apps/personen";
const GESPERRTE_PARAMETER = ["actionMain", "action"];

function istVergleich(params: URLSearchParams): boolean {
  const keys = [...params.keys()];
  return keys.length === 2 && keys.every((k) => k === "checkboxDuplikat[]");
}

function selbesPaar(a: string | null, b: string | null, freigabe: Freigabe): boolean {
  const paar = new Set([freigabe.original, freigabe.duplikat]);
  return a !== null && b !== null && a !== b && paar.has(a) && paar.has(b);
}

function istVerschieben(params: URLSearchParams, freigabe: Freigabe): boolean {
  const person1 = params.get("personUid1");
  const person2 = params.get("personUid2");
  if (!selbesPaar(person1, person2, freigabe)) return false;
  const richtung = person1 === freigabe.original ? "auto_move_left" : "auto_move_right";
  if (params.getAll("action").join() !== richtung) return false;
  return [...params.keys()].every((k) => ["personUid1", "personUid2", "action"].includes(k) || /^automove_person_[12]\[/.test(k));
}

function istLoeschen(params: URLSearchParams, freigabe: Freigabe): boolean {
  return (
    [...params.keys()].sort().join() === "del,newUid,uid" &&
    params.get("del") === "jepp" &&
    params.get("uid") === freigabe.duplikat &&
    params.get("newUid") === freigabe.original
  );
}

function istEintragLoeschen(params: URLSearchParams, freigabe: Freigabe): boolean {
  const seite = /^delete([12])$/.exec(params.get("action") ?? "")?.[1];
  if (!seite) return false;
  return ["kontakte", "adresse"].some((name) => {
    const feld = `person_${seite}[${name}]`;
    return (
      [...params.keys()].sort().join() === ["action", "format", feld, "personUid1", "personUid2"].sort().join() &&
      params.get("format") === "json" &&
      selbesPaar(params.get("personUid1"), params.get("personUid2"), freigabe) &&
      freigabe.platzhalter.has(`${params.get(`personUid${seite}`)}:${name}:${params.get(feld)}`)
    );
  });
}

export function istErlaubt(methode: string, url: string, body: string | null, freigabe: Freigabe | undefined): boolean {
  const { pathname, searchParams } = new URL(url);
  if (methode === "GET" || methode === "HEAD") return !GESPERRTE_PARAMETER.some((p) => searchParams.has(p));
  if (methode !== "POST" || pathname !== SEITE || body === null) return false;
  if ([...searchParams.keys()].length !== 1) return false;
  const params = new URLSearchParams(body);
  if (searchParams.get("page") === "duplikateService") return freigabe !== undefined && istEintragLoeschen(params, freigabe);
  if (searchParams.get("page") !== "duplikate") return false;
  if (istVergleich(params)) return true;
  if (!freigabe) return false;
  return istVerschieben(params, freigabe) || istLoeschen(params, freigabe);
}

export async function sperreSchreibzugriffe(context: BrowserContext, log: Logger, freigabe?: Freigabe): Promise<void> {
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (istErlaubt(request.method(), request.url(), request.postData(), freigabe)) return route.continue();
    log.info("Zugriff blockiert", { method: request.method(), path: new URL(request.url()).pathname });
    return route.abort("blockedbyclient");
  });
}
