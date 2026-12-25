import type { Config } from "../../src/config.js";
import { MOCK_EDV, MOCK_PASS, MOCK_USER } from "./mock-isc.js";

export function testConfig(baseUrl: string, overrides: Partial<Config> = {}): Config {
  return {
    port: 0,
    apiToken: "test-token-platzhalter",
    iscBaseUrl: baseUrl,
    iscUsername: MOCK_USER,
    iscPassword: MOCK_PASS,
    gliederungEdv: MOCK_EDV,
    modus: "dry",
    statusMail: true,
    rueckblickTage: 14,
    horizontTage: 400,
    faelligVorBeginnTage: 1,
    listeSettleMs: 700,
    laufTimeoutMs: 120_000,
    stepTimeoutMs: 15_000,
    lockWaitMs: 60_000,
    maxBodyBytes: 16 * 1024,
    ...overrides,
  };
}
