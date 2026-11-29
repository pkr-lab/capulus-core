export type Tag = { j: number; m: number; t: number };

export type Jetzt = { tag: Tag; minuten: number };

const BERLIN = "Europe/Berlin";

function utcMillis(j: number, m: number, t: number, stunde = 0, minute = 0): number {
  return Date.UTC(j, m - 1, t, stunde, minute);
}

export function tagAlsText(tag: Tag): string {
  return `${String(tag.t).padStart(2, "0")}.${String(tag.m).padStart(2, "0")}.${tag.j}`;
}

export function parseDeTag(text: string): Tag | undefined {
  const match = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
  if (!match) return undefined;
  return validTag({ t: Number(match[1]), m: Number(match[2]), j: Number(match[3]) });
}

export function parseIsoTag(text: string): Tag | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text.trim());
  if (!match) return undefined;
  return validTag({ j: Number(match[1]), m: Number(match[2]), t: Number(match[3]) });
}

function validTag(tag: Tag): Tag | undefined {
  const date = new Date(utcMillis(tag.j, tag.m, tag.t));
  if (date.getUTCFullYear() !== tag.j || date.getUTCMonth() !== tag.m - 1 || date.getUTCDate() !== tag.t) return undefined;
  return tag;
}

export function minutenVon(tag: Tag, stunde: number, minute: number): number {
  return utcMillis(tag.j, tag.m, tag.t, stunde, minute) / 60_000;
}

export function parseDeZeitpunkt(text: string): { tag: Tag; minuten: number } | undefined {
  const tag = parseDeTag(text);
  if (!tag) return undefined;
  const zeit = /(\d{1,2}):(\d{2})/.exec(text);
  const stunde = zeit ? Number(zeit[1]) : 0;
  const minute = zeit ? Number(zeit[2]) : 0;
  return { tag, minuten: minutenVon(tag, stunde, minute) };
}

export function tageZwischen(von: Tag, bis: Tag): number {
  return Math.round((utcMillis(bis.j, bis.m, bis.t) - utcMillis(von.j, von.m, von.t)) / 86_400_000);
}

export function addTage(tag: Tag, tage: number): Tag {
  const date = new Date(utcMillis(tag.j, tag.m, tag.t) + tage * 86_400_000);
  return { j: date.getUTCFullYear(), m: date.getUTCMonth() + 1, t: date.getUTCDate() };
}

export function jetztBerlin(now: Date): Jetzt {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BERLIN,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const tag = { j: get("year"), m: get("month"), t: get("day") };
  return { tag, minuten: minutenVon(tag, get("hour"), get("minute")) };
}

export function parseStichtag(text: string): Jetzt | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(text.trim());
  if (!match) return undefined;
  const tag = parseIsoTag(match[1] ?? "");
  if (!tag) return undefined;
  return { tag, minuten: minutenVon(tag, Number(match[2] ?? "0"), Number(match[3] ?? "0")) };
}

export function parseBeginn(text: string): Tag | undefined {
  const bereich = /(\d{1,2})\.(\d{1,2})\.(?:\s*(\d{4}))?\s*-\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
  if (bereich) {
    const endJahr = Number(bereich[6]);
    const startMonat = Number(bereich[2]);
    const endMonat = Number(bereich[5]);
    const startJahr = bereich[3] ? Number(bereich[3]) : startMonat > endMonat ? endJahr - 1 : endJahr;
    return validTag({ t: Number(bereich[1]), m: startMonat, j: startJahr });
  }
  return parseDeTag(text);
}
