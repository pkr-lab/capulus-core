import { basisConfig, intFromEnv, type BasisConfig } from "./basis.js";

export type Config = BasisConfig & { laufTimeoutMs: number };

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return { ...basisConfig(env), laufTimeoutMs: intFromEnv(env, "LAUF_TIMEOUT_MS", 150_000, 10_000) };
}
