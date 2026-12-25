export const SEL = {
  urls: {
    start: "/apps/personen",
    liste: "/apps/personen?page=duplikate&checkGeburtstag=1&doppelnamen=1&overview=1",
    vergleich: "/apps/personen?page=duplikate",
  },
  liste: {
    formular: "#checkbox_multiForm",
    auswahl: 'input[name="checkboxDuplikat[]"]',
  },
  vergleich: {
    formular: "#duplikatsForm",
    allesNachLinks: '#duplikatsForm button[name="action"][value="auto_move_left"]',
    allesNachRechts: '#duplikatsForm button[name="action"][value="auto_move_right"]',
    eintragLoeschen: (feld: string, person: string, eintrag: string) =>
      `#zelle_${feld}_${person} [onclick^="feldLoeschen("][onclick*="'${feld}', '${eintrag}'"]`,
    loeschen: (id: string) => `#trash_${id}`,
    bestaetigen: ".bootbox.modal.show button.btn-danger",
  },
} as const;
