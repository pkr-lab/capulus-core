import http from "node:http";
import type { AddressInfo } from "node:net";
import { MOCK_EDV, MOCK_PASS, MOCK_USER, cookies, esc, homePage, layout, loginPage, redirect } from "../../../../../../libs/isc-common/test/mock-isc.js";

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
  gliederung?: string;
  zugeordnet?: string;
  gebuehrVerschwindet?: boolean;
  statusFehler?: boolean;
  ohneFormular?: boolean;
};

export type MockSeminar = {
  id: string;
  titel?: string;
  start: string;
  status?: string;
  meldeschluss?: { datum: string; zeit: string };
  zahlungsziel?: number;
  kostenfrei?: boolean;
  fachbereich?: string;
  gebuehren?: string[];
  iscGebuehren?: Record<string, unknown>[];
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

  const finde = (anmNr: string) => mitNummern.flatMap((s) => s.teilnehmer).find((t) => t.anmNr === anmNr);

  const planungSeite = (): string =>
    layout(`<main><table id="LehrgangUebersicht" data-url="/apps/seminar?page=restAdminUebersicht&amp;action=seminarAdminList&amp;csrf=abc"></table></main>`);

  const liste = (jahr: string): string =>
    JSON.stringify(
      mitNummern
        .filter((s) => s.start.startsWith(jahr))
        .map((s) => ({ id: Number(s.id), titel: s.titel ?? `Seminar ${s.id}`, start: s.start, status_text: s.status ?? "aktiv", fachbereich: s.fachbereich ?? "Ausbildung", anzahlTnAngemeldetExclWarteliste: s.teilnehmer.length })),
    );

  const seminarSeite = (s: (typeof mitNummern)[number]): string => {
    const aufruf = (listenAufrufe.get(s.id) ?? 0) + 1;
    listenAufrufe.set(s.id, aufruf);
    const fuellen = !(s.ersteListeLeer === true && aufruf === 1);
    const zeilen = s.teilnehmer
      .map(
        (t) => `<tr><td><input type="checkbox" name="teilnehmerAuswahlAusTeilnehmerList[]" value="${t.anmNr}"></td><td>1</td><td>${esc(t.nachname)}</td><td>${esc(t.vorname)}</td><td>30</td><td>${esc(t.gliederung ?? "")}</td><td>${esc(t.rolle)}</td><td>${esc(t.status)}</td>${ja(false)}${ja(t.rechnung === true)}${ja(t.verwalter === true)}${ja(t.bezahlt === true)}</tr>`,
      )
      .join("");
    const meldeschluss = s.meldeschluss ?? { datum: "2026-12-31", zeit: "18:00" };
    const [j, m, t] = s.start.split("-");
    return layout(
      `<main>
<div>Datum:<br>${t}.${m}.${j}</div>
<input type="date" id="LehrgangDetailsMeldeschlussDatum" value="${meldeschluss.datum}">
<input type="time" id="LehrgangDetailsMeldeschlussZeit" value="${meldeschluss.zeit}">
<input type="hidden" id="gebuehrcsrf" value="abc">
<select id="SeminarDetailGebuehrenRegelRolle"><option value="">-</option><option value="1">Teilnehmender</option><option value="550">Mitglied DLRG Andernach e. V.</option><option value="551">Einsatzgruppen-/JET-/Riegenleitermitglied</option></select>
<input type="number" id="fin_zahlungsziel" value="${s.zahlungsziel ?? 14}" onchange="fetch('/apps/seminar?page=restFinanzen&lehrgang_id=${s.id}', {method:'PUT', body: 'fin_zahlungsziel=' + this.value})">
<input type="radio" name="kostenfrei" value="1" ${s.kostenfrei ? "checked" : ""}><input type="radio" name="kostenfrei" value="0" ${s.kostenfrei ? "" : "checked"}>
<form method="post" action="/apps/seminar?page=planung&id=${s.id}&sub=lehrgangTabTeilnehmer">
<table id="seminarTeilnehmerEventsTable"><thead><tr><th></th><th>Nr</th><th>Nachname</th><th>Vorname</th><th>Alter</th><th>Gliederung</th><th>Rolle Teilnehmender</th><th>Status aktiv</th><th>Bestätigt Tn nein</th><th>Rechnung nein</th><th>Verwalter nein</th><th>Bezahlt nein</th></tr></thead><tbody id="tn-body"><tr class="no-records-found"><td colspan="12">Keine passenden Ergebnisse gefunden</td></tr></tbody></table>
<select id="zielgebuehrid__" name="zielgebuehrid[]" multiple>${(s.gebuehren ?? []).map((g) => `<option>${esc(g)}</option>`).join("")}</select>
<button type="submit" name="gebuehrTeilnehmer" value="zuordnen">Nur Gebühr zuordnen</button>
<button type="button" onclick="document.getElementById('SeminarModalTnChangeStatus').style.display='block'">Status setzen</button>
<div id="SeminarModalTnChangeStatus" style="display:none">
<select id="teilnehmerStatusWechselNeuerStatus" name="status"><option value="">-</option><option value="5">Bestätigt durch Verwalter</option></select>
<input type="hidden" id="mail" name="mail" value="">
<button type="button" id="sendMailStatus1Button" onclick="document.getElementById('mail').value='1'">Ja</button>
<button type="button" id="sendMailStatus0Button" onclick="document.getElementById('mail').value='0'">Nein</button>
<button type="submit" id="teilnehmerUebersichtFormStatusSubmitreal">Status ändern</button>
</div></form>
</main>`,
      `fetch('/apps/seminar?page=restPing&lehrgang_id=${s.id}', { method: 'POST' }).catch(function () {});
${fuellen ? `setTimeout(function () { document.getElementById('tn-body').innerHTML = ${JSON.stringify(zeilen).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/\//g, "\\u002f")}; }, 800);` : ""}`,
    );
  };

  const teilnehmerSeite = (t: (typeof mitNummern)[number]["teilnehmer"][number], gebuehren: string[] = []): string =>
    layout(`<main><div id="tnTabFinanzen">${t.rechnung ? "1002011-SEMAPP-2026-12-001" : ""}
<form id="teilnehmerRechnungAnlegen" method="post">
<select name="rechnungsposition[]" multiple><option value="1" ${t.ohneGebuehr ? "" : "selected"}>Teilnehmende (90,00€)</option>${gebuehren.map((g) => `<option ${t.zugeordnet === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>
<input type="submit" name="teilnehmerFormRechnungAnlegenSubmit" value="Rechnung anlegen"></form></div></main>`);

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
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const art = url.searchParams.get("page");
        const anmNr = url.searchParams.get("anm_nr");
        if (art === "restPing") return senden(200, "{}");
        if (art === "restFinanzen") {
          const seminar = mitNummern.find((s) => s.id === url.searchParams.get("lehrgang_id"));
          if (seminar) seminar.zahlungsziel = Number(body.get("fin_zahlungsziel"));
          schreibaufrufe.push(`zahlungsziel:${body.get("fin_zahlungsziel")}`);
        } else if (anmNr) {
          const t = finde(anmNr);
          if (t) t.rechnung = true;
          schreibaufrufe.push(`rechnung:${anmNr}`);
        } else if (body.get("gebuehrTeilnehmer") === "zuordnen") {
          for (const nr of body.getAll("teilnehmerAuswahlAusTeilnehmerList[]")) {
            const gebuehr = body.get("zielgebuehrid[]") ?? "";
            const t = finde(nr);
            if (t) t.zugeordnet = gebuehr;
            schreibaufrufe.push(`gebuehr:${nr}:${gebuehr}`);
          }
        } else {
          for (const nr of body.getAll("teilnehmerAuswahlAusTeilnehmerList[]")) {
            schreibaufrufe.push(`status:${nr}:${body.get("status")}:${body.get("mail")}`);
            const t = finde(nr);
            if (t && !t.statusFehler) t.verwalter = true;
          }
        }
        return senden(200, "<html><body>ok</body></html>");
      });
      return;
    }
    const seite = url.searchParams.get("page");
    const id = url.searchParams.get("id");
    if (seite === "restAdminUebersicht") {
      if (req.headers["x-requested-with"] !== "XMLHttpRequest") return senden(200, "");
      return senden(200, liste(url.searchParams.get("planungUebersichtFilterJahr") ?? ""));
    }
    if (seite === "restGebuehren") {
      const s = mitNummern.find((x) => x.id === url.searchParams.get("lehrgang_id"));
      return senden(200, JSON.stringify(s?.iscGebuehren ?? []));
    }
    if (seite !== "planung") return senden(404, "nicht gefunden");
    if (!id) return senden(200, planungSeite());

    const seminar = mitNummern.find((s) => s.id === id);
    if (!seminar) return senden(404, "nicht gefunden");
    if (seminar.defekt) return senden(200, layout("<main>Fehler</main>"));
    const anmNr = url.searchParams.get("anm_nr");
    if (anmNr) {
      const t = finde(anmNr);
      if (!t) return senden(404, "nicht gefunden");
      const seite = t.ohneFormular ? layout(`<main><div id="tnTabFinanzen"></div></main>`) : teilnehmerSeite(t, seminar.gebuehren);
      if (t.gebuehrVerschwindet) t.ohneGebuehr = true;
      return senden(200, seite);
    }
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
