# isc-abzeichen-bot

HTTP-API, die aus der Urkunden-App des DLRG ISC die an einem Tag abgenommenen Abzeichen liest (`GET /abnahmen?datum=JJJJ-MM-TT`, Bearer-Token). n8n ruft den Dienst donnerstags cluster-intern auf.

Vollständige Doku: [02101_IscAbzeichenBot](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02101_IscAbzeichenBot/index.md).

```bash
npm ci
npm test
```
