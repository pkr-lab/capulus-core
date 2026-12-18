import type { Page } from "playwright";
import type { Config } from "../config.js";
import { BotError } from "../errors.js";
import { isPlaywrightTimeout } from "../pw.js";
import { normalizeName } from "../text.js";

const TRAINING_PAGE = "/apps/training?page=gruppen&ID=-1";
const TEILNEHMER_SERVICE = "/apps/training?page=teilnehmerService";
const GROUPS_SERVICE = "/apps/training?page=service&format=json&ent=gruppenAnwesenheiten";
const QUELLE = 15;

export type TrainingGroup = { id: number; name: string };

type Reply = { ok: true; data: unknown } | { ok: false; error: string };

async function openTraining(page: Page, cfg: Config, step: string): Promise<void> {
  await page.goto(`${cfg.iscBaseUrl}${TRAINING_PAGE}`, { waitUntil: "domcontentloaded", timeout: cfg.stepTimeoutMs });
  try {
    await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).dlrg_DoPost === "function", null, {
      timeout: cfg.stepTimeoutMs,
    });
  } catch (error) {
    if (isPlaywrightTimeout(error)) {
      throw new BotError("FORM_CHANGED", "Training-App ohne dlrg_DoPost, keine Berechtigung oder Seite geändert", { step });
    }
    throw error;
  }
}

async function callService(
  page: Page,
  cfg: Config,
  service: string,
  action: string,
  data: Record<string, unknown>,
  step: string,
): Promise<unknown> {
  const reply = await page.evaluate(
    ({ service, action, data, timeoutMs }) =>
      new Promise<Reply>((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, error: `Keine Antwort nach ${timeoutMs} ms` }), timeoutMs);
        const post = (window as unknown as { dlrg_DoPost: (...args: unknown[]) => void }).dlrg_DoPost;
        try {
          post(
            service,
            action,
            data,
            (response: unknown) => {
              clearTimeout(timer);
              resolve({ ok: true, data: response });
            },
            () => {
              clearTimeout(timer);
              resolve({ ok: false, error: "Das ISC meldet einen Fehler" });
            },
          );
        } catch (error) {
          clearTimeout(timer);
          resolve({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }),
    { service, action, data, timeoutMs: cfg.stepTimeoutMs },
  );
  if (!reply.ok) throw new BotError("FORM_CHANGED", `Training-App: ${reply.error}`, { step });
  return reply.data;
}

export async function loadGroups(page: Page, cfg: Config): Promise<TrainingGroup[]> {
  const step = "training-gruppen";
  await openTraining(page, cfg, step);
  const data = await callService(page, cfg, GROUPS_SERVICE, "", {}, step);
  if (!Array.isArray(data)) throw new BotError("FORM_CHANGED", "Training-App lieferte keine Gruppenliste", { step });
  const groups: TrainingGroup[] = [];
  for (const entry of data as Record<string, unknown>[]) {
    const id = Number(entry.id);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (Number.isInteger(id) && name !== "") groups.push({ id, name });
  }
  return groups;
}

export function resolveGroup(groups: TrainingGroup[], wanted: string): TrainingGroup {
  const step = "training-gruppen";
  if (/^\d+$/.test(wanted)) {
    const byId = groups.find((group) => group.id === Number(wanted));
    if (byId) return byId;
  }
  const hits = groups.filter((group) => normalizeName(group.name) === normalizeName(wanted));
  if (hits.length === 1 && hits[0]) return hits[0];
  if (hits.length > 1) throw new BotError("GRUPPE_UNBEKANNT", "Der Gruppenname ist nicht eindeutig, bitte die Gruppen-ID angeben", { step });
  throw new BotError("GRUPPE_UNBEKANNT", "Trainingsgruppe nicht unter den aktiven Gruppen gefunden", { step });
}

export async function addToGroup(page: Page, cfg: Config, group: TrainingGroup, personUid: string): Promise<void> {
  const step = "training-teilnehmer";
  const uid = Number(personUid);
  if (!Number.isInteger(uid)) throw new BotError("GRUPPE_FEHLGESCHLAGEN", "Personennummer des ISC ist ungültig", { step });
  try {
    await openTraining(page, cfg, step);
    await callService(page, cfg, TEILNEHMER_SERVICE, "addTeilnehmer", { gruppenId: group.id, personUids: [uid], quelle: QUELLE }, step);
    const list = await callService(page, cfg, TEILNEHMER_SERVICE, "loadTeilnehmerListe", { gruppenId: group.id }, step);
    const found = Array.isArray(list) && (list as Record<string, unknown>[]).some((entry) => Number(entry.personUid) === uid);
    if (!found) throw new BotError("GRUPPE_FEHLGESCHLAGEN", "Person steht nach dem Hinzufügen nicht in der Trainingsgruppe", { step });
  } catch (error) {
    if (error instanceof BotError && error.code === "GRUPPE_FEHLGESCHLAGEN") throw error;
    throw new BotError("GRUPPE_FEHLGESCHLAGEN", "Person konnte der Trainingsgruppe nicht hinzugefügt werden", { step });
  }
}
