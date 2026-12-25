# isc-nachweis-bot

HTTP-API, die im DLRG ISC (App „Seminar“) zu erkannten Nachweisen die Voraussetzungen einer Anmeldung abhakt (`POST /nachweise`, Bearer-Token). Ohne `config.modus: active` ist jeder Lauf ein Probelauf, der nichts schreibt. n8n ruft den Dienst aus der Nachweis-Erkennung cluster-intern auf.

Doku: [pkr-lab/docs](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02108_NachweisErkennung/index.md).

```bash
npm ci
npm test
```
