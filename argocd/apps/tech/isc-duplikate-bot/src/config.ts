import { basisConfig, intFromEnv, type BasisConfig } from "./basis.js";

export type Config = BasisConfig & {
  gliederungName: string;
  platzhalterMails: string[];
  platzhalterAnschriften: string[];
  listeTimeoutMs: number;
  laufTimeoutMs: number;
  maxBodyBytes: number;
};

const DEFAULTS = {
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
  return {
    ...basisConfig(env, DEFAULTS),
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
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", DEFAULTS.maxBodyBytes, 1),
  };
}
