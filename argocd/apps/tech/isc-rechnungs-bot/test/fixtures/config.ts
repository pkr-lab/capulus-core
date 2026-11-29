import type { Config } from "../../src/config.js";
import { MOCK_EDV, MOCK_PASS, MOCK_USER, SEMINAR_ID } from "./mock-isc.js";

export function testConfig(baseUrl: string, overrides: Partial<Config> = {}): Config {
  return {
    port: 0,
    apiToken: "test-token-platzhalter",
    iscBaseUrl: baseUrl,
    iscUsername: MOCK_USER,
    iscPassword: MOCK_PASS,
    gliederungEdv: MOCK_EDV,
    seminarIds: [SEMINAR_ID],
    schreibenErlaubt: false,
    faelligVorBeginnTage: 1,
    erinnerungNachTagen: 1,
    mahnfristTage: 14,
    statusMail: true,
    listeSettleMs: 700,
    laufTimeoutMs: 120_000,
    stepTimeoutMs: 15_000,
    lockWaitMs: 60_000,
    maxBodyBytes: 16 * 1024,
    ...overrides,
  };
}
