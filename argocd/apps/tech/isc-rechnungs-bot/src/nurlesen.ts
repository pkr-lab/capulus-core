import type { BrowserContext } from "playwright";
import type { Logger } from "./basis.js";

const LESENDE_AKTIONEN = new Set(["edit", "list", "offenetn", "seminarAdminList"]);

export function istLesend(methode: string, url: string): boolean {
  if (methode !== "GET" && methode !== "HEAD") return false;
  const { searchParams } = new URL(url);
  if (searchParams.has("actionMain")) return false;
  return searchParams.getAll("action").every((action) => LESENDE_AKTIONEN.has(action));
}

export async function sperreSchreibzugriffe(context: BrowserContext, log: Logger): Promise<() => number> {
  let blockiert = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (istLesend(request.method(), request.url())) return route.continue();
    blockiert += 1;
    log.info("Schreibzugriff blockiert", { method: request.method(), path: new URL(request.url()).pathname });
    return route.abort("blockedbyclient");
  });
  return () => blockiert;
}
