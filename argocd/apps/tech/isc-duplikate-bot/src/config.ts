import { ConfigError, intFromEnv, requiredFromEnv, type IscSessionConfig } from "./basis.js";

export type Config = IscSessionConfig & {
  port: number;
  apiToken: string;
  gliederungName: string;
  platzhalterMails: string[];
  platzhalterAnschriften: string[];
  listeTimeoutMs: number;
  laufTimeoutMs: number;
  lockWaitMs: number;
  maxBodyBytes: number;
};

const DEFAULTS = {
  port: 8080,
  iscBaseUrl: "https://dlrg.net",
  gliederungEdv: "1002011",
  gliederungName: "Ortsgruppe Andernach e.V.",
  platzhalterMails: "peter.kretzer@dlrg.org",
  platzhalterAnschriften: "Augsbergweg 58, 56626 Andernach",
  listeTimeoutMs: 180_000,
  laufTimeoutMs: 600_000,
  stepTimeoutMs: 45_000,
  lockWaitMs: 60_000,
  maxBodyBytes: 16 * 1024,
};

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
    gliederungName: env.GLIEDERUNG_NAME?.trim() || DEFAULTS.gliederungName,
    platzhalterMails: (env.PLATZHALTER_MAILS ?? DEFAULTS.platzhalterMails)
      .split(",")
      .map((mail) => mail.trim().toLowerCase())
      .filter((mail) => mail !== ""),
    platzhalterAnschriften: (env.PLATZHALTER_ANSCHRIFTEN ?? DEFAULTS.platzhalterAnschriften)
      .split(";")
      .map((anschrift) => anschrift.trim())
      .filter((anschrift) => anschrift !== ""),
    listeTimeoutMs: intFromEnv(env, "LISTE_TIMEOUT_MS", DEFAULTS.listeTimeoutMs, 1000),
    laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", DEFAULTS.laufTimeoutMs, 10_000),
    stepTimeoutMs: intFromEnv(env, "STEP_TIMEOUT_MS", DEFAULTS.stepTimeoutMs, 1000),
    lockWaitMs: intFromEnv(env, "LOCK_WAIT_MS", DEFAULTS.lockWaitMs, 0),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
  };
}
