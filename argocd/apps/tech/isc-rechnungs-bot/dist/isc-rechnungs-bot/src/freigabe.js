import { IscBotError } from "./basis.js";
export function pruefeFreigabe(cfg, seminarId, step = "freigabe") {
    if (!/^\d{1,12}$/.test(seminarId) || !cfg.seminarIds.includes(seminarId)) {
        throw new IscBotError("SEMINAR_NOT_ALLOWED", `Seminar ${seminarId} ist nicht freigeschaltet (SEMINAR_IDS)`, { step });
    }
    return seminarId;
}
export function pruefeSeite(page, cfg, seminarId, step) {
    pruefeFreigabe(cfg, seminarId, step);
    const url = new URL(page.url());
    const id = url.searchParams.get("id");
    if (id !== null && id !== seminarId) {
        throw new IscBotError("SEMINAR_NOT_ALLOWED", `Geöffnete Seite gehört zu Seminar ${id}, erwartet ${seminarId}`, { step });
    }
}
