# isc-rechnungs-bot

HTTP-API und Kommandozeile, die im DLRG ISC (`dlrg.net`, App „Seminar“) für freigegebene Seminare Rechnungen auslöst, Zahlungserinnerungen und Mahnungen verschickt. Steuert headless Chromium mit Playwright. Login, Session, Helfer, Logger, Mutex und Fehlerklassen kommen aus `../isc-news-bot/src` (`src/basis.ts`).

## Was der Bot tut

Je Teilnehmer mit Rolle „Teilnehmender“ und Status „aktiv“, immer nach aktuellem Stand im ISC:

| Stand | Aktion |
|---|---|
| Verwalter = nein, Rechnung = nein | Zahlungsziel setzen, Rechnung anlegen (Reiter Finanzen), Status „Bestätigt durch Verwalter“ (löst den Rechnungsversand aus) |
| Verwalter = nein, Rechnung = ja | Status „Bestätigt durch Verwalter“, bei Nachrücker mit späterer Fälligkeit nur Hinweis (`manuell`) |
| Verwalter = ja, unbezahlt, Fälligkeit + `ERINNERUNG_NACH_TAGEN` erreicht, noch keine Zahlungserinnerung in der Historie | Status „Zahlungserinnerung“ |
| Genau eine Zahlungserinnerung, `MAHNFRIST_TAGE` danach, unbezahlt | Status „Zahlungserinnerung“ als Mahnung |

Nachrücker: Bestätigung nach dem Meldeschluss. Dann steht das Zahlungsziel (Seminar, Tab Details, Werte für Rechnungen und Buchhaltung) auf 0, bevor die Rechnung entsteht. Vor dem Meldeschluss gilt Fälligkeit = Beginn minus `FAELLIG_VOR_BEGINN_TAGE`. Das Zahlungsziel des Seminars wird am Laufende auf den alten Wert zurückgesetzt.

## Schutz

- `SEMINAR_IDS` (Standard `388524`) ist eine harte Allowlist. Jede andere ID wird vor dem ersten Zugriff abgelehnt, jede Schreibfunktion prüft sie erneut.
- Dry-Run ist Standard. Echtes Schreiben braucht `dryRun: false` **und** `SCHREIBEN_ERLAUBT=true`.
- Vor jeder Aktion liest der Bot den Stand neu und bricht für diesen Teilnehmer ab, wenn er sich geändert hat. Nach jeder Aktion prüft er, ob sie im ISC angekommen ist.
- Fehler bei einem Teilnehmer stoppen den Lauf für die anderen nicht.

## Start

```bash
npm ci
npx playwright install chromium
export ISC_USERNAME=… ISC_PASSWORD=…
npm run lauf -- --seminar 388524
npm run lauf -- --seminar 388524 --stichtag 2026-12-09
SCHREIBEN_ERLAUBT=true npm run lauf -- --seminar 388524 --ausfuehren
```

Als Dienst: `API_TOKEN`, `ISC_USERNAME`, `ISC_PASSWORD` setzen, `npm start`, dann `POST /lauf` mit `Authorization: Bearer <API_TOKEN>` und `{"seminarId": 388524, "dryRun": true}`. `GET /healthz` und `GET /readyz` brauchen kein Token.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `ISC_USERNAME`, `ISC_PASSWORD`, `API_TOKEN` | Pflicht | Zugang und Token der API |
| `ISC_BASE_URL`, `GLIEDERUNG_EDV` | `https://dlrg.net`, `1002011` | wie im news-bot |
| `SEMINAR_IDS` | `388524` | Allowlist, kommagetrennt |
| `SCHREIBEN_ERLAUBT` | `false` | Schalter für echte Änderungen |
| `FAELLIG_VOR_BEGINN_TAGE` | `1` | Fälligkeit vor Seminarbeginn, `aus` lässt das Zahlungsziel des Seminars unverändert |
| `ERINNERUNG_NACH_TAGEN` | `1` | Tage nach Fälligkeit bis zur Erinnerung |
| `MAHNFRIST_TAGE` | `14` | Tage nach der Erinnerung bis zur Mahnung |
| `STATUS_MAIL` | `true` | „E-Mail versenden“ beim Status „Bestätigt durch Verwalter“ |
| `STEP_TIMEOUT_MS`, `LAUF_TIMEOUT_MS`, `LISTE_SETTLE_MS`, `LOCK_WAIT_MS`, `MAX_BODY_BYTES`, `PORT` | siehe `src/config.ts` | Zeitgrenzen und Port |

## Zugangsdaten im Cluster

Wie bei den anderen ISC-Bots: `ISC_USERNAME`, `ISC_PASSWORD` und `API_TOKEN` stehen als SealedSecret in `values.yaml` (`secrets.encryptedData`). `scripts/seal-isc-rechnungs-bot.sh` im Repo-Wurzelverzeichnis fragt die RPA-Zugangsdaten ab, versiegelt sie, trägt sie ein und setzt `secrets.enabled` auf `true` und `replicaCount` auf 1. Bis dahin ist der Chart mit 0 Replikas inaktiv.

## Entwicklung

`npm test` baut, führt Unit-Tests und Mock-Tests (Mock-ISC in `test/fixtures/mock-isc.ts`) aus, kein Zugriff auf das echte ISC.
