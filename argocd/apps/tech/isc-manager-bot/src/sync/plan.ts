import { IscBotError } from "../basis.js";
import { collapse, normalizeName } from "../text.js";
import { CONTACT_LABEL, GENDER_LABEL, sameContactValue } from "./mapping.js";
import type { AddressValues, Contact, FieldChange, Gender, IscAddress, IscState, Plan, Target } from "./types.js";

function genderLabel(value: string): string {
  return value === "0" || value === "1" || value === "2" ? GENDER_LABEL[value as Gender] : "";
}

function differs(a: string, b: string): boolean {
  return collapse(a) !== collapse(b);
}

function planAddress(current: IscAddress | undefined, target: Target, changes: FieldChange[]): Plan["address"] {
  const wanted: Record<keyof AddressValues, string | undefined> = {
    strasse: target.strasse,
    plz: target.plz,
    ort: target.ort,
    land: target.land,
  };
  const merged: AddressValues = {
    strasse: current?.strasse ?? "",
    plz: current?.plz ?? "",
    ort: current?.ort ?? "",
    land: current?.land ?? "",
  };
  const found: FieldChange[] = [];
  for (const field of ["strasse", "plz", "ort", "land"] as const) {
    const next = wanted[field];
    if (next === undefined) continue;
    const old = merged[field];
    const same = field === "land" ? normalizeName(old) === normalizeName(next) : !differs(old, next);
    if (same) continue;
    found.push({ field, old, new: next });
    merged[field] = next;
  }
  if (found.length === 0) return { kind: "none" };
  changes.push(...found);
  return { kind: current ? "update" : "create", values: merged };
}

function planContacts(current: Contact[], target: Target, changes: FieldChange[]): Contact[] {
  const wanted: Contact[] = [];
  for (const contact of target.contacts) {
    const existing = current.find((entry) => entry.type === contact.type);
    if (existing && sameContactValue(contact.type, existing.value, contact.value)) continue;
    changes.push({ field: CONTACT_LABEL[contact.type], old: existing?.value ?? "", new: contact.value });
    wanted.push(contact);
  }
  const hasMobil = target.contacts.some((contact) => contact.type === "2");
  if (!hasMobil && target.festnetz !== undefined && !current.some((entry) => entry.type === "2")) {
    changes.push({ field: CONTACT_LABEL["2"], old: "", new: target.festnetz });
    wanted.push({ type: "2", value: target.festnetz });
  }
  return wanted;
}

function planMembership(state: IscState["membership"], target: Target, membershipName: string, changes: FieldChange[]): Plan["membership"] {
  const values = { nummer: target.dlrgManagerId, eintritt: target.eintritt };
  if (!state) {
    changes.push({ field: "mitgliedschaft", old: "", new: membershipName });
    if (target.eintritt !== undefined) changes.push({ field: "eintritt", old: "", new: target.eintritt });
    return { kind: "create", values };
  }
  let changed = false;
  if (collapse(state.nummer) !== target.dlrgManagerId) {
    changes.push({ field: "mitgliedschaftsnummer", old: state.nummer, new: target.dlrgManagerId });
    changed = true;
  }
  if (target.eintritt !== undefined && state.eintritt !== target.eintritt) {
    changes.push({ field: "eintritt", old: state.eintritt, new: target.eintritt });
    changed = true;
  }
  return changed ? { kind: "update", values } : { kind: "none" };
}

export function planUpdate(state: IscState, target: Target, membershipName: string): Plan {
  const changes: FieldChange[] = [];
  const grunddaten: Plan["grunddaten"] = {};

  if (differs(state.vorname, target.vorname)) {
    changes.push({ field: "vorname", old: state.vorname, new: target.vorname });
    grunddaten.vorname = target.vorname;
  }
  if (differs(state.nachname, target.nachname)) {
    changes.push({ field: "nachname", old: state.nachname, new: target.nachname });
    grunddaten.nachname = target.nachname;
  }
  if (state.gebdate !== target.gebdate) {
    changes.push({ field: "geburtsdatum", old: state.gebdate, new: target.gebdate });
    grunddaten.gebdate = target.gebdate;
  }
  if (target.gender !== undefined && state.gender !== target.gender) {
    changes.push({ field: "geschlecht", old: genderLabel(state.gender), new: genderLabel(target.gender) });
    grunddaten.gender = target.gender;
  }
  if (state.dlrgManagerId !== target.dlrgManagerId) {
    changes.push({ field: "dlrgManagerId", old: state.dlrgManagerId, new: target.dlrgManagerId });
    grunddaten.dlrgManagerId = target.dlrgManagerId;
  }

  const address = planAddress(state.address, target, changes);

  const contacts = planContacts(state.contacts, target, changes);
  const membership = planMembership(state.membership, target, membershipName, changes);

  return { changes, grunddaten, address, membership, contacts };
}

export function planCreate(target: Target, membershipName: string): Plan {
  if (target.gender === undefined) {
    throw new IscBotError("GESCHLECHT_FEHLT", "Neue Person kann nicht angelegt werden: Anrede in SEWOBE liefert kein Geschlecht", {
      step: "plan",
    });
  }
  const changes: FieldChange[] = [
    { field: "vorname", old: "", new: target.vorname },
    { field: "nachname", old: "", new: target.nachname },
    { field: "geburtsdatum", old: "", new: target.gebdate },
    { field: "geschlecht", old: "", new: genderLabel(target.gender) },
    { field: "dlrgManagerId", old: "", new: target.dlrgManagerId },
  ];
  const address = planAddress(undefined, target, changes);
  const contacts = planContacts([], target, changes);
  const membership = planMembership(undefined, target, membershipName, changes);
  return {
    changes,
    grunddaten: {
      vorname: target.vorname,
      nachname: target.nachname,
      gebdate: target.gebdate,
      gender: target.gender,
      dlrgManagerId: target.dlrgManagerId,
    },
    address,
    membership,
    contacts,
  };
}

export function planAustritt(current: IscState["membership"], target: Target, austritt: string, membershipName: string): Plan {
  const changes: FieldChange[] = [];
  const values = { nummer: target.dlrgManagerId, eintritt: target.eintritt, austritt };
  if (!current) changes.push({ field: "mitgliedschaft", old: "", new: membershipName });
  else if (current.nummer.trim() !== values.nummer) changes.push({ field: "mitgliedschaftsnummer", old: current.nummer, new: values.nummer });
  if (values.eintritt !== undefined && current?.eintritt !== values.eintritt) changes.push({ field: "eintritt", old: current?.eintritt ?? "", new: values.eintritt });
  if (current?.austritt !== austritt) changes.push({ field: "austritt", old: current?.austritt ?? "", new: austritt });
  const kind = !current ? "create" : changes.length > 0 ? "update" : "none";
  return { grunddaten: {}, address: { kind: "none" }, membership: kind === "none" ? { kind } : { kind, values }, contacts: [], changes };
}
