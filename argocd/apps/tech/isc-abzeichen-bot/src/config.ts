import { ConfigError, intFromEnv, requiredFromEnv, type IscSessionConfig } from "./basis.js";

export type Config = IscSessionConfig & {
  port: number;
  apiToken: string;
  laufTimeoutMs: number;
  lockWaitMs: number;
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
    laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", 150_000, 10_000),
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", 30_000, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", 60_000, 0),
  };
}
