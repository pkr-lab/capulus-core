import { ConfigError, intFromEnv, requiredFromEnv, type IscSessionConfig } from "./basis.js";

export type Modus = "dry" | "active";

export type Config = IscSessionConfig & {
  port: number;
  apiToken: string;
  modus: Modus;
  statusMail: boolean;
  vorlaufTage: number;
  horizontTage: number;
  faelligVorBeginnTage: number | undefined;
  listeSettleMs: number;
  laufTimeoutMs: number;
  lockWaitMs: number;
  maxBodyBytes: number;
};

const DEFAULTS = {
  port: 8080,
  iscBaseUrl: "https://dlrg.net",
  gliederungEdv: "1002011",
  vorlaufTage: 14,
  horizontTage: 400,
  faelligVorBeginnTage: 1,
  listeSettleMs: 4000,
  laufTimeoutMs: 1_800_000,
  stepTimeoutMs: 45_000,
  lockWaitMs: 60_000,
  maxBodyBytes: 16 * 1024,
};

function faelligVorBeginn(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.FAELLIG_VOR_BEGINN_TAGE?.trim().toLowerCase();
  if (raw === "aus") return undefined;
  return intFromEnv(env, "FAELLIG_VOR_BEGINN_TAGE", DEFAULTS.faelligVorBeginnTage, 0);
}

function modusAusEnv(env: NodeJS.ProcessEnv): Modus {
  const raw = env.MODUS?.trim().toLowerCase() || "dry";
  if (raw === "dry" || raw === "active") return raw;
  throw new ConfigError(`MODUS muss "dry" oder "active" sein: ${env.MODUS}`);
}

function statusMailAusEnv(env: NodeJS.ProcessEnv): boolean {
  const raw = env.STATUS_MAIL?.trim().toLowerCase() || "true";
  if (raw === "true" || raw === "false") return raw === "true";
  throw new ConfigError(`STATUS_MAIL muss "true" oder "false" sein: ${env.STATUS_MAIL}`);
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const vorlaufTage = intFromEnv(env, "VORLAUF_TAGE", DEFAULTS.vorlaufTage, 0);
  const horizontTage = intFromEnv(env, "HORIZONT_TAGE", DEFAULTS.horizontTage, 1);
  if (horizontTage < vorlaufTage) throw new ConfigError("HORIZONT_TAGE darf nicht kleiner als VORLAUF_TAGE sein");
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
    modus: modusAusEnv(env),
    statusMail: statusMailAusEnv(env),
    vorlaufTage,
    horizontTage,
    faelligVorBeginnTage: faelligVorBeginn(env),
    listeSettleMs: intFromEnv(env, "LISTE_SETTLE_MS", DEFAULTS.listeSettleMs, 0),
    laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", DEFAULTS.laufTimeoutMs, 10_000),
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", DEFAULTS.stepTimeoutMs, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", DEFAULTS.lockWaitMs, 0),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
  };
}
