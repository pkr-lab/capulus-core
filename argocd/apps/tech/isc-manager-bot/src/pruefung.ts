import {
  erwarte,
  nurLesend,
  pruefeIsc,
  vorhanden,
  type BrowserLauncher,
  type PruefErgebnis,
  type Pruefschritt,
  type RunLock,
} from "./basis.js";
import type { Config } from "./config.js";
import { loadCandidates, loadManagerIds, loadMembership, readCreateCountryOptions, readState } from "./isc/personen.js";
import { ISC } from "./isc/selectors.js";
import { loadGroups } from "./isc/training.js";
import type { Logger } from "./logger.js";

export function iscPruefung(cfg: Config, launch: BrowserLauncher, lock: RunLock, log: Logger): Promise<PruefErgebnis> {
  let managerId: string | undefined;
  const schritte: Pruefschritt[] = [
    {
      name: "personenliste",
      pruefe: async (page) => {
        managerId = [...(await loadManagerIds(page, cfg))][0];
        erwarte(managerId !== undefined, "Keine Person mit Manager-ID in der Personenliste erkannt");
      },
    },
    {
      name: "personenformular",
      pruefe: async (page) => {
        if (!managerId) return { uebersprungen: "keine Person gefunden" };
        const [person] = await loadCandidates(page, cfg, {
          dlrgManagerId: managerId,
          vorname: "",
          nachname: "",
          gebdate: "",
          gender: undefined,
          strasse: undefined,
          plz: undefined,
          ort: undefined,
          land: undefined,
          eintritt: undefined,
          festnetz: undefined,
          contacts: [],
          warnings: [],
        });
        erwarte(person !== undefined, "Person nicht in der Liste wiedergefunden");
        await readState(page, cfg, person.uid, await loadMembership(page, cfg, person.uid).then(() => undefined));
        await vorhanden(page, [ISC.grunddaten.submit, ISC.contact.addButton, ISC.contact.save, ISC.address.form], cfg.stepTimeoutMs);
      },
    },
    {
      name: "neuanlage",
      pruefe: async (page) => {
        erwarte((await readCreateCountryOptions(page, cfg)).length > 0, "Keine Länderauswahl erkannt");
        const felder = Object.entries(ISC.create).filter(([name]) => name !== "countryOptions");
        await vorhanden(page, felder.map(([, selektor]) => selektor), cfg.stepTimeoutMs);
      },
    },
    {
      name: "training",
      pruefe: async (page) => {
        erwarte((await loadGroups(page, cfg)).length > 0, "Keine Trainingsgruppe erkannt");
      },
    },
  ];
  return pruefeIsc({ cfg, launch, lock, log, erlaubt: nurLesend(["gruppenAnwesenheiten"]), schritte });
}
