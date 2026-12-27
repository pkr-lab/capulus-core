import type { Page } from "playwright";
import type { Config } from "../config.js";
import { clickAndSettle, ensureGliederung, login } from "../basis.js";
import { ISC } from "./selectors.js";

export { parseEdv } from "../basis.js";

export function iscLogin(page: Page, cfg: Config): Promise<void> {
  return login(page, cfg, "isc-login");
}

export function iscEnsureGliederung(page: Page, cfg: Config): Promise<void> {
  return ensureGliederung(page, cfg, "isc-gliederung");
}

async function closeModalQuietly(page: Page): Promise<void> {
  try {
    const open = page.locator(ISC.modal.open);
    if ((await open.count()) === 0) return;
    await open.first().locator(ISC.modal.close).first().click({ timeout: 2000 });
    await open.first().waitFor({ state: "detached", timeout: 2000 });
  } catch {
    return;
  }
}

export async function iscLogoutQuietly(page: Page | undefined): Promise<void> {
  if (!page || page.isClosed()) return;
  await closeModalQuietly(page);
  try {
    const logout = page.locator(ISC.logout);
    if ((await logout.count()) > 0) {
      await clickAndSettle(page, () => logout.first().click({ timeout: 5000 }), 5000);
    }
  } catch {
    return;
  }
}
