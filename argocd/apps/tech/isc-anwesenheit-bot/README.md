# isc-anwesenheit-bot

HTTP-API, die im Training-Bereich des DLRG ISC zählt, wie oft die Person hinter einer DLRG-Manager-ID in den letzten Tagen anwesend war (`POST /anwesenheiten`, Bearer-Token). n8n ruft den Dienst donnerstags cluster-intern auf.

Vollständige Doku: [300z1-isc-anwesenheit-bot.md](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/3-apps-workloads/300z1-isc-anwesenheit-bot.md).

```bash
npm ci
npm test
```
