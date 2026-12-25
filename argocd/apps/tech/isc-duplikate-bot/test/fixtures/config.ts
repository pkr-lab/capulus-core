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
    gliederungName: "Ortsgruppe Andernach e.V.",
    platzhalterMails: ["peter.kretzer@dlrg.org"],
    platzhalterAnschriften: ["Augsbergweg 58, 56626 Andernach"],
    listeTimeoutMs: 20_000,
    laufTimeoutMs: 120_000,
    stepTimeoutMs: 15_000,
    lockWaitMs: 60_000,
    maxBodyBytes: 16 * 1024,
    ...overrides,
  };
}
