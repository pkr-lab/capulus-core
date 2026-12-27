import { basisConfig, intFromEnv, type BasisConfig } from "./env.js";

export type SeminarBotConfig = BasisConfig & {
  rueckblickTage: number;
  horizontTage: number;
  maxSeminare: number;
  listeSettleMs: number;
  abfrageTimeoutMs: number;
  maxBodyBytes: number;
};

export function ladeSeminarBotConfig(env: NodeJS.ProcessEnv): SeminarBotConfig {
  return {
    ...basisConfig(env, { stepTimeoutMs: 45_000, lockWaitMs: 600_000 }),
    rueckblickTage: intFromEnv(env, "RUECKBLICK_TAGE", 30, 0),
    horizontTage: intFromEnv(env, "HORIZONT_TAGE", 400, 1),
    maxSeminare: intFromEnv(env, "MAX_SEMINARE", 60, 1),
    listeSettleMs: intFromEnv(env, "LISTE_SETTLE_MS", 4000, 0),
    abfrageTimeoutMs: intFromEnv(env, "ABFRAGE_TIMEOUT_MS", 600_000, 10_000),
    maxBodyBytes: intFromEnv(env, "MAX_BODY_BYTES", 8192, 1),
  };
}
