import { ConfigError, intFromEnv, requiredFromEnv, type IscSessionConfig } from "./basis.js";

export type Config = IscSessionConfig & {
  port: number;
  apiToken: string;
  rueckblickTage: number;
  horizontTage: number;
  maxSeminare: number;
  listeSettleMs: number;
  abfrageTimeoutMs: number;
  lockWaitMs: number;
  maxBodyBytes: number;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const baseUrl = (env.ISC_BASE_URL ?? "https://dlrg.net").replace(/\/+$/, "");
  if (!/^https:\/\//.test(baseUrl) && env.ALLOW_HTTP_ISC !== "true") {
    throw new ConfigError("ISC_BASE_URL muss mit https:// beginnen");
  }
  return {
    port: intFromEnv(env, "PORT", 8080, 1),
    apiToken: requiredFromEnv(env, "API_TOKEN"),
    iscBaseUrl: baseUrl,
    iscUsername: requiredFromEnv(env, "ISC_USERNAME"),
    iscPassword: requiredFromEnv(env, "ISC_PASSWORD"),
    gliederungEdv: env.GLIEDERUNG_EDV?.trim() || "1002011",
    rueckblickTage: intFromEnv(env, "RUECKBLICK_TAGE", 30, 0),
    horizontTage: intFromEnv(env, "HORIZONT_TAGE", 400, 1),
    maxSeminare: intFromEnv(env, "MAX_SEMINARE", 60, 1),
    listeSettleMs: intFromEnv(env, "LISTE_SETTLE_MS", 4000, 0),
    abfrageTimeoutMs: intFromEnv(env, "ABFRAGE_TIMEOUT_MS", 600_000, 10_000),
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", 45_000, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", 600_000, 0),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", 8192, 1),
  };
}
