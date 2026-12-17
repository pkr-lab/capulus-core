# isc-abzeichen-bot

HTTP-API, die aus der Urkunden-App des DLRG ISC die an einem Tag abgenommenen Abzeichen liest (`GET /abnahmen?datum=JJJJ-MM-TT`, Bearer-Token). n8n ruft den Dienst donnerstags cluster-intern auf.

Vollständige Doku: [300z0-isc-abzeichen-bot.md](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/3-apps-workloads/300z0-isc-abzeichen-bot.md).

```bash
npm ci
npm test
```
