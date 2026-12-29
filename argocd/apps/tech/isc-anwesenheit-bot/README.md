# isc-anwesenheit-bot

HTTP-API, die im Training-Bereich des DLRG ISC zählt, wie oft die Person hinter einer DLRG-Manager-ID in den letzten Tagen anwesend war (`POST /anwesenheiten`, Bearer-Token). n8n ruft den Dienst donnerstags cluster-intern auf.

`POST /nichtmitglieder` liefert Personen mit Mitgliedsnummer, die in den Trainingsgruppen als Nicht-Mitglied stehen (Workflow `isc-mitglieder-jahresabgleich.json`).

Vollständige Doku: [02102_IscAnwesenheitBot](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02102_IscAnwesenheitBot/index.md).

```bash
npm ci
npm test
```
