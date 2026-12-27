import { ConfigError, ladeSeminarBotConfig, type SeminarBotConfig } from "./basis.js";

export type Modus = "dry" | "active";

export type Config = SeminarBotConfig & { modus: Modus };

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const modus = env.MODUS?.trim() || "dry";
  if (modus !== "dry" && modus !== "active") throw new ConfigError(`MODUS muss "dry" oder "active" sein: ${modus}`);
  return { ...ladeSeminarBotConfig(env), modus };
}
