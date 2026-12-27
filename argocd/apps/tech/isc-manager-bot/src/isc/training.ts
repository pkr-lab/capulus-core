import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, oeffneApp, rufeDienst } from "../basis.js";
import { normalizeName } from "../text.js";

const TRAINING_PAGE = "/apps/training?page=gruppen&ID=-1";
const TEILNEHMER_SERVICE = "/apps/training?page=teilnehmerService";
const GROUPS_SERVICE = "/apps/training?page=service&format=json&ent=gruppenAnwesenheiten";
const QUELLE = 15;

export type TrainingGroup = { id: number; name: string };

function openTraining(page: Page, cfg: Config, step: string): Promise<void> {
  return oeffneApp(page, cfg, TRAINING_PAGE, "Training-App", step);
}

function callService(page: Page, cfg: Config, service: string, action: string, data: Record<string, unknown>, step: string): Promise<unknown> {
  return rufeDienst(page, cfg, { dienst: service, aktion: action, daten: data, name: "Training-App", step });
}

export async function loadGroups(page: Page, cfg: Config): Promise<TrainingGroup[]> {
  const step = "training-gruppen";
  await openTraining(page, cfg, step);
  const data = await callService(page, cfg, GROUPS_SERVICE, "", {}, step);
  if (!Array.isArray(data)) throw new IscBotError("FORM_CHANGED", "Training-App lieferte keine Gruppenliste", { step });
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
  if (hits.length > 1) throw new IscBotError("GRUPPE_UNBEKANNT", "Der Gruppenname ist nicht eindeutig, bitte die Gruppen-ID angeben", { step });
  throw new IscBotError("GRUPPE_UNBEKANNT", "Trainingsgruppe nicht unter den aktiven Gruppen gefunden", { step });
}

export async function addToGroup(page: Page, cfg: Config, group: TrainingGroup, personUid: string): Promise<void> {
  const step = "training-teilnehmer";
  const uid = Number(personUid);
  if (!Number.isInteger(uid)) throw new IscBotError("GRUPPE_FEHLGESCHLAGEN", "Personennummer des ISC ist ungültig", { step });
  try {
    await openTraining(page, cfg, step);
    await callService(page, cfg, TEILNEHMER_SERVICE, "addTeilnehmer", { gruppenId: group.id, personUids: [uid], quelle: QUELLE }, step);
    const list = await callService(page, cfg, TEILNEHMER_SERVICE, "loadTeilnehmerListe", { gruppenId: group.id }, step);
    const found = Array.isArray(list) && (list as Record<string, unknown>[]).some((entry) => Number(entry.personUid) === uid);
    if (!found) throw new IscBotError("GRUPPE_FEHLGESCHLAGEN", "Person steht nach dem Hinzufügen nicht in der Trainingsgruppe", { step });
  } catch (error) {
    if (error instanceof IscBotError && error.code === "GRUPPE_FEHLGESCHLAGEN") throw error;
    throw new IscBotError("GRUPPE_FEHLGESCHLAGEN", "Person konnte der Trainingsgruppe nicht hinzugefügt werden", { step });
  }
}
