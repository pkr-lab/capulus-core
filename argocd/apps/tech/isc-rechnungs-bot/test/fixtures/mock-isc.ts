import http from "node:http";
import type { AddressInfo } from "node:net";
import { MOCK_EDV, MOCK_PASS, MOCK_USER, cookies, esc, homePage, layout, loginPage, redirect } from "../../../isc-news-bot/test/fixtures/mock-isc.js";

export { MOCK_EDV, MOCK_PASS, MOCK_USER };

export type MockTeilnehmer = {
  anmNr?: string;
  nachname?: string;
  vorname: string;
  rolle?: string;
  status?: string;
  rechnung?: boolean;
  verwalter?: boolean;
  bezahlt?: boolean;
  ohneGebuehr?: boolean;
};

export type MockSeminar = {
  id: string;
  titel?: string;
  start: string;
  status?: string;
  meldeschluss?: { datum: string; zeit: string };
  zahlungsziel?: number;
  kostenfrei?: boolean;
  teilnehmer?: MockTeilnehmer[];
  ersteListeLeer?: boolean;
  defekt?: boolean;
};

export type MockIsc = {
  baseUrl: string;
  requests: string[];
  schreibaufrufe: string[];
  close: () => Promise<void>;
};

export async function startMockIsc(seminare: MockSeminar[]): Promise<MockIsc> {
  const requests: string[] = [];
  const schreibaufrufe: string[] = [];
  const listenAufrufe = new Map<string, number>();

  const mitNummern = seminare.map((seminar) => ({
    ...seminar,
    teilnehmer: (seminar.teilnehmer ?? []).map((t, index) => ({
      anmNr: `${seminar.id}${index}`,
      nachname: "Muster",
      rolle: "Teilnehmender",
      status: "aktiv",
      ...t,
    })),
  }));

  const ja = (wert: boolean): string => `<td><i><span class="d-none">${wert ? "ja" : "nein"}</span></i></td>`;

  const planungSeite = (): string =>
    layout(`<main><table id="LehrgangUebersicht" data-url="/apps/seminar?page=restAdminUebersicht&amp;action=seminarAdminList&amp;csrf=abc"></table></main>`);

  const liste = (jahr: string): string =>
    JSON.stringify(
      mitNummern
        .filter((s) => s.start.startsWith(jahr))
        .map((s) => ({ id: Number(s.id), titel: s.titel ?? `Seminar ${s.id}`, start: s.start, status_text: s.status ?? "aktiv", anzahlTnAngemeldetExclWarteliste: s.teilnehmer.length })),
    );

  const seminarSeite = (s: (typeof mitNummern)[number]): string => {
    const aufruf = (listenAufrufe.get(s.id) ?? 0) + 1;
    listenAufrufe.set(s.id, aufruf);
    const fuellen = !(s.ersteListeLeer === true && aufruf === 1);
    const zeilen = s.teilnehmer
      .map(
        (t) => `<tr><td><input type="checkbox" name="teilnehmerAuswahlAusTeilnehmerList[]" value="${t.anmNr}"></td><td>1</td><td>${esc(t.nachname)}</td><td>${esc(t.vorname)}</td><td>30</td><td></td><td>${esc(t.rolle)}</td><td>${esc(t.status)}</td>${ja(false)}${ja(t.rechnung === true)}${ja(t.verwalter === true)}${ja(t.bezahlt === true)}</tr>`,
      )
      .join("");
    const meldeschluss = s.meldeschluss ?? { datum: "2026-12-31", zeit: "18:00" };
    const [j, m, t] = s.start.split("-");
    return layout(
      `<main>
<div>Datum:<br>${t}.${m}.${j}</div>
<input type="date" id="LehrgangDetailsMeldeschlussDatum" value="${meldeschluss.datum}">
<input type="time" id="LehrgangDetailsMeldeschlussZeit" value="${meldeschluss.zeit}">
<input type="number" id="fin_zahlungsziel" value="${s.zahlungsziel ?? 14}">
<input type="radio" name="kostenfrei" value="1" ${s.kostenfrei ? "checked" : ""}><input type="radio" name="kostenfrei" value="0" ${s.kostenfrei ? "" : "checked"}>
<table id="seminarTeilnehmerEventsTable"><thead><tr><th></th><th>Nr</th><th>Nachname</th><th>Vorname</th><th>Alter</th><th>Gliederung</th><th>Rolle Teilnehmender</th><th>Status aktiv</th><th>Bestätigt Tn nein</th><th>Rechnung nein</th><th>Verwalter nein</th><th>Bezahlt nein</th></tr></thead><tbody id="tn-body"><tr class="no-records-found"><td colspan="12">Keine passenden Ergebnisse gefunden</td></tr></tbody></table>
</main>`,
      `fetch('/apps/seminar?page=restFinanzen&lehrgang_id=${s.id}', { method: 'PUT', body: 'fin_zahlungsziel=0' }).catch(function () {});
${fuellen ? `setTimeout(function () { document.getElementById('tn-body').innerHTML = ${JSON.stringify(zeilen)}; }, 800);` : ""}`,
    );
  };

  const teilnehmerSeite = (ohneGebuehr: boolean): string =>
    layout(`<main><form id="teilnehmerRechnungAnlegen" method="post">
<select name="rechnungsposition[]" multiple><option value="1" ${ohneGebuehr ? "" : "selected"}>Teilnehmende (90,00€)</option></select>
<input type="submit" name="teilnehmerFormRechnungAnlegenSubmit" value="Rechnung anlegen"></form></main>`);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const jar = cookies(req.headers.cookie);
    const loggedIn = jar.isc_session === "1";
    requests.push(`${req.method} ${url.pathname}?${url.searchParams.get("page") ?? ""}&id=${url.searchParams.get("id") ?? ""}`);

    const senden = (status: number, body: string): void => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
      res.end(body);
    };

    if (url.pathname === "/" && req.method === "GET") return senden(200, loggedIn ? homePage(jar.isc_gld ?? MOCK_EDV) : loginPage(false));
    if (url.pathname === "/" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        if (form.get("auth[user]") === MOCK_USER && form.get("auth[pass]") === MOCK_PASS) return redirect(res, "/", { isc_session: "1", isc_gld: MOCK_EDV });
        return senden(200, loginPage(true));
      });
      return;
    }
    if (url.pathname === "/logout") return redirect(res, "/", { isc_session: "", isc_gld: "" });
    if (!loggedIn) return senden(200, loginPage(false));
    if (url.pathname !== "/apps/seminar") return senden(404, "nicht gefunden");

    if (req.method !== "GET") {
      schreibaufrufe.push(`${req.method} ${url.search}`);
      return senden(200, "{}");
    }
    const seite = url.searchParams.get("page");
    const id = url.searchParams.get("id");
    if (seite === "restAdminUebersicht") {
      if (req.headers["x-requested-with"] !== "XMLHttpRequest") return senden(200, "");
      return senden(200, liste(url.searchParams.get("planungUebersichtFilterJahr") ?? ""));
    }
    if (seite !== "planung") return senden(404, "nicht gefunden");
    if (!id) return senden(200, planungSeite());

    const seminar = mitNummern.find((s) => s.id === id);
    if (!seminar) return senden(404, "nicht gefunden");
    if (seminar.defekt) return senden(200, layout("<main>Fehler</main>"));
    const anmNr = url.searchParams.get("anm_nr");
    if (anmNr) return senden(200, teilnehmerSeite(seminar.teilnehmer.find((t) => t.anmNr === anmNr)?.ohneGebuehr === true));
    return senden(200, seminarSeite(seminar));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    schreibaufrufe,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
