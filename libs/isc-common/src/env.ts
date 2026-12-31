import { ConfigError } from "./errors.js";

export function intFromEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new ConfigError(`${name} muss eine ganze Zahl >= ${min} sein: ${raw}`);
  }
  return value;
}

export function requiredFromEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value || value.trim() === "") {
    throw new ConfigError(`Pflicht-Umgebungsvariable fehlt: ${name}`);
  }
  return value;
}

export function boolFromEnv(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === "true" || raw === "false") return raw === "true";
  throw new ConfigError(`${name} muss "true" oder "false" sein: ${env[name]}`);
}

export type BasisConfig = {
  port: number;
  apiToken: string;
  iscBaseUrl: string;
  iscUsername: string;
  iscPassword: string;
  gliederungEdv: string;
  stepTimeoutMs: number;
  lockWaitMs: number;
  screenshotBeiFehler?: boolean;
};

export function basisConfig(env: NodeJS.ProcessEnv, standard: { stepTimeoutMs?: number; lockWaitMs?: number } = {}): BasisConfig {
  let baseUrl = env.ISC_BASE_URL ?? "https://dlrg.net";
  while (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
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
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", standard.stepTimeoutMs ?? 30_000, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", standard.lockWaitMs ?? 60_000, 0),
    screenshotBeiFehler: boolFromEnv(env, "SCREENSHOT_BEI_FEHLER", false),
  };
}
