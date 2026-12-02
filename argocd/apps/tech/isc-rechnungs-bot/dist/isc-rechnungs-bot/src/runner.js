import { IscBotError, ensureGliederung, isPlaywrightTimeout, launchChromium, login, logoutQuietly, withDeadline, } from "./basis.js";
import { jetztBerlin, tagAlsText } from "./datum.js";
import { alterStatus, anzeigeName, brauchtDetail, entscheide, istNachruecker, STATUS_ERINNERUNG, } from "./domain.js";
import { pruefeFreigabe } from "./freigabe.js";
import { ladeDetail, ladeRechnungen, ladeSeminarStand } from "./isc/lesen.js";
import { legeRechnungAn, setzeStatus, setzeZahlungsziel } from "./isc/schreiben.js";
export { launchChromium };
const AUSZUFUEHREN = ["rechnung_und_bestaetigung", "bestaetigung", "erinnerung", "mahnung"];
function errorCodeOf(error) {
    if (error instanceof IscBotError)
        return error.code;
    if (isPlaywrightTimeout(error))
        return "TIMEOUT";
    return "INTERNAL";
}
function stempel(jetzt) {
    const stunden = Math.floor((jetzt.minuten % 1440) / 60);
    const minuten = Math.floor(jetzt.minuten % 60);
    return `${tagAlsText(jetzt.tag)} ${String(stunden).padStart(2, "0")}:${String(minuten).padStart(2, "0")}`;
}
export class RechnungsRunner {
    cfg;
    launch;
    lock;
    log;
    now;
    constructor(cfg, launch, lock, log, now = () => new Date()) {
        this.cfg = cfg;
        this.launch = launch;
        this.lock = lock;
        this.log = log;
        this.now = now;
    }
    get regeln() {
        return {
            faelligVorBeginnTage: this.cfg.faelligVorBeginnTage,
            erinnerungNachTagen: this.cfg.erinnerungNachTagen,
            mahnfristTage: this.cfg.mahnfristTage,
        };
    }
    async lauf(request) {
        const started = Date.now();
        pruefeFreigabe(this.cfg, request.seminarId);
        const releaseLock = await this.lock.acquire();
        const state = { step: "start" };
        const jetzt = request.stichtag ?? jetztBerlin(this.now());
        let browser;
        let context;
        let page;
        try {
            browser = await this.launch();
            context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 900 }, acceptDownloads: false });
            page = await context.newPage();
            page.setDefaultTimeout(this.cfg.stepTimeoutMs);
            const livePage = page;
            return await withDeadline(this.durchlauf(livePage, request, jetzt, state, started), this.cfg.laufTimeoutMs);
        }
        catch (error) {
            return this.fehlschlag(error, state.step, request, jetzt, started);
        }
        finally {
            await withDeadline(logoutQuietly(page), 5000).catch(() => undefined);
            await context?.close().catch(() => undefined);
            await browser?.close().catch(() => undefined);
            releaseLock();
        }
    }
    async durchlauf(page, request, jetzt, state, started) {
        const { seminarId, dryRun } = request;
        state.step = "login";
        await login(page, this.cfg);
        state.step = "gliederung";
        await ensureGliederung(page, this.cfg);
        state.step = "liste";
        const stand = await ladeSeminarStand(page, this.cfg, seminarId);
        const { seminar } = stand;
        const details = new Map();
        const berichte = [];
        const lesefehler = new Set();
        for (const teilnehmer of stand.teilnehmer) {
            if (!brauchtDetail(teilnehmer))
                continue;
            state.step = "detail";
            try {
                details.set(teilnehmer.anmNr, await ladeDetail(page, this.cfg, seminarId, teilnehmer.anmNr));
            }
            catch (error) {
                lesefehler.add(teilnehmer.anmNr);
                berichte.push(this.fehlerBericht(teilnehmer, error));
            }
        }
        let rechnungen = [];
        if ([...details.values()].some((detail) => detail.rechnungsNummern.length > 0)) {
            state.step = "rechnungen";
            rechnungen = await ladeRechnungen(page, this.cfg, seminarId, seminar.beginn.j);
        }
        const eintraege = [];
        for (const teilnehmer of stand.teilnehmer) {
            if (lesefehler.has(teilnehmer.anmNr))
                continue;
            const plan = entscheide({ seminar, teilnehmer, detail: details.get(teilnehmer.anmNr), rechnungen, jetzt, regeln: this.regeln });
            const bericht = this.planBericht(teilnehmer, plan);
            eintraege.push({ teilnehmer, plan, bericht });
            berichte.push(bericht);
            this.protokoll(seminarId, bericht, dryRun);
        }
        let zurueckgesetzt;
        if (!dryRun) {
            state.step = "ausfuehren";
            zurueckgesetzt = await this.fuehreAus(page, seminarId, seminar, eintraege, rechnungen, jetzt);
        }
        const zaehler = { geplant: 0, ausgefuehrt: 0, uebersprungen: 0, manuell: 0, fehler: 0 };
        for (const bericht of berichte)
            zaehler[bericht.ergebnis] += 1;
        const durationMs = Date.now() - started;
        this.log.info("Lauf abgeschlossen", { seminarId, dryRun, ...zaehler, durationMs });
        return {
            ok: true,
            dryRun,
            seminarId,
            stichtag: stempel(jetzt),
            meldeschlussVorbei: istNachruecker(seminar, jetzt),
            zahlungszielSeminar: seminar.zahlungsziel,
            ...(zurueckgesetzt !== undefined ? { zahlungszielZurueckgesetzt: zurueckgesetzt } : {}),
            zaehler,
            aktionen: berichte,
            durationMs,
        };
    }
    planBericht(teilnehmer, plan) {
        const ergebnis = plan.aktion === "keine" ? "uebersprungen" : plan.aktion === "manuell" ? "manuell" : "geplant";
        return {
            anmNr: teilnehmer.anmNr,
            teilnehmer: anzeigeName(teilnehmer),
            aktion: plan.aktion,
            ergebnis,
            alterStatus: alterStatus(teilnehmer),
            ...(plan.status ? { neuerStatus: plan.status.name } : {}),
            ...(plan.zahlungsziel !== undefined ? { zahlungsziel: plan.zahlungsziel } : {}),
            nachruecker: plan.nachruecker,
            grund: plan.grund,
        };
    }
    fehlerBericht(teilnehmer, error) {
        const code = errorCodeOf(error);
        const text = this.log.redact(error instanceof Error ? error.message : String(error));
        this.log.error("Teilnehmer konnte nicht gelesen werden", { anmNr: teilnehmer.anmNr, errorCode: code });
        return {
            anmNr: teilnehmer.anmNr,
            teilnehmer: anzeigeName(teilnehmer),
            aktion: "keine",
            ergebnis: "fehler",
            alterStatus: alterStatus(teilnehmer),
            nachruecker: false,
            grund: "Details nicht lesbar",
            errorCode: code,
            fehler: text,
        };
    }
    protokoll(seminarId, bericht, dryRun) {
        this.log.info("Aktion", {
            seminarId,
            anmNr: bericht.anmNr,
            aktion: bericht.aktion,
            ergebnis: bericht.ergebnis,
            neuerStatus: bericht.neuerStatus ?? null,
            zahlungsziel: bericht.zahlungsziel ?? null,
            dryRun,
        });
    }
    async fuehreAus(page, seminarId, seminar, eintraege, rechnungen, jetzt) {
        const original = seminar.zahlungsziel;
        const ziel = { aktuell: original };
        let zurueckgesetzt = true;
        try {
            for (const eintrag of eintraege) {
                if (!AUSZUFUEHREN.includes(eintrag.plan.aktion))
                    continue;
                try {
                    await this.fuehreEinzelnAus(page, seminarId, eintrag, rechnungen, jetzt, ziel);
                    eintrag.bericht.ergebnis = "ausgefuehrt";
                }
                catch (error) {
                    const code = errorCodeOf(error);
                    eintrag.bericht.ergebnis = code === "STATE_CHANGED" ? "uebersprungen" : "fehler";
                    eintrag.bericht.errorCode = code;
                    eintrag.bericht.fehler = this.log.redact(error instanceof Error ? error.message : String(error));
                    if (code === "STATE_CHANGED")
                        eintrag.bericht.grund = `Stand im ISC hat sich geändert: ${eintrag.bericht.fehler}`;
                }
                this.protokoll(seminarId, eintrag.bericht, false);
            }
        }
        finally {
            if (ziel.aktuell !== original) {
                try {
                    await setzeZahlungsziel(page, this.cfg, seminarId, original, "zahlungsziel-zurueck");
                    this.log.info("Zahlungsziel zurückgesetzt", { seminarId, zahlungsziel: original });
                }
                catch (error) {
                    zurueckgesetzt = false;
                    this.log.error("Zahlungsziel konnte nicht zurückgesetzt werden", { seminarId, zahlungsziel: original, errorCode: errorCodeOf(error) });
                }
            }
        }
        return zurueckgesetzt;
    }
    async fuehreEinzelnAus(page, seminarId, eintrag, rechnungen, jetzt, ziel) {
        const { teilnehmer, plan } = eintrag;
        const cfg = this.cfg;
        const frisch = await ladeSeminarStand(page, cfg, seminarId, "pruefen");
        const aktuell = frisch.teilnehmer.find((kandidat) => kandidat.anmNr === teilnehmer.anmNr);
        if (!aktuell)
            throw new IscBotError("STATE_CHANGED", "Teilnehmer steht nicht mehr in der Liste", { step: "pruefen" });
        const detail = brauchtDetail(aktuell) ? await ladeDetail(page, cfg, seminarId, aktuell.anmNr, "pruefen-detail") : undefined;
        const neuerPlan = entscheide({ seminar: frisch.seminar, teilnehmer: aktuell, detail, rechnungen, jetzt, regeln: this.regeln });
        if (neuerPlan.aktion !== plan.aktion) {
            throw new IscBotError("STATE_CHANGED", `geplant ${plan.aktion}, jetzt ${neuerPlan.aktion}`, { step: "pruefen" });
        }
        const vorherigeErinnerungen = detail ? detail.historie.filter((eintragHistorie) => eintragHistorie.status === STATUS_ERINNERUNG.name).length : 0;
        if (plan.rechnungAnlegen) {
            if (plan.zahlungsziel !== undefined && ziel.aktuell !== plan.zahlungsziel) {
                await setzeZahlungsziel(page, cfg, seminarId, plan.zahlungsziel);
                ziel.aktuell = plan.zahlungsziel;
                this.log.info("Zahlungsziel gesetzt", { seminarId, anmNr: teilnehmer.anmNr, zahlungsziel: plan.zahlungsziel });
            }
            await legeRechnungAn(page, cfg, seminarId, teilnehmer.anmNr);
            const nachher = await ladeDetail(page, cfg, seminarId, teilnehmer.anmNr, "rechnung-pruefen");
            if (nachher.rechnungsNummern.length === 0) {
                throw new IscBotError("SAVE_UNCONFIRMED", "Rechnung wurde nicht angelegt", { step: "rechnung-anlegen" });
            }
            this.log.info("Rechnung angelegt", { seminarId, anmNr: teilnehmer.anmNr });
        }
        if (!plan.status)
            return;
        const mail = plan.aktion === "erinnerung" || plan.aktion === "mahnung" ? true : cfg.statusMail;
        await setzeStatus(page, cfg, seminarId, teilnehmer.anmNr, plan.status.id, mail);
        if (plan.aktion === "erinnerung" || plan.aktion === "mahnung") {
            const nachher = await ladeDetail(page, cfg, seminarId, teilnehmer.anmNr, "status-pruefen");
            const jetztAnzahl = nachher.historie.filter((eintragHistorie) => eintragHistorie.status === STATUS_ERINNERUNG.name).length;
            if (jetztAnzahl !== vorherigeErinnerungen + 1) {
                throw new IscBotError("SAVE_UNCONFIRMED", "Zahlungserinnerung steht nicht in der Statushistorie", { step: "status" });
            }
            return;
        }
        const nachher = await ladeSeminarStand(page, cfg, seminarId, "status-pruefen");
        if (!nachher.teilnehmer.find((kandidat) => kandidat.anmNr === teilnehmer.anmNr)?.verwalter) {
            throw new IscBotError("SAVE_UNCONFIRMED", "Bestätigung durch Verwalter ist in der Liste nicht sichtbar", { step: "status" });
        }
    }
    fehlschlag(error, step, request, jetzt, started) {
        const durationMs = Date.now() - started;
        const code = errorCodeOf(error);
        const iscError = error instanceof IscBotError ? error : undefined;
        const errorStep = iscError?.step ?? step;
        const message = this.log.redact(error instanceof Error ? error.message : String(error));
        this.log.error("Lauf fehlgeschlagen", { seminarId: request.seminarId, errorCode: code, step: errorStep, dryRun: request.dryRun, durationMs });
        return {
            ok: false,
            dryRun: request.dryRun,
            seminarId: request.seminarId,
            stichtag: stempel(jetzt),
            aktionen: [],
            errorCode: code,
            step: errorStep,
            error: message,
            ...(iscError && iscError.details.length > 0 ? { details: iscError.details } : {}),
            durationMs,
        };
    }
}
