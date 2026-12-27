import { ConfigError, basisConfig, intFromEnv, type BasisConfig } from "./basis.js";

export type Modus = "dry" | "active";

export type Config = BasisConfig & {
  modus: Modus;
  statusMail: boolean;
  rueckblickTage: number;
  horizontTage: number;
  faelligVorBeginnTage: number | undefined;
  listeSettleMs: number;
  laufTimeoutMs: number;
  maxBodyBytes: number;
};

const DEFAULTS = {
  rueckblickTage: 14,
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
  const rueckblickTage = intFromEnv(env, "RUECKBLICK_TAGE", DEFAULTS.rueckblickTage, 0);
  const horizontTage = intFromEnv(env, "HORIZONT_TAGE", DEFAULTS.horizontTage, 1);
  return {
    ...basisConfig(env, DEFAULTS),
    modus: modusAusEnv(env),
    statusMail: statusMailAusEnv(env),
    rueckblickTage,
    horizontTage,
    faelligVorBeginnTage: faelligVorBeginn(env),
    listeSettleMs: intFromEnv(env, "LISTE_SETTLE_MS", DEFAULTS.listeSettleMs, 0),
    laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", DEFAULTS.laufTimeoutMs, 10_000),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
  };
}
