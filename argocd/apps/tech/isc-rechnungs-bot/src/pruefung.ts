import {
  erwarte,
  pruefeIsc,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type Pruefschritt,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { ladeGebuehren, ladeIscRegeln, ladeSeminarListe, ladeSeminarStand, ladeZahlungsziel } from "./isc/lesen.js";
import { istLesend } from "./nurlesen.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  let seminare: Array<{ id: string; anmeldungen: number }> = [];
  let ziel: { seminarId: string; anmNr: string | undefined } | undefined;
  const schritte: Pruefschritt[] = [
    {
      name: "seminarliste",
      pruefe: async (page) => {
        const jahr = new Date().getFullYear();
        seminare = await ladeSeminarListe(page, cfg, [jahr, jahr + 1]);
        erwarte(seminare.length > 0, "Seminarliste ist leer");
      },
    },
    {
      name: "teilnehmerliste",
      pruefe: async (page) => {
        const seminar = seminare.find((s) => s.anmeldungen > 0);
        if (!seminar) return { uebersprungen: "kein Seminar mit Anmeldungen" };
        const stand = await ladeSeminarStand(page, cfg, seminar.id);
        ziel = { seminarId: seminar.id, anmNr: stand.teilnehmer[0]?.anmNr };
      },
    },
    {
      name: "gebuehrenregeln",
      pruefe: async (page) => {
        if (!ziel) return { uebersprungen: "kein Seminar geöffnet" };
        await ladeIscRegeln(page, cfg, ziel.seminarId);
      },
    },
    {
      name: "zahlungsziel",
      pruefe: async (page) => {
        if (!ziel) return { uebersprungen: "kein Seminar geöffnet" };
        await ladeZahlungsziel(page, cfg, ziel.seminarId);
      },
    },
    {
      name: "teilnehmerfinanzen",
      pruefe: async (page) => {
        if (!ziel?.anmNr) return { uebersprungen: "kein Teilnehmer gefunden" };
        await ladeGebuehren(page, cfg, ziel.seminarId, ziel.anmNr);
      },
    },
  ];
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: istLesend, schritte });
}
