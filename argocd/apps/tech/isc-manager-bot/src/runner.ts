import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { Config } from "./config.js";
import { BotError, type ErrorCode } from "./errors.js";
import type { Logger } from "./logger.js";
import { RunLock } from "./mutex.js";
import { isPlaywrightTimeout } from "./pw.js";
import { scrubMessage } from "./text.js";
import { TotpSource } from "./totp.js";
import type { ParsedNewMembers, ParsedNewPersons, ParsedSync } from "./validation.js";
import { sewobeLogin, sewobeLogoutQuietly } from "./sewobe/session.js";
import { readPerson } from "./sewobe/person.js";
import { searchHits, searchTerm, selectHit } from "./sewobe/search.js";
import { iscEnsureGliederung, iscLogin, iscLogoutQuietly } from "./isc/session.js";
import {
  createPerson,
  loadByIdentity,
  loadCandidates,
  loadManagerIds,
  membershipOf,
  readCreateCountryOptions,
  readState,
  resolveCountry,
  saveAddress,
  saveContacts,
  saveGrunddaten,
  saveMembership,
} from "./isc/personen.js";
import { addToGroup, loadGroups, resolveGroup } from "./isc/training.js";
import { matchPerson } from "./sync/matching.js";
import { nextFreeNumber, planNewPerson, toNewTarget } from "./sync/neu.js";
import { toTarget } from "./sync/mapping.js";
import { planCreate, planUpdate } from "./sync/plan.js";
import type { FieldChange, Plan, SyncOutcome, Target } from "./sync/types.js";

export type BrowserLauncher = () => Promise<Browser>;

export const launchChromium: BrowserLauncher = () =>
  chromium.launch({ headless: true, chromiumSandbox: false, args: ["--disable-dev-shm-usage"] });

export type SyncResult = {
  ok: boolean;
  result: SyncOutcome;
  dryRun: boolean;
  changedFields?: string[];
  diff?: FieldChange[];
  warnings?: string[];
  reason?: string;
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type NewMember = {
  number: string;
  name: string;
  active: boolean;
};

export type NumberProbe = {
  number: string;
  hits: number;
  seen: string[];
};

export type NewMembersResult = {
  ok: boolean;
  after: string;
  highest: string;
  found: boolean;
  members: NewMember[];
  checked: number;
  probes: NumberProbe[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type NewPersonStatus = "angelegt" | "teilweise" | "geplant" | "vorhanden" | "fehler";

export type NewPersonResult = {
  vorname: string;
  nachname: string;
  status: NewPersonStatus;
  nummer?: string;
  gruppe?: string;
  warnings?: string[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
};

export type NewPersonsResult = {
  ok: boolean;
  dryRun: boolean;
  ergebnisse: NewPersonResult[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type SyncApi = {
  sync(request: ParsedSync): Promise<SyncResult>;
  newMembers(request: ParsedNewMembers): Promise<NewMembersResult>;
  newPersons(request: ParsedNewPersons): Promise<NewPersonsResult>;
};

const MAX_PROBES = 40;
const CLOSE_TIMEOUT_MS = 10_000;

type Sessions = {
  isc: Page;
  sewobe: Page;
};

type Outcome = {
  result: Exclude<SyncOutcome, "error">;
  changes: FieldChange[];
  warnings: string[];
  reason?: string;
};

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BotError("TIMEOUT", `Gesamt-Timeout von ${ms} ms überschritten`)), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof BotError) return error.code;
  if (isPlaywrightTimeout(error)) return "TIMEOUT";
  return "INTERNAL";
}

function safeMessage(error: unknown, step: string): string {
  if (error instanceof BotError) return scrubMessage(error.message);
  if (isPlaywrightTimeout(error)) return `Zeitüberschreitung im Schritt ${step}`;
  const name = error instanceof Error ? error.name : "unbekannt";
  return `Unerwarteter Fehler im Schritt ${step} (${name})`;
}

export class SyncRunner {
  constructor(
    private readonly cfg: Config,
    private readonly launch: BrowserLauncher,
    private readonly lock: RunLock,
    private readonly log: Logger,
    private readonly totp: TotpSource,
  ) {}

  async sync(request: ParsedSync): Promise<SyncResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    const state = { step: "start" };
    let browser: Browser | undefined;
    let iscContext: BrowserContext | undefined;
    let sewobeContext: BrowserContext | undefined;
    let sessions: Sessions | undefined;
    try {
      browser = await this.launch();
      const options = { locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 900 }, acceptDownloads: false };
      iscContext = await browser.newContext(options);
      sewobeContext = await browser.newContext(options);
      sessions = { isc: await iscContext.newPage(), sewobe: await sewobeContext.newPage() };
      sessions.isc.setDefaultTimeout(this.cfg.stepTimeoutMs);
      sessions.sewobe.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const outcome = await withDeadline(this.run(sessions, request, state), this.cfg.syncTimeoutMs);
      return this.success(outcome, request, started);
    } catch (error) {
      return this.failure(error, state.step, request, started);
    } finally {
      await this.cleanup(sessions?.isc, sessions?.sewobe, iscContext, sewobeContext, browser);
      releaseLock();
    }
  }

  async newMembers(request: ParsedNewMembers): Promise<NewMembersResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    const state = { step: "start" };
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    try {
      browser = await this.launch();
      context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 900 }, acceptDownloads: false });
      page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      const members = await withDeadline(this.probeNumbers(page, request, state), this.cfg.membersTimeoutMs);
      const durationMs = Date.now() - started;
      const highest = members.list.reduce((max, member) => (member.number > max ? member.number : max), request.after);
      this.log.info("Mitgliedsnummern geprüft", { checked: members.checked, foundCount: members.list.length, durationMs });
      return {
        ok: true,
        after: request.after,
        highest,
        found: members.list.length > 0,
        members: members.list,
        checked: members.checked,
        probes: members.probes,
        durationMs,
      };
    } catch (error) {
      const durationMs = Date.now() - started;
      const info = this.describeError(error, state.step);
      this.log.error("Prüfung auf neue Mitglieder fehlgeschlagen", { errorCode: info.code, step: info.step, durationMs });
      return {
        ok: false,
        after: request.after,
        highest: request.after,
        found: false,
        members: [],
        checked: 0,
        probes: [],
        errorCode: info.code,
        step: info.step,
        error: info.message,
        ...(info.details.length > 0 ? { details: info.details } : {}),
        durationMs,
      };
    } finally {
      await this.cleanup(undefined, page, undefined, context, browser);
      releaseLock();
    }
  }

  async newPersons(request: ParsedNewPersons): Promise<NewPersonsResult> {
    const started = Date.now();
    const releaseLock = await this.lock.acquire();
    const state = { step: "start" };
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    const ergebnisse: NewPersonResult[] = [];
    try {
      browser = await this.launch();
      context = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 1366, height: 900 }, acceptDownloads: false });
      page = await context.newPage();
      page.setDefaultTimeout(this.cfg.stepTimeoutMs);
      await withDeadline(this.createNewPersons(page, request, state, ergebnisse), this.cfg.membersTimeoutMs);
      const durationMs = Date.now() - started;
      this.log.info("Personen verarbeitet", {
        dryRun: request.dryRun,
        count: ergebnisse.length,
        createdCount: ergebnisse.filter((entry) => entry.status === "angelegt").length,
        durationMs,
      });
      return { ok: true, dryRun: request.dryRun, ergebnisse, durationMs };
    } catch (error) {
      const durationMs = Date.now() - started;
      const info = this.describeError(error, state.step);
      this.log.error("Personen anlegen fehlgeschlagen", { errorCode: info.code, step: info.step, durationMs });
      return {
        ok: false,
        dryRun: request.dryRun,
        ergebnisse,
        errorCode: info.code,
        step: info.step,
        error: info.message,
        ...(info.details.length > 0 ? { details: info.details } : {}),
        durationMs,
      };
    } finally {
      await this.cleanup(page, undefined, context, undefined, browser);
      releaseLock();
    }
  }

  private async createNewPersons(page: Page, request: ParsedNewPersons, state: { step: string }, results: NewPersonResult[]): Promise<void> {
    const cfg = this.cfg;
    state.step = "isc-login";
    await iscLogin(page, cfg);
    state.step = "isc-gliederung";
    await iscEnsureGliederung(page, cfg);
    state.step = "nummer";
    const used = await loadManagerIds(page, cfg);
    state.step = "training-gruppen";
    const groups = request.personen.some((entry) => entry.trainingsgruppe !== "") ? await loadGroups(page, cfg) : [];

    for (const person of request.personen) {
      const base = { vorname: person.vorname, nachname: person.nachname };
      try {
        state.step = "isc-match";
        const existing = await loadByIdentity(page, cfg, person.vorname, person.nachname, person.geburtsdatum);
        if (existing.length > 0) {
          const number = existing.find((entry) => entry.dlrgManagerId !== "")?.dlrgManagerId;
          results.push({ ...base, status: "vorhanden", ...(number !== undefined ? { nummer: number } : {}) });
          continue;
        }
        state.step = "training-gruppen";
        const group = person.trainingsgruppe !== "" ? resolveGroup(groups, person.trainingsgruppe) : undefined;
        const gruppe = group ? { gruppe: group.name } : {};
        state.step = "nummer";
        const nummer = nextFreeNumber(used, cfg.numberPrefix, cfg.numberFrom, cfg.numberTo);
        used.add(nummer);
        const target = toNewTarget(person, nummer);
        const plan = planNewPerson(target, cfg.mitgliedschaftGliederung);
        if (request.dryRun) {
          if (plan.address.kind !== "none") {
            resolveCountry(await readCreateCountryOptions(page, cfg), plan.address.values.land);
          }
          results.push({ ...base, status: "geplant", nummer, ...gruppe, ...(target.warnings.length > 0 ? { warnings: target.warnings } : {}) });
          continue;
        }
        state.step = "isc-create";
        const address = plan.address.kind === "none" ? undefined : plan.address.values;
        const createdUid = await createPerson(page, cfg, target, address);
        state.step = "isc-read";
        const created = (await loadByIdentity(page, cfg, person.vorname, person.nachname, person.geburtsdatum)).find((entry) => entry.uid === createdUid);
        const rest = planUpdate(await readState(page, cfg, createdUid, membershipOf(created?.memberships ?? [], cfg)), target, cfg.mitgliedschaftGliederung);
        await this.apply(page, createdUid, { ...rest, membership: { kind: "none" } }, state);
        const warnings = target.warnings.length > 0 ? { warnings: target.warnings } : {};
        if (group) {
          state.step = "training-teilnehmer";
          try {
            await addToGroup(page, cfg, group, createdUid);
          } catch (error) {
            const info = this.describeError(error, state.step);
            this.log.error("Person nicht in die Trainingsgruppe eingetragen", { errorCode: info.code, step: info.step });
            results.push({ ...base, status: "teilweise", nummer, ...gruppe, ...warnings, errorCode: info.code, step: info.step, error: info.message });
            continue;
          }
        }
        results.push({ ...base, status: "angelegt", nummer, ...gruppe, ...warnings });
      } catch (error) {
        const info = this.describeError(error, state.step);
        this.log.error("Person nicht angelegt", { errorCode: info.code, step: info.step });
        if (info.code === "LOGIN_FAILED" || info.code === "LOGIN_UNEXPECTED" || info.code === "TIMEOUT" || info.code === "FORM_CHANGED") throw error;
        results.push({ ...base, status: "fehler", errorCode: info.code, step: info.step, error: info.message });
      }
    }
  }

  private async probeNumbers(page: Page, request: ParsedNewMembers, state: { step: string }): Promise<{ list: NewMember[]; checked: number; probes: NumberProbe[] }> {
    state.step = "sewobe-login";
    await sewobeLogin(page, this.cfg, this.totp);
    state.step = "sewobe-search";
    const list: NewMember[] = [];
    const probes: NumberProbe[] = [];
    let next = Number(request.after) + 1;
    let limit = Number(request.after) + request.window;
    let checked = 0;
    while (next <= limit && checked < MAX_PROBES) {
      const candidate = String(next).padStart(13, "0");
      const hits = await searchTerm(page, this.cfg, candidate, this.cfg.numberSearchSettleMs, candidate);
      checked += 1;
      probes.push({ number: candidate, hits: hits.length, seen: hits.slice(0, 3).map((entry) => entry.number) });
      const hit = hits.find((entry) => entry.number === candidate);
      if (hit) {
        list.push({ number: candidate, name: hit.company, active: hit.active });
        limit = Math.max(limit, next + request.window);
      }
      next += 1;
    }
    return { list, checked, probes };
  }

  private async run(sessions: Sessions, request: ParsedSync, state: { step: string }): Promise<Outcome> {
    const cfg = this.cfg;

    state.step = "isc-login";
    await iscLogin(sessions.isc, cfg);
    state.step = "isc-gliederung";
    await iscEnsureGliederung(sessions.isc, cfg);

    state.step = "sewobe-login";
    await sewobeLogin(sessions.sewobe, cfg, this.totp);

    state.step = "sewobe-search";
    const hits = await searchHits(sessions.sewobe, cfg, request.vorname, request.nachname);
    const selection = selectHit(hits, request.vorname, request.nachname, request.mitgliedsnummer);
    if (selection.kind === "inactive") {
      return { result: "skipped", changes: [], warnings: [], reason: "Person in SEWOBE nicht aktiv (zum Beispiel ausgetreten)" };
    }

    state.step = "sewobe-person";
    const target = toTarget(await readPerson(sessions.sewobe, cfg, selection.hit));

    state.step = "isc-match";
    const candidates = await loadCandidates(sessions.isc, cfg, target);
    const match = matchPerson(candidates, target, cfg.numberPrefix);

    const warnings: string[] = [...target.warnings];
    let uid: string | undefined;
    let plan: Plan;
    if (match.kind === "none") {
      plan = planCreate(target, cfg.mitgliedschaftGliederung);
      if (request.dryRun && plan.address.kind !== "none") {
        resolveCountry(await readCreateCountryOptions(sessions.isc, cfg), plan.address.values.land);
      }
    } else {
      uid = match.uid;
      state.step = "isc-read";
      const listed = candidates.find((candidate) => candidate.uid === uid);
      plan = planUpdate(await readState(sessions.isc, cfg, uid, membershipOf(listed?.memberships ?? [], cfg)), target, cfg.mitgliedschaftGliederung);
      if (target.gender === undefined) warnings.push("GESCHLECHT_NICHT_GESETZT");
    }

    if (request.dryRun) {
      return { result: this.outcomeOf(match.kind === "none", plan), changes: plan.changes, warnings };
    }

    if (match.kind === "none") {
      state.step = "isc-create";
      const address = plan.address.kind === "none" ? undefined : plan.address.values;
      const createdUid = await createPerson(sessions.isc, cfg, target, address);
      state.step = "isc-read";
      const created = (await loadCandidates(sessions.isc, cfg, target)).find((candidate) => candidate.uid === createdUid);
      const rest = planUpdate(
        await readState(sessions.isc, cfg, createdUid, membershipOf(created?.memberships ?? [], cfg)),
        target,
        cfg.mitgliedschaftGliederung,
      );
      await this.apply(sessions.isc, createdUid, rest, state);
      return { result: "created", changes: plan.changes, warnings };
    }

    await this.apply(sessions.isc, uid ?? "", plan, state);
    return { result: this.outcomeOf(false, plan), changes: plan.changes, warnings };
  }

  private outcomeOf(isNew: boolean, plan: Plan): "created" | "updated" | "unchanged" {
    if (isNew) return "created";
    return plan.changes.length > 0 ? "updated" : "unchanged";
  }

  private async apply(page: Page, uid: string, plan: Plan, state: { step: string }): Promise<void> {
    if (Object.keys(plan.grunddaten).length > 0) {
      state.step = "isc-save";
      await saveGrunddaten(page, this.cfg, uid, plan.grunddaten);
    }
    if (plan.address.kind !== "none") {
      state.step = "isc-address";
      await saveAddress(page, this.cfg, uid, plan.address.kind, plan.address.values);
    }
    if (plan.membership.kind !== "none") {
      state.step = "isc-membership";
      await saveMembership(page, this.cfg, uid, plan.membership.kind, plan.membership.values);
    }
    if (plan.contacts.length > 0) {
      state.step = "isc-contacts";
      await saveContacts(page, this.cfg, uid, plan.contacts);
    }
  }

  private success(outcome: Outcome, request: ParsedSync, started: number): SyncResult {
    const durationMs = Date.now() - started;
    const changedFields = outcome.changes.map((change) => change.field);
    this.log.info("Abgleich abgeschlossen", {
      result: outcome.result,
      dryRun: request.dryRun,
      changedCount: changedFields.length,
      durationMs,
    });
    return {
      ok: true,
      result: outcome.result,
      dryRun: request.dryRun,
      ...(outcome.result === "created" || outcome.result === "updated" ? { changedFields } : {}),
      ...(request.dryRun ? { diff: outcome.changes } : {}),
      ...(outcome.warnings.length > 0 ? { warnings: outcome.warnings } : {}),
      ...(outcome.reason !== undefined ? { reason: outcome.reason } : {}),
      durationMs,
    };
  }

  private describeError(error: unknown, runStep: string): { code: ErrorCode; step: string; message: string; details: string[] } {
    const botError = error instanceof BotError ? error : undefined;
    const step = botError?.step ?? runStep;
    return {
      code: errorCodeOf(error),
      step,
      message: this.log.redact(safeMessage(error, step)),
      details: botError ? botError.details.map((d) => this.log.redact(d)) : [],
    };
  }

  private failure(error: unknown, runStep: string, request: ParsedSync, started: number): SyncResult {
    const durationMs = Date.now() - started;
    const info = this.describeError(error, runStep);
    this.log.error("Abgleich fehlgeschlagen", { errorCode: info.code, step: info.step, dryRun: request.dryRun, durationMs });
    return {
      ok: false,
      result: "error",
      dryRun: request.dryRun,
      errorCode: info.code,
      step: info.step,
      error: info.message,
      reason: info.message,
      ...(info.details.length > 0 ? { details: info.details } : {}),
      durationMs,
    };
  }

  private async cleanup(
    iscPage: Page | undefined,
    sewobePage: Page | undefined,
    iscContext: BrowserContext | undefined,
    sewobeContext: BrowserContext | undefined,
    browser: Browser | undefined,
  ): Promise<void> {
    await withDeadline(iscLogoutQuietly(iscPage), 8000).catch(() => undefined);
    await withDeadline(sewobeLogoutQuietly(sewobePage, this.cfg.sewobeBaseUrl), 15_000).catch(() => undefined);
    if (iscContext) await withDeadline(iscContext.close(), CLOSE_TIMEOUT_MS).catch(() => undefined);
    if (sewobeContext) await withDeadline(sewobeContext.close(), CLOSE_TIMEOUT_MS).catch(() => undefined);
    if (browser) await withDeadline(browser.close(), CLOSE_TIMEOUT_MS).catch(() => undefined);
  }
}

export type { Target };
