export const SEL = {
  liste: {
    tabelle: "#seminarTeilnehmerEventsTable",
    zeilen: "#seminarTeilnehmerEventsTable tbody tr",
    keineEintraege: "no-records-found",
    kopf: "#seminarTeilnehmerEventsTable thead th",
    auswahl: 'input[name="teilnehmerAuswahlAusTeilnehmerList[]"]',
    fuss: ".fixed-table-pagination .pagination-detail",
    meldeDatum: "#LehrgangDetailsMeldeschlussDatum",
    meldeZeit: "#LehrgangDetailsMeldeschlussZeit",
    zahlungsziel: "#fin_zahlungsziel",
    seminarKopf: "main",
    kostenfrei: 'input[name="kostenfrei"]:checked',
  },
  planung: {
    tabelle: "#LehrgangUebersicht",
  },
  teilnehmer: {
    rechnungForm: "#teilnehmerRechnungAnlegen",
    gewaehlteGebuehr: 'select[name="rechnungsposition[]"] option:checked',
  },
} as const;

export function listeUrl(baseUrl: string, seminarId: string): string {
  return `${baseUrl}/apps/seminar?page=planung&id=${seminarId}&sub=lehrgangTabTeilnehmer`;
}

export function planungUrl(baseUrl: string): string {
  return `${baseUrl}/apps/seminar?page=planung`;
}

export function teilnehmerUrl(baseUrl: string, seminarId: string, anmNr: string): string {
  return `${baseUrl}/apps/seminar?page=planung&id=${seminarId}&anm_nr=${anmNr}&sub=tnTabFinanzen`;
}
