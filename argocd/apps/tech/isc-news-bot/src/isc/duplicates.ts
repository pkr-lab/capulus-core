import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError } from "../basis.js";
import { finderUrl } from "./selectors.js";
import { normalizeForComparison } from "../text.js";

export async function sucheNews(page: Page, cfg: Config, needle: string, step: string): Promise<Array<[string, number]>> {
  const response = await page.context().request.get(finderUrl(cfg.iscBaseUrl, cfg.gliederungEdv, needle), {
    timeout: cfg.stepTimeoutMs,
  });
  if (!response.ok()) {
    throw new IscBotError("FORM_CHANGED", `News-Suche fehlgeschlagen (HTTP ${response.status()})`, { step });
  }
  const data: unknown = await response.json().catch(() => undefined);
  if (!Array.isArray(data)) {
    throw new IscBotError("FORM_CHANGED", "News-Suche lieferte ein unerwartetes Format", { step });
  }
  return data.flatMap((entry): Array<[string, number]> => {
    if (!Array.isArray(entry) || typeof entry[0] !== "string") return [];
    const id = Number(entry[1]);
    return Number.isInteger(id) && id > 0 ? [[entry[0], id]] : [];
  });
}

export async function findDuplicate(page: Page, cfg: Config, title: string, step = "duplicate"): Promise<number | undefined> {
  const needle = title.replace(/\s+/g, " ").trim();
  if (needle.length < 3) return undefined;
  for (const [titel, id] of await sucheNews(page, cfg, needle, step)) {
    if (normalizeForComparison(titel) === normalizeForComparison(needle)) return id;
  }
  return undefined;
}
