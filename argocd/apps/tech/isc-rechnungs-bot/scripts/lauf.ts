import { loadConfig } from "../src/config.js";
import { RunLock, ValidationError, logger } from "../src/basis.js";
import { RechnungsRunner, launchChromium, type AktionBericht } from "../src/runner.js";
import { validateLaufRequest } from "../src/validation.js";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function zeile(bericht: AktionBericht): string {
  const ziel = bericht.zahlungsziel !== undefined ? ` | Zahlungsziel ${bericht.zahlungsziel} Tage` : "";
  const neu = bericht.neuerStatus ? ` -> ${bericht.neuerStatus}` : "";
  const fehler = bericht.fehler ? ` | FEHLER: ${bericht.fehler}` : "";
  return `${bericht.anmNr} ${bericht.teilnehmer} | ${bericht.alterStatus}${neu}${ziel} | ${bericht.aktion} [${bericht.ergebnis}] | ${bericht.grund}${fehler}`;
}

const seminarId = argument("--seminar");
const ausfuehren = process.argv.includes("--ausfuehren");
const stichtag = argument("--stichtag");

const cfg = loadConfig({ API_TOKEN: "lauf", ...process.env });
logger.registerSecret(cfg.iscPassword);

let anfrage;
try {
  anfrage = validateLaufRequest({ seminarId, dryRun: !ausfuehren, ...(stichtag ? { stichtag } : {}) }, cfg);
} catch (error) {
  const text = error instanceof ValidationError ? `${error.message}: ${error.details.join("; ")}` : error instanceof Error ? error.message : String(error);
  process.stderr.write(`${text}\nAufruf: npm run lauf -- --seminar <ID> [--ausfuehren] [--stichtag JJJJ-MM-TT[Thh:mm]]\n`);
  process.exit(2);
}

const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger);
const ergebnis = await runner.lauf(anfrage);

process.stdout.write(`\n${ergebnis.dryRun ? "DRY-RUN (es wurde nichts geändert)" : "ECHTER LAUF"} | Seminar ${ergebnis.seminarId} | Stichtag ${ergebnis.stichtag ?? "-"}\n`);
if (ergebnis.ok) {
  process.stdout.write(`Meldeschluss vorbei: ${ergebnis.meldeschlussVorbei ? "ja" : "nein"} | Zahlungsziel Seminar: ${ergebnis.zahlungszielSeminar} Tage\n`);
  for (const bericht of ergebnis.aktionen) process.stdout.write(`${zeile(bericht)}\n`);
  process.stdout.write(`Zähler: ${JSON.stringify(ergebnis.zaehler)}\n`);
  if (ergebnis.zahlungszielZurueckgesetzt === false) process.stdout.write("ACHTUNG: Zahlungsziel des Seminars konnte nicht zurückgesetzt werden\n");
} else {
  process.stdout.write(`FEHLER ${ergebnis.errorCode} im Schritt ${ergebnis.step}: ${ergebnis.error}\n`);
}
const fehler = ergebnis.zaehler?.fehler ?? 0;
process.exit(ergebnis.ok && fehler === 0 && ergebnis.zahlungszielZurueckgesetzt !== false ? 0 : 1);
