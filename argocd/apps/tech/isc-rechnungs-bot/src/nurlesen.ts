import type { BrowserContext } from "playwright";
import type { Logger } from "./basis.js";

export function istLesend(methode: string, url: string): boolean {
  if (methode !== "GET" && methode !== "HEAD") return false;
  return !new URL(url).searchParams.has("actionMain");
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
