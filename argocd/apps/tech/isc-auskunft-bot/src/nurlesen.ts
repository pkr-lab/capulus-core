import type { BrowserContext } from "playwright";
import { istLesend, sperreAnfragen, type Logger } from "./basis.js";

export { istLesend };

export function sperreSchreibzugriffe(context: BrowserContext, log: Logger): Promise<() => number> {
  return sperreAnfragen(context, log, istLesend);
}
