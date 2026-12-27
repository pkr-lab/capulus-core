import type { BrowserContext } from "playwright";
import { istLesend, sperreAnfragen, type Logger } from "./basis.js";

export function istErlaubtesAbhaken(methode: string, url: string, body: string | null, anmNrn: ReadonlySet<string>): boolean {
  if (methode !== "POST") return false;
  const { pathname, searchParams } = new URL(url);
  if (pathname !== "/apps/seminar" || [...searchParams.keys()].join() !== "page" || searchParams.get("page") !== "restNachweise") return false;
  const felder = new URLSearchParams(body ?? "");
  const erwartet = ["anm_nr", "beschreibung", "isErfuellt", "lid", "mailOption", "vor_id"];
  if ([...felder.keys()].sort().join() !== erwartet.join()) return false;
  return (
    felder.get("isErfuellt") === "1" &&
    felder.get("mailOption") === "none" &&
    anmNrn.has(felder.get("anm_nr")!) &&
    /^\d{1,12}$/.test(felder.get("lid")!) &&
    /^\d{1,12}$/.test(felder.get("vor_id")!)
  );
}

export async function sperre(context: BrowserContext, log: Logger, freigegeben: ReadonlySet<string>): Promise<void> {
  await sperreAnfragen(context, log, (methode, url, body) => istLesend(methode, url) || istErlaubtesAbhaken(methode, url, body, freigegeben));
}
