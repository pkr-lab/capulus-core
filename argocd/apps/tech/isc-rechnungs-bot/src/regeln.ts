export type IscGebuehr = {
  bezeichnung: string;
  modus: string;
  vergleich: number | undefined;
  wert: string;
  reihenfolge: number;
  abbruch: boolean;
};

export type IscRegeln = { gebuehren: IscGebuehr[]; rollen: Record<string, string> };

export type RegelErgebnis = { gebuehr?: string; grund: string };

const VERGLEICH_ROLLE = 30;
const VERGLEICH_SONST = 90;

function zahl(wert: unknown): number | undefined {
  const n = Number(wert);
  return wert === null || wert === "" || wert === undefined || !Number.isFinite(n) ? undefined : n;
}

export function parseIscGebuehren(text: string | undefined): IscGebuehr[] | undefined {
  let roh: unknown;
  try {
    roh = JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
  if (!Array.isArray(roh)) return undefined;
  const gebuehren: IscGebuehr[] = [];
  for (const zeile of roh as Record<string, unknown>[]) {
    const bezeichnung = String(zeile?.bezeichnung ?? "").trim();
    const modus = String(zeile?.zuweisungModusShortText ?? "").trim().toLowerCase();
    if (!bezeichnung || !modus) return undefined;
    gebuehren.push({ bezeichnung, modus, vergleich: zahl(zeile.vergleichswertId1), wert: String(zeile.wert1 ?? ""), reihenfolge: zahl(zeile.reihenfolgePruefung) ?? 0, abbruch: zeile.abbruch !== false });
  }
  return gebuehren;
}

export function hatIscRegeln(regeln: IscRegeln): boolean {
  return regeln.gebuehren.some((g) => g.modus !== "manuell");
}

export function waehleNachIscRegeln(regeln: IscRegeln, rolle: string, angeboten: string[]): RegelErgebnis {
  const rollenId = regeln.rollen[rolle];
  const immer = regeln.gebuehren.filter((g) => g.modus === "jedem");
  const bedingt = regeln.gebuehren.filter((g) => g.modus !== "jedem" && g.modus !== "manuell").sort((a, b) => a.reihenfolge - b.reihenfolge);
  if (bedingt.some((g) => g.vergleich !== VERGLEICH_ROLLE && g.vergleich !== VERGLEICH_SONST)) {
    return { grund: "Gebührenregel im ISC kann der Bot nicht auswerten" };
  }
  const nachRolle = bedingt.filter((g) => g.vergleich === VERGLEICH_ROLLE && rollenId !== undefined && g.wert === rollenId);
  if (nachRolle.length > 1 && !nachRolle[0]?.abbruch) return { grund: "mehrere Gebührenregeln im ISC greifen" };
  const treffer = nachRolle[0] ?? bedingt.find((g) => g.vergleich === VERGLEICH_SONST);
  const gewaehlt = treffer ? [...immer, treffer] : immer;
  if (gewaehlt.length !== 1 || !gewaehlt[0]) {
    return { grund: gewaehlt.length === 0 ? `keine Gebührenregel im ISC greift für Rolle ${rolle}` : "mehrere Gebührenregeln im ISC greifen" };
  }
  const name = gewaehlt[0].bezeichnung;
  const passend = angeboten.filter((option) => option.replace(/\([^()]*€\)\s*$/, "").trim() === name);
  if (passend.length !== 1 || !passend[0]) return { grund: `Gebühr „${name}“ aus der ISC-Regel steht nicht eindeutig zur Auswahl` };
  return { gebuehr: passend[0], grund: "nach Gebührenregel im ISC" };
}
