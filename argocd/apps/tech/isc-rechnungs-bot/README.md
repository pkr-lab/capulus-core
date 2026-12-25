# isc-rechnungs-bot

HTTP-API und Kommandozeile, die im DLRG ISC (`dlrg.net`, App „Seminar“) für die kommenden Seminare offene Rechnungen ermittelt (`MODUS=dry`, Standard, nur lesend) oder anlegt und die Teilnehmenden bestätigt (`MODUS=active`). Erinnerungen und Mahnungen verschickt er nicht. n8n meldet das Ergebnis in den Teams-Chat Seminarverwaltung. Steuert headless Chromium mit Playwright.

```bash
npm ci
npx playwright install chromium
export ISC_USERNAME=… ISC_PASSWORD=…
npm run lauf
npm test
```

Doku: [pkr-lab/docs](https://github.com/pkr-lab/docs/blob/main/capulus/capulus-core/02000_Tech/02100_Isc/02105_IscRechnungsBot/index.md).
