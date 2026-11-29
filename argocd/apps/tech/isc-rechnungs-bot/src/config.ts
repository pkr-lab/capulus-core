import { ConfigError, intFromEnv, requiredFromEnv, type IscSessionConfig } from "./basis.js";

export type Config = IscSessionConfig & {
  port: number;
  apiToken: string;
  seminarIds: string[];
  schreibenErlaubt: boolean;
  faelligVorBeginnTage: number | undefined;
  erinnerungNachTagen: number;
  mahnfristTage: number;
  statusMail: boolean;
  listeSettleMs: number;
  laufTimeoutMs: number;
  lockWaitMs: number;
  maxBodyBytes: number;
};

const DEFAULTS = {
  port: 8080,
  iscBaseUrl: "https://dlrg.net",
  gliederungEdv: "1002011",
  seminarIds: "388524",
  faelligVorBeginnTage: 1,
  erinnerungNachTagen: 1,
  mahnfristTage: 14,
  listeSettleMs: 4000,
  laufTimeoutMs: 1_800_000,
  stepTimeoutMs: 45_000,
  lockWaitMs: 60_000,
  maxBodyBytes: 16 * 1024,
};

function boolFromEnv(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new ConfigError(`${name} muss "true" oder "false" sein: ${env[name]}`);
}

export function parseSeminarIds(raw: string): string[] {
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (ids.length === 0) throw new ConfigError("SEMINAR_IDS darf nicht leer sein");
  for (const id of ids) {
    if (!/^\d{1,12}$/.test(id)) throw new ConfigError(`SEMINAR_IDS enthält eine ungültige ID: ${id}`);
  }
  return [...new Set(ids)];
}

function faelligVorBeginn(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.FAELLIG_VOR_BEGINN_TAGE?.trim().toLowerCase();
  if (raw === "aus") return undefined;
  return intFromEnv(env, "FAELLIG_VOR_BEGINN_TAGE", DEFAULTS.faelligVorBeginnTage, 0);
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const baseUrl = (env.ISC_BASE_URL ?? DEFAULTS.iscBaseUrl).replace(/\/+$/, "");
  if (!/^https:\/\//.test(baseUrl) && env.ALLOW_HTTP_ISC !== "true") {
    throw new ConfigError("ISC_BASE_URL muss mit https:// beginnen");
  }
  return {
    port: intFromEnv(env, "PORT", DEFAULTS.port, 1),
    apiToken: requiredFromEnv(env, "API_TOKEN"),
    iscBaseUrl: baseUrl,
    iscUsername: requiredFromEnv(env, "ISC_USERNAME"),
    iscPassword: requiredFromEnv(env, "ISC_PASSWORD"),
    gliederungEdv: env.GLIEDERUNG_EDV?.trim() || DEFAULTS.gliederungEdv,
    seminarIds: parseSeminarIds(env.SEMINAR_IDS ?? DEFAULTS.seminarIds),
    schreibenErlaubt: boolFromEnv(env, "SCHREIBEN_ERLAUBT", false),
    faelligVorBeginnTage: faelligVorBeginn(env),
    erinnerungNachTagen: intFromEnv(env, "ERINNERUNG_NACH_TAGEN", DEFAULTS.erinnerungNachTagen, 0),
    mahnfristTage: intFromEnv(env, "MAHNFRIST_TAGE", DEFAULTS.mahnfristTage, 1),
    statusMail: boolFromEnv(env, "STATUS_MAIL", true),
    listeSettleMs: intFromEnv(env, "LISTE_SETTLE_MS", DEFAULTS.listeSettleMs, 0),
    laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", DEFAULTS.laufTimeoutMs, 10_000),
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", DEFAULTS.stepTimeoutMs, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", DEFAULTS.lockWaitMs, 0),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
  };
}
