# isc-duplikate-bot

HTTP-API, die im DLRG ISC (App „Personen“, Datenqualität, Duplikate) doppelte Personen meldet (`GET /duplikate`, nur lesend) und ein freigegebenes Paar zusammenführt (`POST /zusammenfuehren`) und alle sicheren Paare nacheinander (`POST /automatik`). Beide ohne `testlauf: false` nur als Testlauf. Bearer-Token, n8n ruft den Dienst cluster-intern auf.

Vollständige Doku: [02107_IscDuplikateBot](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02107_IscDuplikateBot/index.md).

```bash
npm ci
npm test
```
