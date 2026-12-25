import { loadConfig } from "../src/config.js";
import { RunLock, ValidationError, logger } from "../src/basis.js";
import { RechnungsRunner, launchChromium } from "../src/runner.js";
import { validateLaufRequest } from "../src/validation.js";

const index = process.argv.indexOf("--stichtag");
const stichtag = index >= 0 ? process.argv[index + 1] : undefined;

const cfg = loadConfig({ API_TOKEN: "lauf", ...process.env });
logger.registerSecret(cfg.iscPassword);

let anfrage;
try {
  anfrage = validateLaufRequest(stichtag ? { stichtag } : {}, cfg.modus);
} catch (error) {
  const text = error instanceof ValidationError ? `${error.message}: ${error.details.join("; ")}` : String(error);
  process.stderr.write(`${text}\nAufruf: npm run lauf -- [--stichtag JJJJ-MM-TT[Thh:mm]]\n`);
  process.exit(2);
}

const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger);
const ergebnis = await runner.lauf(anfrage);

process.stdout.write(`\n${ergebnis.modus === "dry" ? "DRY (es wurde nichts geändert)" : "ACTIVE (es wurde geschrieben)"} | Stichtag ${ergebnis.stichtag}\n`);
if (ergebnis.ok) {
  process.stdout.write(`Seminare mit Beginn ${ergebnis.von} bis ${ergebnis.bis} | ohne Anmeldungen: ${ergebnis.ohneAnmeldungen}\n`);
  for (const seminar of ergebnis.seminare) {
    process.stdout.write(`\n${seminar.seminarId} ${seminar.titel} (${seminar.beginn})${seminar.kostenfrei ? " kostenfrei" : ""}${seminar.zahlungszielZurueckgesetzt === false ? " | ACHTUNG: Zahlungsziel nicht zurückgesetzt" : ""}${seminar.error ? ` | FEHLER: ${seminar.error}` : ""}\n`);
    for (const bericht of seminar.aktionen.filter((aktion) => aktion.ergebnis !== "uebersprungen")) {
      const ziel = bericht.zahlungsziel !== undefined ? ` | Zahlungsziel ${bericht.zahlungsziel} Tage` : "";
      process.stdout.write(`  ${bericht.anmNr} ${bericht.teilnehmer} | ${bericht.aktion} [${bericht.ergebnis}]${ziel} | ${bericht.grund}\n`);
    }
  }
  process.stdout.write(`\nZähler: ${JSON.stringify(ergebnis.zaehler)}\n`);
} else {
  process.stdout.write(`FEHLER ${ergebnis.errorCode} im Schritt ${ergebnis.step}: ${ergebnis.error}\n`);
}
process.exit(ergebnis.ok && (ergebnis.zaehler?.fehler ?? 0) === 0 ? 0 : 1);
