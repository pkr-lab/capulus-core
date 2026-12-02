import { IscBotError } from "../errors.js";
import { SEL } from "./selectors.js";
export function isPlaywrightTimeout(error) {
    return error instanceof Error && error.name === "TimeoutError";
}
export async function requireAttached(locator, timeoutMs, what, step) {
    try {
        await locator.first().waitFor({ state: "attached", timeout: timeoutMs });
    }
    catch (error) {
        if (isPlaywrightTimeout(error)) {
            throw new IscBotError("FORM_CHANGED", `Element nicht gefunden: ${what}`, { step });
        }
        throw error;
    }
}
export async function requireVisible(locator, timeoutMs, what, step) {
    try {
        await locator.first().waitFor({ state: "visible", timeout: timeoutMs });
    }
    catch (error) {
        if (isPlaywrightTimeout(error)) {
            throw new IscBotError("FORM_CHANGED", `Element nicht sichtbar: ${what}`, { step });
        }
        throw error;
    }
}
export async function waitForFirst(locators, timeoutMs) {
    const attempts = locators.map((locator, index) => locator
        .first()
        .waitFor({ state: "visible", timeout: timeoutMs })
        .then(() => index));
    try {
        return await Promise.any(attempts);
    }
    catch {
        return -1;
    }
}
export async function fillField(page, selector, value, timeoutMs, step) {
    const locator = page.locator(selector);
    await requireVisible(locator, timeoutMs, selector, step);
    await locator.first().fill(value, { timeout: timeoutMs });
}
export async function selectOptionValue(page, selector, value, timeoutMs, step) {
    const locator = page.locator(selector);
    await requireAttached(locator, timeoutMs, selector, step);
    await locator.first().selectOption(value, { timeout: timeoutMs });
}
export async function logoutQuietly(page) {
    if (!page || page.isClosed())
        return;
    try {
        const logout = page.locator(SEL.logout);
        if ((await logout.count()) > 0) {
            await logout.first().click({ timeout: 5000 });
        }
    }
    catch {
        return;
    }
}
