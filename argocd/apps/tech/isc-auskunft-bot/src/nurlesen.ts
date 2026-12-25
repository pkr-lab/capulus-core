import type { BrowserContext } from "playwright";
import type { Logger } from "./basis.js";

const ERLAUBT: Record<string, string | null> = {
  planung: null,
  restAdminUebersicht: "seminarAdminList",
  restPlanungTeilnehmer: null,
  restVoraussetzungen: "offenetn",
  restNachweise: "list",
};

export function istLesend(methode: string, url: string): boolean {
  if (methode !== "GET" && methode !== "HEAD") return false;
  const { pathname, searchParams } = new URL(url);
  if (searchParams.has("actionMain")) return false;
  const aktionen = searchParams.getAll("action");
  if (!/^\/apps(\/|$)/.test(pathname)) return aktionen.length === 0;
  if (pathname !== "/apps/seminar") return false;
  const seiten = searchParams.getAll("page");
  const seite = seiten.length === 1 ? seiten[0]! : "";
  if (!Object.hasOwn(ERLAUBT, seite)) return false;
  const erwartet = ERLAUBT[seite];
  return erwartet === null ? aktionen.length === 0 : aktionen.length === 1 && aktionen[0] === erwartet;
}

export async function sperreSchreibzugriffe(context: BrowserContext, log: Logger): Promise<() => number> {
  let blockiert = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (istLesend(request.method(), request.url())) return route.continue();
    blockiert += 1;
    log.info("Zugriff blockiert", { method: request.method(), path: new URL(request.url()).pathname });
    return route.abort("blockedbyclient");
  });
  return () => blockiert;
}
