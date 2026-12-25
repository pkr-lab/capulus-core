import type { Page } from "playwright";
import type { Config } from "../config.js";
import { IscBotError, isPlaywrightTimeout, requireAttached } from "../basis.js";
import type { ListenZeile } from "../einteilung.js";
import type { Vergleich } from "../vergleich.js";
import { SEL } from "./selectors.js";

export async function ladeDuplikate(page: Page, cfg: Config): Promise<ListenZeile[]> {
  const step = "liste";
  const ergebnis = await page.evaluate(
    async (args) => {
      const response = await fetch(args.url, { credentials: "same-origin", signal: AbortSignal.timeout(args.timeout) });
      if (!response.ok) return { fehler: `HTTP ${response.status}`, zeilen: [] };
      const dokument = new DOMParser().parseFromString(await response.text(), "text/html");
      const tabelle = dokument.querySelector(args.tabelle);
      if (!tabelle) return { fehler: "Duplikatliste fehlt", zeilen: [] };
      const text = (element: Element | undefined): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
      const zeilen = [...tabelle.querySelectorAll("tbody tr")].flatMap((tr) => {
        const box = tr.querySelector<HTMLInputElement>(args.auswahl);
        if (!box) return [];
        const zellen = [...(tr as HTMLTableRowElement).cells];
        return [
          {
            id: box.value,
            name: text(zellen[0]).replace(/\s*\(\d+\)$/, ""),
            geburtsdatum: text(zellen[1]),
            wohnort: text(zellen[2]),
            gliederungen: [...(zellen[3]?.querySelectorAll("li") ?? [])].map((li) => text(li)),
          },
        ];
      });
      return { fehler: "", zeilen };
    },
    { url: SEL.urls.liste, tabelle: SEL.liste.formular, auswahl: SEL.liste.auswahl, timeout: cfg.listeTimeoutMs },
  );
  if (ergebnis.fehler !== "") throw new IscBotError("FORM_CHANGED", `Duplikate nicht lesbar (${ergebnis.fehler})`, { step });
  return ergebnis.zeilen;
}

export async function oeffneVergleich(page: Page, cfg: Config, ids: [string, string]): Promise<Vergleich> {
  const step = "vergleich";
  await page.goto(`${cfg.iscBaseUrl}${SEL.urls.start}`, { waitUntil: "domcontentloaded", timeout: cfg.listeTimeoutMs });
  try {
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: cfg.listeTimeoutMs }),
      page.evaluate(
        ({ aktion, paar }) => {
          const form = document.createElement("form");
          form.method = "post";
          form.action = aktion;
          for (const id of paar) {
            const input = document.createElement("input");
            input.type = "hidden";
            input.name = "checkboxDuplikat[]";
            input.value = id;
            form.appendChild(input);
          }
          document.body.appendChild(form);
          form.submit();
        },
        { aktion: SEL.urls.vergleich, paar: ids },
      ),
    ]);
  } catch (error) {
    if (isPlaywrightTimeout(error)) throw new IscBotError("TIMEOUT", "Vergleichsmaske lädt nicht", { step });
    throw error;
  }
  return leseVergleich(page, cfg, ids);
}

export async function leseVergleich(page: Page, cfg: Config, ids: [string, string]): Promise<Vergleich> {
  const step = "vergleich";
  await requireAttached(page.locator(SEL.vergleich.formular), cfg.stepTimeoutMs, SEL.vergleich.formular, step);
  const vergleich = await page.evaluate(
    ({ formular, paar }) => {
      const form = document.querySelector(formular);
      const wert = (name: string): string => form?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value ?? "";
      const felder: Record<string, Record<string, { id: string; text: string; sperrtLoeschen: boolean }[]>> = {};
      const loeschbar: Record<string, boolean> = {};
      for (const id of paar) {
        const knopf = document.getElementById(`trash_${id}`);
        loeschbar[id] = knopf !== null && !knopf.classList.contains("d-none");
        for (const zelle of document.querySelectorAll(`[id^="zelle_"][id$="_${id}"]`)) {
          const feld = zelle.id.slice("zelle_".length, -(id.length + 1));
          const eintraege = [...zelle.querySelectorAll("label")].map((label) => {
            const kopie = label.cloneNode(true) as HTMLElement;
            kopie.querySelectorAll("i, input").forEach((e) => e.remove());
            kopie.querySelectorAll("li").forEach((li) => li.prepend(" "));
            return {
              id: label.querySelector<HTMLInputElement>("input")?.value ?? "",
              text: (kopie.textContent ?? "").replace(/\s+/g, " ").trim(),
              sperrtLoeschen: label.closest(`.personenLoeschenVerhindern_${id}`) !== null,
            };
          });
          felder[feld] = { ...felder[feld], [id]: eintraege.filter((e) => e.text !== "") };
        }
      }
      return { person1: wert("personUid1"), person2: wert("personUid2"), loeschbar, felder };
    },
    { formular: SEL.vergleich.formular, paar: ids },
  );
  const gezeigt = new Set([vergleich.person1, vergleich.person2]);
  if (!ids.every((id) => gezeigt.has(id)) || !vergleich.felder.name) {
    throw new IscBotError("FORM_CHANGED", "Vergleichsmaske zeigt nicht das gewählte Paar", { step });
  }
  return vergleich;
}
