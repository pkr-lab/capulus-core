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
    },
    status: {
        oeffnen: 'button[onclick*="SeminarModalTnChangeStatus"]',
        modal: "#SeminarModalTnChangeStatus",
        auswahl: "#teilnehmerStatusWechselNeuerStatus",
        mailJa: "#sendMailStatus1Button",
        mailNein: "#sendMailStatus0Button",
        absenden: "#teilnehmerUebersichtFormStatusSubmitreal",
    },
    teilnehmer: {
        finanzen: "#tnTabFinanzen",
        statusTab: "#tnTabStatus",
        rechnungForm: "#teilnehmerRechnungAnlegen",
        statusBdV: "#statusBdV",
        position: 'select[name="rechnungsposition[]"]',
        anlegen: 'input[name="teilnehmerFormRechnungAnlegenSubmit"]',
    },
    finanzen: {
        jahr: "#jahr",
        seminar: "#lehrgang_id",
        zeilen: "main table tbody tr",
        kopf: "main table thead th",
        fuss: ".fixed-table-pagination .pagination-detail",
    },
};
export function listeUrl(baseUrl, seminarId) {
    return `${baseUrl}/apps/seminar?page=planung&id=${seminarId}&sub=lehrgangTabTeilnehmer`;
}
export function detailsUrl(baseUrl, seminarId) {
    return `${baseUrl}/apps/seminar?page=planung&action=edit&id=${seminarId}&sub=lehrgangTabDetails`;
}
export function teilnehmerUrl(baseUrl, seminarId, anmNr, sub) {
    const suffix = sub ? `&sub=${sub}` : "";
    return `${baseUrl}/apps/seminar?page=planung&id=${seminarId}&anm_nr=${anmNr}${suffix}`;
}
export function finanzenUrl(baseUrl) {
    return `${baseUrl}/apps/seminar?page=finanzen`;
}
