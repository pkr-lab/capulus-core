import type { BrowserContext, Page } from "playwright";
import type { Config } from "./config.js";
import {
  CONTEXT_OPTIONS,
  IscBotError,
  errorCodeOf,
  imBrowser,
  isPlaywrightTimeout,
  launchChromium,
  screenshotWenn,
  withDeadline,
  type BrowserLauncher,
  type ErrorCode,
  type Lauf,
  type RunLock,
  type Sitzung,
} from "./basis.js";
import type { Logger } from "./logger.js";
import { scrubMessage } from "./text.js";
import { TotpSource } from "./totp.js";
import type { ParsedNewMembers, ParsedNewPersons, ParsedSync } from "./validation.js";
import { sewobeLogin, sewobeLogoutQuietly } from "./sewobe/session.js";
import { hiorgLogin, hiorgLogoutQuietly, hiorgMitglieder, type HiorgPerson } from "./hiorg/liste.js";
import { beurteile } from "./hiorg/vergleich.js";
import { readPerson } from "./sewobe/person.js";
import { searchHits, searchTerm, sameName, selectByNumber, selectHit, type Hit } from "./sewobe/search.js";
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
import { parseGermanDate } from "./datetime.js";
import { toTarget } from "./sync/mapping.js";
import { planAustritt, planCreate, planUpdate } from "./sync/plan.js";
import type { FieldChange, Plan, SewobePerson, SyncOutcome, Target } from "./sync/types.js";

export { launchChromium, type BrowserLauncher };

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
  screenshotBase64?: string;
  mitglied?: boolean;
  austritt?: string;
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
  screenshotBase64?: string;
  durationMs: number;
};

export type NewPersonStatus = "angelegt" | "ergaenzt" | "teilweise" | "geplant" | "vorhanden" | "fehler";

export type NewPersonResult = {
  vorname: string;
  nachname: string;
  status: NewPersonStatus;
  nummer?: string;
  vorhanden?: boolean;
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
  screenshotBase64?: string;
  durationMs: number;
};

export type MemberCheckResult = {
  ok: boolean;
  gesamt: number;
  mitglied: number;
  nichtMehr: HiorgPerson[];
  abweichend: (HiorgPerson & { sewobe: string; aktiv: boolean })[];
  nichtGefunden: HiorgPerson[];
  nichtGeprueft: HiorgPerson[];
  errorCode?: ErrorCode;
  step?: string;
  error?: string;
  details?: string[];
  durationMs: number;
};

export type SyncApi = {
  checkMembers(): Promise<MemberCheckResult>;
  sync(request: ParsedSync): Promise<SyncResult>;
  newMembers(request: ParsedNewMembers): Promise<NewMembersResult>;
  newPersons(request: ParsedNewPersons): Promise<NewPersonsResult>;
};

const MAX_PROBES = 40;
const MAX_FEHLER_IN_FOLGE = 3;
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
  mitglied?: boolean;
  austritt?: string;
};

function safeMessage(error: unknown, step: string): string {
  if (error instanceof IscBotError) return scrubMessage(error.message);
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
    const state = { step: "start" };
    let sewobeContext: BrowserContext | undefined;
    let sessions: Sessions | undefined;
    const lauf = await imBrowser(
      {
        ...this.optionen(this.cfg.syncTimeoutMs),
        abmelden: async () => {
          await this.abmelden(sessions?.isc, sessions?.sewobe);
          if (sewobeContext) await withDeadline(sewobeContext.close(), CLOSE_TIMEOUT_MS);
        },
      },
      async (sitzung) => {
        sewobeContext = await sitzung.browser.newContext(CONTEXT_OPTIONS);
        sessions = { isc: sitzung.page, sewobe: await sewobeContext.newPage() };
        sessions.sewobe.setDefaultTimeout(this.cfg.stepTimeoutMs);
        return this.run(sessions, request, this.verfolge(state, sitzung, sessions));
      },
    );
    return lauf.ok ? this.success(lauf.wert, request, started) : this.failure(lauf, state.step, request, started);
  }

  async newMembers(request: ParsedNewMembers): Promise<NewMembersResult> {
    const started = Date.now();
    const state = { step: "start" };
    const lauf = await imBrowser(
      { ...this.optionen(this.cfg.membersTimeoutMs), abmelden: ({ page }) => this.abmelden(undefined, page) },
      (sitzung) => this.probeNumbers(sitzung.page, request, state),
    );
    const durationMs = Date.now() - started;
    if (!lauf.ok) {
      const info = this.describeError(lauf.fehler, state.step);
      this.log.error("Prüfung auf neue Mitglieder fehlgeschlagen", { errorCode: info.code, step: info.step, durationMs });
      return {
        ok: false,
        after: request.after,
        highest: request.after,
        found: false,
        members: [],
        checked: 0,
        probes: [],
        ...this.fehlerFelder(info, lauf),
        durationMs,
      };
    }
    const members = lauf.wert;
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
  }

  async checkMembers(): Promise<MemberCheckResult> {
    const started = Date.now();
    const state = { step: "start" };
    const found: Omit<MemberCheckResult, "ok" | "durationMs"> = { gesamt: 0, mitglied: 0, nichtMehr: [], abweichend: [], nichtGefunden: [], nichtGeprueft: [] };
    const lauf = await imBrowser(
      {
        ...this.optionen(this.cfg.pruefungTimeoutMs),
        abmelden: async ({ page }) => {
          await withDeadline(hiorgLogoutQuietly(page, this.cfg.hiorgBaseUrl), 15_000).catch(() => undefined);
          await this.abmelden(undefined, page);
        },
      },
      (sitzung) => this.pruefeMitglieder(sitzung.page, state, found),
    );
    const durationMs = Date.now() - started;
    if (!lauf.ok) {
      const info = this.describeError(lauf.fehler, state.step);
      this.log.error("Mitgliederprüfung fehlgeschlagen", { errorCode: info.code, step: info.step, durationMs });
      return { ok: false, ...found, errorCode: info.code, step: info.step, error: info.message, ...(info.details.length > 0 ? { details: info.details } : {}), durationMs };
    }
    this.log.info("Mitglieder geprüft", {
      count: found.gesamt,
      memberCount: found.mitglied,
      leftCount: found.nichtMehr.length,
      differingCount: found.abweichend.length,
      unknownCount: found.nichtGefunden.length,
      failedCount: found.nichtGeprueft.length,
      durationMs,
    });
    return { ok: true, ...found, durationMs };
  }

  private async pruefeMitglieder(page: Page, state: { step: string }, found: Omit<MemberCheckResult, "ok" | "durationMs">): Promise<void> {
    const cfg = this.cfg;
    state.step = "hiorg-login";
    await hiorgLogin(page, cfg);
    state.step = "hiorg-liste";
    const persons = await hiorgMitglieder(page, cfg);
    found.gesamt = persons.length;
    await withDeadline(hiorgLogoutQuietly(page, cfg.hiorgBaseUrl), 15_000).catch(() => undefined);
    state.step = "sewobe-login";
    await sewobeLogin(page, cfg, this.totp);
    state.step = "sewobe-search";
    let fehlerInFolge = 0;
    for (const person of persons) {
      const { vorname, nachname } = person;
      try {
        let urteil = beurteile(await searchHits(page, cfg, vorname, nachname), vorname, nachname);
        if (urteil.art === "nichtGefunden") urteil = beurteile(await searchTerm(page, cfg, nachname, cfg.searchSettleMs), vorname, nachname);
        if (urteil.art === "mitglied") found.mitglied += 1;
        else if (urteil.art === "abweichend") found.abweichend.push({ ...person, sewobe: urteil.sewobe, aktiv: urteil.aktiv });
        else found[urteil.art].push(person);
        fehlerInFolge = 0;
      } catch (error) {
        found.nichtGeprueft.push(person);
        fehlerInFolge += 1;
        if (fehlerInFolge >= MAX_FEHLER_IN_FOLGE) throw error;
      }
    }
  }

  async newPersons(request: ParsedNewPersons): Promise<NewPersonsResult> {
    const started = Date.now();
    const state = { step: "start" };
    const ergebnisse: NewPersonResult[] = [];
    const lauf = await imBrowser(
      { ...this.optionen(this.cfg.membersTimeoutMs), abmelden: ({ page }) => this.abmelden(page, undefined) },
      (sitzung) => this.createNewPersons(sitzung.page, request, state, ergebnisse),
    );
    const durationMs = Date.now() - started;
    if (!lauf.ok) {
      const info = this.describeError(lauf.fehler, state.step);
      this.log.error("Personen anlegen fehlgeschlagen", { errorCode: info.code, step: info.step, durationMs });
      return { ok: false, dryRun: request.dryRun, ergebnisse, ...this.fehlerFelder(info, lauf), durationMs };
    }
    this.log.info("Personen verarbeitet", {
      dryRun: request.dryRun,
      count: ergebnisse.length,
      createdCount: ergebnisse.filter((entry) => entry.status === "angelegt").length,
      durationMs,
    });
    return { ok: true, dryRun: request.dryRun, ergebnisse, durationMs };
  }

  private optionen(timeoutMs: number) {
    return {
      launch: this.launch,
      lock: this.lock,
      timeoutMs,
      stepTimeoutMs: this.cfg.stepTimeoutMs,
      screenshot: screenshotWenn(this.cfg.screenshotBeiFehler),
    };
  }

  private verfolge(state: { step: string }, sitzung: Sitzung, sessions: Sessions): { step: string } {
    return {
      get step() {
        return state.step;
      },
      set step(wert: string) {
        state.step = wert;
        sitzung.page = wert.startsWith("sewobe") ? sessions.sewobe : sessions.isc;
      },
    };
  }

  private fehlerFelder(info: ReturnType<SyncRunner["describeError"]>, lauf: { screenshotBase64?: string }) {
    return {
      errorCode: info.code,
      step: info.step,
      error: info.message,
      ...(info.details.length > 0 ? { details: info.details } : {}),
      ...(lauf.screenshotBase64 ? { screenshotBase64: lauf.screenshotBase64 } : {}),
    };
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
          const [only, ...others] = existing;
          if (number !== undefined || !only || others.length > 0) {
            results.push({ ...base, status: "vorhanden", ...(number !== undefined ? { nummer: number } : {}) });
            continue;
          }
          state.step = "training-gruppen";
          const group = person.trainingsgruppe !== "" ? resolveGroup(groups, person.trainingsgruppe) : undefined;
          const gruppe = group ? { gruppe: group.name } : {};
          state.step = "nummer";
          const nummer = nextFreeNumber(used, cfg.numberPrefix, cfg.numberFrom, cfg.numberTo);
          used.add(nummer);
          if (request.dryRun) {
            results.push({ ...base, status: "geplant", vorhanden: true, nummer, ...gruppe });
            continue;
          }
          state.step = "isc-save";
          await saveGrunddaten(page, cfg, only.uid, { dlrgManagerId: nummer });
          if (group) {
            state.step = "training-teilnehmer";
            try {
              await addToGroup(page, cfg, group, only.uid);
            } catch (error) {
              const info = this.describeError(error, state.step);
              this.log.error("Person nicht in die Trainingsgruppe eingetragen", { errorCode: info.code, step: info.step });
              results.push({ ...base, status: "teilweise", vorhanden: true, nummer, ...gruppe, errorCode: info.code, step: info.step, error: info.message });
              continue;
            }
          }
          results.push({ ...base, status: "ergaenzt", vorhanden: true, nummer, ...gruppe });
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

    if (!request.austrittBis) await this.iscBereit(sessions.isc, state);

    state.step = "sewobe-login";
    await sewobeLogin(sessions.sewobe, cfg, this.totp);

    state.step = "sewobe-search";
    if (request.austrittBis && request.mitgliedsnummer) {
      return this.pruefeAustritt(sessions, request, request.mitgliedsnummer, request.austrittBis, state);
    }
    const hits = await searchHits(sessions.sewobe, cfg, request.vorname, request.nachname);
    const selection = selectHit(hits, request.vorname, request.nachname, request.mitgliedsnummer);
    if (selection.kind === "inactive" && request.jahresabgleich) {
      state.step = "sewobe-person";
      return this.trageAustrittEin(sessions, await readPerson(sessions.sewobe, cfg, selection.hit), request, state);
    }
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

  private async pruefeAustritt(sessions: Sessions, request: ParsedSync, nummer: string, bis: string, state: { step: string }): Promise<Outcome & { mitglied: boolean }> {
    const hits = await searchTerm(sessions.sewobe, this.cfg, nummer, this.cfg.numberSearchSettleMs, nummer);
    const selection = selectByNumber(hits, nummer);
    state.step = "sewobe-person";
    const person = await readPerson(sessions.sewobe, this.cfg, selection.hit, true);
    const austritt = parseGermanDate(person.austritt ?? "");
    if (selection.kind === "found" && (austritt === undefined || austritt > bis)) {
      return { result: "unchanged", changes: [], warnings: [], mitglied: true };
    }
    if (!sameName(selection.hit, request.vorname, request.nachname)) {
      const reason = `Ausgetreten, aber der Name weicht in SEWOBE ab (${selection.hit.company}), nichts geändert`;
      return { result: "skipped", changes: [], warnings: [], reason, mitglied: false };
    }
    if (parseGermanDate(person.austritt ?? "") !== undefined) await this.iscBereit(sessions.isc, state);
    return { ...(await this.trageAustrittEin(sessions, person, request, state)), mitglied: false };
  }

  private async iscBereit(page: Page, state: { step: string }): Promise<void> {
    state.step = "isc-login";
    await iscLogin(page, this.cfg);
    state.step = "isc-gliederung";
    await iscEnsureGliederung(page, this.cfg);
  }

  private async trageAustrittEin(sessions: Sessions, person: SewobePerson, request: ParsedSync, state: { step: string }): Promise<Outcome & { austritt?: string }> {
    const cfg = this.cfg;
    const austritt = parseGermanDate(person.austritt ?? "");
    if (austritt === undefined) return { result: "skipped", changes: [], warnings: [], reason: "In SEWOBE nicht aktiv, aber ohne Austrittsdatum" };
    const target = toTarget(person);
    const datum = austritt.split("-").reverse().join(".");

    state.step = "isc-match";
    const candidates = await loadCandidates(sessions.isc, cfg, target);
    const match = matchPerson(candidates, target, cfg.numberPrefix);
    if (match.kind === "none") return { austritt, result: "skipped", changes: [], warnings: [], reason: `Ausgetreten am ${datum}, im ISC nicht gefunden` };

    const listed = candidates.find((candidate) => candidate.uid === match.uid);
    const plan = planAustritt(membershipOf(listed?.memberships ?? [], cfg), target, austritt, cfg.mitgliedschaftGliederung);
    if (plan.changes.length === 0) return { austritt, result: "unchanged", changes: [], warnings: [], reason: `Austritt am ${datum} steht schon im ISC` };
    if (!request.dryRun) await this.apply(sessions.isc, match.uid, plan, state);
    return { austritt, result: "updated", changes: plan.changes, warnings: [] };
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
      ...(outcome.mitglied !== undefined ? { mitglied: outcome.mitglied } : {}),
      ...(outcome.austritt !== undefined ? { austritt: outcome.austritt } : {}),
      durationMs,
    };
  }

  private describeError(error: unknown, runStep: string): { code: ErrorCode; step: string; message: string; details: string[] } {
    const botError = error instanceof IscBotError ? error : undefined;
    const step = botError?.step ?? runStep;
    return {
      code: errorCodeOf(error),
      step,
      message: this.log.redact(safeMessage(error, step)),
      details: botError ? botError.details.map((d) => this.log.redact(d)) : [],
    };
  }

  private failure(lauf: Extract<Lauf<unknown>, { ok: false }>, runStep: string, request: ParsedSync, started: number): SyncResult {
    const durationMs = Date.now() - started;
    const info = this.describeError(lauf.fehler, runStep);
    this.log.error("Abgleich fehlgeschlagen", { errorCode: info.code, step: info.step, dryRun: request.dryRun, durationMs });
    return {
      ok: false,
      result: "error",
      dryRun: request.dryRun,
      ...this.fehlerFelder(info, lauf),
      reason: info.message,
      durationMs,
    };
  }

  private async abmelden(iscPage: Page | undefined, sewobePage: Page | undefined): Promise<void> {
    await withDeadline(iscLogoutQuietly(iscPage), 8000).catch(() => undefined);
    await withDeadline(sewobeLogoutQuietly(sewobePage, this.cfg.sewobeBaseUrl), 15_000).catch(() => undefined);
  }
}

export type { Target };
