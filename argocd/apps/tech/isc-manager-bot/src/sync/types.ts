export type SewobePerson = {
  vorname: string;
  nachname: string;
  geburtstag: string;
  anrede: string;
  mitgliedsnummer: string;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  telefon: string;
  mobil: string;
  email: string;
  eintritt: string;
  austritt?: string;
};

export type Gender = "0" | "1" | "2";

export type ContactType = "2" | "3";

export type Contact = {
  type: ContactType;
  value: string;
};

export type Target = {
  vorname: string;
  nachname: string;
  gebdate: string;
  gender: Gender | undefined;
  dlrgManagerId: string;
  strasse: string | undefined;
  plz: string | undefined;
  ort: string | undefined;
  land: string | undefined;
  eintritt: string | undefined;
  festnetz: string | undefined;
  contacts: Contact[];
  warnings: string[];
};

export type ListedMembership = {
  id: string;
  edv: string;
  nummer: string;
  eintritt: string;
  austritt?: string;
};

export type Candidate = {
  uid: string;
  vorname: string;
  nachname: string;
  gebdate: string;
  dlrgManagerId: string;
  memberships: ListedMembership[];
};

export type IscAddress = {
  locId: string | undefined;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
};

export type IscMembership = {
  id: string;
  nummer: string;
  eintritt: string;
  austritt?: string;
};

export type IscState = {
  vorname: string;
  nachname: string;
  gebdate: string;
  gender: string;
  dlrgManagerId: string;
  membership: IscMembership | undefined;
  contacts: Contact[];
  address: IscAddress | undefined;
};

export type FieldChange = {
  field: string;
  old: string;
  new: string;
};

export type GrunddatenValues = {
  vorname?: string;
  nachname?: string;
  gebdate?: string;
  gender?: Gender;
  dlrgManagerId?: string;
};

export type AddressValues = {
  strasse: string;
  plz: string;
  ort: string;
  land: string;
};

export type MembershipValues = {
  nummer: string;
  eintritt: string | undefined;
  austritt?: string;
};

export type Plan = {
  changes: FieldChange[];
  grunddaten: GrunddatenValues;
  address: { kind: "none" } | { kind: "update" | "create"; values: AddressValues };
  membership: { kind: "none" } | { kind: "update" | "create"; values: MembershipValues };
  contacts: Contact[];
};

export type SyncOutcome = "created" | "updated" | "unchanged" | "skipped" | "error";
