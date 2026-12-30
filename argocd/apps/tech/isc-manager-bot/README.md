# isc-manager-bot

HTTP-API, die eine Person aus SEWOBE (`mv.dlrg.net`) in das DLRG ISC (`dlrg.net`, App „Personen“) überträgt. Steuert headless Chromium mit Playwright. n8n ruft den Dienst cluster-intern auf.

Vollständige Doku (Ablauf, Mapping, Fehlercodes, Deployment, n8n, Risiken): [02103_IscManagerBot](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02103_IscManagerBot/index.md).

## API

`POST /sync` mit `Authorization: Bearer <API_TOKEN>` und JSON-Body:

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `vorname`, `nachname` | ja | Suche in SEWOBE, exakter Namensvergleich |
| `mitgliedsnummer` | nein | 13 Ziffern, löst gleichnamige Personen in SEWOBE auf |
| `dryRun` | nein | `true`: alles außer Speichern, geplante Änderungen stehen in `diff` |
| `austrittBis` | nein | `JJJJ-MM-TT`, nur mit `jahresabgleich`: prüft nur die Mitgliedschaft und sucht in SEWOBE über die Mitgliedsnummer. Geändert wird nur bei exakt gleichem Namen. Nicht aktive Personen und Austritte bis zu diesem Tag werden eingetragen, die Antwort nennt `mitglied` und `austritt` |
| `jahresabgleich` | nein | `true` (nur mit `mitgliedsnummer`): trägt bei nicht aktiven Personen den Austritt ein. Personen werden auch dann nur über den exakten Namen gefunden |

Antwort:

| Feld | Inhalt |
|---|---|
| `ok` | `true` bei `created`, `updated`, `unchanged`, `skipped` |
| `result` | `created`, `updated`, `unchanged`, `skipped` (nicht aktiv, z. B. ausgetreten) oder `error` |
| `changedFields` | Namen der geänderten Felder, keine Werte |
| `diff` | nur bei `dryRun`: Feld, alter und neuer Wert |
| `errorCode`, `step`, `error` | bei `error`: Code, Schritt und Grund |
| `warnings` | zum Beispiel `GESCHLECHT_NICHT_GESETZT` |

HTTP-Status: 200 bei `ok`, 400 ungültige Anfrage, 422 fachlicher Fehler (nichts gespeichert), 429 Dienst belegt, 502 und 504 technische Fehler.

`POST /members/new` mit Body `{ "after": "<13 Ziffern>", "window": 10 }` sucht in SEWOBE nach den Mitgliedsnummern `after + 1` bis `after + window` (Lücken erlaubt, jeder Treffer verlängert das Fenster). Antwort: `found`, `members` (`number`, `name`, `active`), `highest`, `checked`. Der Bot speichert keinen Stand.

`POST /personen/anlegen` mit Body `{ "personen": [ … ], "dryRun": true }` legt Personen aus einer Liste im ISC an und vergibt je Person die kleinste freie DLRG-Manager-ID im Bereich `NUMBER_PREFIX` plus `NUMBER_FROM` bis `NUMBER_TO` (Standard `1002011000001` bis `…020`). Belegt ist eine Nummer, wenn sie in der Personenliste des ISC steht. Pro Person sind `vorname`, `nachname` und `geburtsdatum` (JJJJ-MM-TT) Pflicht, optional `geschlecht` (`männlich`, `weiblich`, `divers`), `strasse`, `plz`, `ort`, `land` (Standard Deutschland), `mobil`, `email`. `dryRun` ist ohne Angabe `true` und legt nichts an. Antwort: `ergebnisse` mit `status` (`angelegt`, `geplant`, `vorhanden`, `fehler`), `nummer`, `warnings` und bei Fehlern `errorCode`. Eine Person mit gleichem Namen und Geburtsdatum wird nicht neu angelegt: Hat sie schon eine DLRG-Manager-ID (oder gibt es mehrere Treffer), ist der Status `vorhanden` und nichts wird geändert. Hat sie keine, bekommt sie nur die Nummer (`ergaenzt`, im Testlauf `geplant` mit `vorhanden: true`). Optional `trainingsgruppe` (Name oder ID einer aktiven Trainingsgruppe): Der Bot trägt die Person nach dem Anlegen in der Training-App in diese Gruppe ein und prüft es über die Teilnehmerliste der Gruppe. Eine unbekannte oder mehrdeutige Gruppe (`GRUPPE_UNBEKANNT`) verhindert das Anlegen. Klappt nur das Eintragen, ist die Person angelegt und der Status `teilweise` (`GRUPPE_FEHLGESCHLAGEN`). Es entsteht keine Mitgliedschaft. Ist der Bereich voll, meldet der Bot `KEINE_NUMMER_FREI`.

`GET /healthz` und `GET /readyz` brauchen kein Token.

## Umgebungsvariablen

| Variable | Quelle | Bedeutung |
|---|---|---|
| `API_TOKEN` | Secret | Bearer-Token der API |
| `ISC_USERNAME`, `ISC_PASSWORD` | Secret | ISC-Zugang |
| `SEWOBE_USERNAME`, `SEWOBE_PASSWORD` | Secret | SEWOBE-Zugang |
| `SEWOBE_TOTP_SECRET` | Secret | Base32-Secret des zweiten Faktors, der Bot erzeugt die Codes selbst |
| `ISC_BASE_URL`, `SEWOBE_BASE_URL` | ConfigMap | Standard `https://dlrg.net` und `https://mv.dlrg.net` |
| `GLIEDERUNG_EDV` | ConfigMap | Standard `1002011` |
| `MITGLIEDSCHAFT_GLIEDERUNG` | ConfigMap | Standard `Ortsgruppe Andernach e.V.` |
| `MITGLIEDSCHAFT_SUCHBEGRIFF` | ConfigMap | Name der Gliederung ohne Bezeichnung, wird mit angehängtem Leerzeichen ins ISC-Feld getippt, Standard `Andernach` |
| `NUMBER_PREFIX`, `NUMBER_FROM`, `NUMBER_TO` | ConfigMap | Nummernbereich für `/personen/anlegen` (7 Ziffern Präfix, Zähler von bis) |
| `STEP_TIMEOUT_MS`, `SEARCH_TIMEOUT_MS`, `SEARCH_SETTLE_MS` (Wartezeit nach der SEWOBE-Sucheingabe, Standard 20000), `NUMBER_SEARCH_SETTLE_MS` (längste Wartezeit je Nummernsuche, endet früher, sobald der Treffer erscheint, Standard 20000), `MEMBERS_TIMEOUT_MS` (Gesamtlauf von `/members/new`, Standard 900000), `SAVE_TIMEOUT_MS`, `SYNC_TIMEOUT_MS`, `LOCK_WAIT_MS`, `MAX_BODY_BYTES` | ConfigMap | Zeitgrenzen und Body-Größe |

Secrets nur als SealedSecret: `scripts/seal-isc-manager-bot.sh` im Repo-Wurzelverzeichnis versiegelt alle sechs Werte und trägt sie in `values.yaml` ein.

## n8n

Workflow `argocd/apps/tech/n8n/workflows/isc-manager-bot-sync.json`: IMAP-Trigger (Ordner `NewUebertrag`) und Test-Formular (Vorname, Nachname, DLRG-Manager-ID, Testlauf). Beide rufen `POST /sync` auf. Das Mailformat ist noch nicht festgelegt, der Mail-Pfad liest vorläufig JSON mit `vorname`, `nachname` und optional `mitgliedsnummer`.

Workflow `isc-manager-bot-neue-mitglieder.json`: täglich 07:30 und 17:30 `POST /members/new` ab der zuletzt gemerkten Mitgliedsnummer (Workflow-Static-Data, Erststart über `startNummer` im Node „Konfiguration“), neue Mitglieder gehen per ntfy an das Thema `isc-manager` und werden danach einzeln per `POST /sync` ins ISC übertragen (Ergebnis je Person als Meldung).

Workflow `isc-manager-bot-personen-anlegen.json`: IMAP-Trigger (Ordner `NewPerson`), liest die JSON-Datei aus dem Anhang und ruft `POST /personen/anlegen` auf. Pro Person geht eine Meldung („Person bekommt Nr. 011“) über „Publish: Benachrichtigung“ in den Chat News. `testModus` im Node „Konfiguration“ steht auf `true` (Dry-Run).

Workflow `isc-nummer-vergeben.json`: Formular, über das ein Kind angelegt wird und die nächste freie DLRG-Manager-ID bekommt (`POST /personen/anlegen` mit einer Person). Das Ergebnis geht in den Chat Abzeichen und steht auf der Formularseite.

## Entwicklung

```bash
npm ci
npx playwright install chromium
npm test
```

`npm test` führt Typecheck, Unit-Tests und Mock-Tests (Mock-SEWOBE und Mock-ISC) aus, kein Zugriff auf die echten Systeme. `npm run smoke` macht einen Dry-Run gegen die echten Systeme mit `ISC_*`, `SEWOBE_*`, `SMOKE_VORNAME` und `SMOKE_NACHNAME` aus der Umgebung.
