export const ISC_SEL = {
  login: {
    form: 'form[name="Login"]',
    user: 'input[name="auth[user]"]',
    pass: "#passwordInput",
    stayLoggedIn: "#stayLoggedInBig",
    submit: 'button[type="submit"], input[type="submit"]',
  },
  logout: "#LogoutButton",
  gliederung: {
    navbarTitle: "a#navbarDropdownMenuLink[title]",
    activeItem: "#gldPickerMenu .dropdown-item.active",
    changeInput: "input#edvnummer",
    changeForm: "form#changeGliederung",
    edvSuffix: "#gld",
  },
  seminar: {
    planung: "#LehrgangUebersicht",
    teilnehmerTabelle: "#seminarTeilnehmerEventsTable",
    auswahl: 'input[name="teilnehmerAuswahlAusTeilnehmerList[]"]',
    voraussetzungen: "#teilnehmerVoraussetzungNachweisliste",
  },
  kontakt: {
    formular: "#personcontactform",
    zeilen: '#personcontactform [id^="personcontactrow"]',
    typ: "select[name$='[contact_type]']",
    wert: "[name$='[contact_entry]']",
    typEmail: "3",
  },
} as const;
