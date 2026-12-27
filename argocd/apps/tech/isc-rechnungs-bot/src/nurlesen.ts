import type { BrowserContext } from "playwright";
import { sperreAnfragen, type Logger } from "./basis.js";

const LESENDE_AKTIONEN = new Set(["edit", "list", "offenetn", "seminarAdminList"]);

export function istLesend(methode: string, url: string): boolean {
  if (methode !== "GET" && methode !== "HEAD") return false;
  const { searchParams } = new URL(url);
  if (searchParams.has("actionMain")) return false;
  return searchParams.getAll("action").every((action) => LESENDE_AKTIONEN.has(action));
}

export function sperreSchreibzugriffe(context: BrowserContext, log: Logger): Promise<() => number> {
  return sperreAnfragen(context, log, istLesend);
}
