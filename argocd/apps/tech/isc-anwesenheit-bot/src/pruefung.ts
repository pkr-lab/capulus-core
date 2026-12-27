import {
  erwarte,
  nurLesend,
  pruefeIsc,
  type BrowserLauncher,
  type Logger,
  type PruefErgebnis,
  type Pruefschritt,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { normalisierePersonen } from "./auswertung.js";
import { ladeEmails } from "./kontakt.js";
import { ladeSeminarListe, ladeTerminDaten } from "./seminare.js";
import { ladeTrainingsdaten } from "./training.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  let personUid: number | undefined;
  let seminarId: string | undefined;
  const schritte: Pruefschritt[] = [
    {
      name: "training",
      pruefe: async (page) => {
        const daten = await ladeTrainingsdaten(page, cfg);
        const personen = normalisierePersonen(daten.teilnehmer);
        erwarte(personen.length > 0, "Keine Person in der Teilnehmerliste erkannt");
        erwarte(daten.gruppen.length > 0, "Keine Trainingsgruppe erkannt");
        personUid = personen[0]!.personUid;
      },
    },
    {
      name: "seminarliste",
      pruefe: async (page) => {
        const jahr = new Date().getFullYear();
        const liste = await ladeSeminarListe(page, cfg, [jahr - 1, jahr]);
        erwarte(liste.length > 0, "Seminarliste ist leer");
        seminarId = liste[0]!.id;
      },
    },
    {
      name: "seminartermine",
      pruefe: async (page) => {
        if (!seminarId) return { uebersprungen: "kein Seminar gefunden" };
        await ladeTerminDaten(page, cfg, seminarId);
      },
    },
    {
      name: "kontaktformular",
      pruefe: async (page) => {
        if (personUid === undefined) return { uebersprungen: "keine Person gefunden" };
        await ladeEmails(page, cfg, personUid);
      },
    },
  ];
  const erlaubt = nurLesend(["loadTeilnehmerListe", "gruppenAnwesenheiten"]);
  return pruefeIsc({ cfg, launch, lock, log, erlaubt, schritte });
}
