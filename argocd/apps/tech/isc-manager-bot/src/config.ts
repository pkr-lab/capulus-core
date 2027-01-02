import { ConfigError, boolFromEnv, intFromEnv, requiredFromEnv } from "./basis.js";

export type Config = {
  port: number;
  apiToken: string;
  iscBaseUrl: string;
  iscUsername: string;
  iscPassword: string;
  sewobeBaseUrl: string;
  sewobeUsername: string;
  sewobePassword: string;
  sewobeTotpSecret: string;
  gliederungEdv: string;
  mitgliedschaftGliederung: string;
  mitgliedschaftSuchbegriff: string;
  stepTimeoutMs: number;
  searchTimeoutMs: number;
  searchSettleMs: number;
  numberSearchSettleMs: number;
  membersTimeoutMs: number;
  saveTimeoutMs: number;
  syncTimeoutMs: number;
  lockWaitMs: number;
  maxBodyBytes: number;
  numberPrefix: string;
  numberFrom: number;
  numberTo: number;
  screenshotBeiFehler?: boolean;
  hiorgBaseUrl: string;
  hiorgOv: string;
  hiorgUsername?: string | undefined;
  hiorgPassword?: string | undefined;
  pruefungTimeoutMs: number;
};

const DEFAULTS = {
  port: 8080,
  iscBaseUrl: "https://dlrg.net",
  sewobeBaseUrl: "https://mv.dlrg.net",
  gliederungEdv: "1002011",
  hiorgBaseUrl: "https://www.hiorg-server.de",
  hiorgOv: "pela",
  pruefungTimeoutMs: 3_600_000,
  mitgliedschaftGliederung: "Ortsgruppe Andernach e.V.",
  mitgliedschaftSuchbegriff: "Andernach",
  stepTimeoutMs: 30_000,
  searchTimeoutMs: 90_000,
  searchSettleMs: 20_000,
  numberSearchSettleMs: 20_000,
  membersTimeoutMs: 900_000,
  saveTimeoutMs: 45_000,
  syncTimeoutMs: 360_000,
  lockWaitMs: 60_000,
  numberPrefix: "1002011",
  numberFrom: 1,
  numberTo: 20,
  maxBodyBytes: 64 * 1024,
};

function baseUrl(env: NodeJS.ProcessEnv, name: string, fallback: string, allowHttpFlag: string): string {
  const url = (env[name] ?? fallback).replace(/\/+$/, "");
  if (!/^https:\/\//.test(url) && env[allowHttpFlag] !== "true") {
    throw new ConfigError(`${name} muss mit https:// beginnen`);
  }
  return url;
}

export function normalizeTotpSecret(raw: string): string {
  const cleaned = raw.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/, "");
  if (!/^[A-Z2-7]{16,}$/.test(cleaned)) {
    throw new ConfigError("SEWOBE_TOTP_SECRET ist kein gültiges Base32-Secret (mindestens 16 Zeichen A-Z, 2-7)");
  }
  return cleaned;
}

function numberPrefix(env: NodeJS.ProcessEnv): string {
  const value = env.NUMBER_PREFIX?.trim() || DEFAULTS.numberPrefix;
  if (!/^\d{7}$/.test(value)) throw new ConfigError("NUMBER_PREFIX muss aus 7 Ziffern bestehen");
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: intFromEnv(env, "PORT", DEFAULTS.port, 1),
    apiToken: requiredFromEnv(env, "API_TOKEN"),
    iscBaseUrl: baseUrl(env, "ISC_BASE_URL", DEFAULTS.iscBaseUrl, "ALLOW_HTTP_ISC"),
    iscUsername: requiredFromEnv(env, "ISC_USERNAME"),
    iscPassword: requiredFromEnv(env, "ISC_PASSWORD"),
    sewobeBaseUrl: baseUrl(env, "SEWOBE_BASE_URL", DEFAULTS.sewobeBaseUrl, "ALLOW_HTTP_SEWOBE"),
    sewobeUsername: requiredFromEnv(env, "SEWOBE_USERNAME"),
    sewobePassword: requiredFromEnv(env, "SEWOBE_PASSWORD"),
    sewobeTotpSecret: normalizeTotpSecret(requiredFromEnv(env, "SEWOBE_TOTP_SECRET")),
    gliederungEdv: env.GLIEDERUNG_EDV?.trim() || DEFAULTS.gliederungEdv,
    mitgliedschaftGliederung: env.MITGLIEDSCHAFT_GLIEDERUNG?.trim() || DEFAULTS.mitgliedschaftGliederung,
    mitgliedschaftSuchbegriff: env.MITGLIEDSCHAFT_SUCHBEGRIFF?.trim() || DEFAULTS.mitgliedschaftSuchbegriff,
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", DEFAULTS.stepTimeoutMs, 1000),
    searchTimeoutMs: intFromEnv(env, "SEARCH_TIMEOUT_MS", DEFAULTS.searchTimeoutMs, 1000),
    searchSettleMs: intFromEnv(env, "SEARCH_SETTLE_MS", DEFAULTS.searchSettleMs, 0),
    numberSearchSettleMs: intFromEnv(env, "NUMBER_SEARCH_SETTLE_MS", DEFAULTS.numberSearchSettleMs, 0),
    membersTimeoutMs: intFromEnv(env, "MEMBERS_TIMEOUT_MS", DEFAULTS.membersTimeoutMs, 10_000),
    saveTimeoutMs: intFromEnv(env, "SAVE_TIMEOUT_MS", DEFAULTS.saveTimeoutMs, 1000),
    syncTimeoutMs: intFromEnv(env, "SYNC_TIMEOUT_MS", DEFAULTS.syncTimeoutMs, 10_000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", DEFAULTS.lockWaitMs, 0),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
    numberPrefix: numberPrefix(env),
    numberFrom: intFromEnv(env, "NUMBER_FROM", DEFAULTS.numberFrom, 1),
    numberTo: intFromEnv(env, "NUMBER_TO", DEFAULTS.numberTo, 1),
    screenshotBeiFehler: boolFromEnv(env, "SCREENSHOT_BEI_FEHLER", false),
    hiorgBaseUrl: baseUrl(env, "HIORG_BASE_URL", DEFAULTS.hiorgBaseUrl, "ALLOW_HTTP_HIORG"),
    hiorgOv: env.HIORG_OV?.trim() || DEFAULTS.hiorgOv,
    hiorgUsername: env.HIORG_USERNAME || undefined,
    hiorgPassword: env.HIORG_PASSWORD || undefined,
    pruefungTimeoutMs: intFromEnv(env, "PRUEFUNG_TIMEOUT_MS", DEFAULTS.pruefungTimeoutMs, 10_000),
  };
}
