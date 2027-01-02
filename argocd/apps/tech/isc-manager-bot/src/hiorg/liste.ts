import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, clickAndSettle } from "../basis.js";

export type HiorgPerson = { nachname: string; vorname: string };

const HIORG = {
  user: "#username",
  password: "#password",
  submit: 'button[name="submit"]',
  rows: "table tr",
  total: /(\d+)\s+Einträge angezeigt/,
} as const;

export async function hiorgLogin(page: Page, cfg: Config): Promise<void> {
  const step = "hiorg-login";
  if (!cfg.hiorgUsername || !cfg.hiorgPassword) {
    throw new IscBotError("LOGIN_FAILED", "Keine Zugangsdaten für HiOrg hinterlegt (HIORG_USERNAME, HIORG_PASSWORD)", { step });
  }
  await page.goto(`${cfg.hiorgBaseUrl}/login.php?ov=${encodeURIComponent(cfg.hiorgOv)}`, { waitUntil: "domcontentloaded" });
  await page.locator(HIORG.user).fill(cfg.hiorgUsername, { timeout: cfg.stepTimeoutMs });
  await page.locator(HIORG.password).fill(cfg.hiorgPassword, { timeout: cfg.stepTimeoutMs });
  await clickAndSettle(page, () => page.locator(HIORG.submit).click({ timeout: cfg.stepTimeoutMs }));
  if ((await page.locator(HIORG.password).count()) > 0) {
    throw new IscBotError("LOGIN_FAILED", "Anmeldung bei HiOrg abgelehnt: Login-Formular ist weiterhin sichtbar", { step });
  }
}

export async function hiorgMitglieder(page: Page, cfg: Config): Promise<HiorgPerson[]> {
  const step = "hiorg-liste";
  await page.goto(`${cfg.hiorgBaseUrl}/adrliste.php?fm=1`, { waitUntil: "domcontentloaded" });
  const persons = await page.locator(HIORG.rows).evaluateAll((rows) => {
    const cells = (row: Element) => Array.from(row.querySelectorAll(":scope > td, :scope > th")).map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim());
    const head = rows.find((row) => cells(row).includes("Name") && cells(row).includes("Vorname"));
    if (!head) return [];
    const columns = cells(head);
    const last = columns.indexOf("Name");
    const first = columns.indexOf("Vorname");
    const table = head.closest("table");
    return rows
      .filter((row) => row !== head && row.closest("table") === table)
      .map((row) => ({ nachname: cells(row)[last] ?? "", vorname: cells(row)[first] ?? "" }))
      .filter((person) => person.nachname !== "" && person.vorname !== "");
  });
  const total = HIORG.total.exec((await page.locator("body").innerText()).replace(/\s+/g, " "))?.[1];
  if (persons.length === 0 || (total !== undefined && Number(total) !== persons.length)) {
    throw new IscBotError("FORM_CHANGED", "Mitgliederliste von HiOrg nicht vollständig gelesen", {
      step,
      details: [`Gelesen: ${persons.length}, angezeigt: ${total ?? "unbekannt"}`],
    });
  }
  return persons;
}

export async function hiorgLogoutQuietly(page: Page | undefined, baseUrl: string): Promise<void> {
  if (!page || page.isClosed()) return;
  await page.goto(`${baseUrl}/logout.php`, { waitUntil: "domcontentloaded", timeout: 10_000 }).catch(() => undefined);
}
