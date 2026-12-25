# isc-auskunft-bot

HTTP-API, die im DLRG ISC (App „Seminar“) **nur lesend** nachschlägt, wie eine Anmeldung steht (`POST /auskunft` mit `email` und `personen`, Bearer-Token). n8n ruft den Dienst zu Statusfragen aus Zammad cluster-intern auf.

Doku: [pkr-lab/docs](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02106_IscAuskunftBot/index.md).

```bash
npm ci
npm test
```
