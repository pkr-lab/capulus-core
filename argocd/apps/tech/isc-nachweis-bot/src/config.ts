import { loadConfig as ladeBasis, type Config as BasisConfig } from "../../isc-auskunft-bot/src/config.js";
import { ConfigError } from "./basis.js";

export type Modus = "dry" | "active";
export type Config = BasisConfig & { modus: Modus };

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const modus = env.MODUS?.trim() || "dry";
  if (modus !== "dry" && modus !== "active") throw new ConfigError(`MODUS muss "dry" oder "active" sein: ${modus}`);
  return { ...ladeBasis(env), modus };
}
