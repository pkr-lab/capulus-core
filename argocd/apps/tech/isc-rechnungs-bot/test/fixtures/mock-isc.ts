import http from "node:http";
import type { AddressInfo } from "node:net";
import { MOCK_EDV, MOCK_PASS, MOCK_USER, cookies, esc, homePage, layout, loginPage, redirect } from "../../../isc-news-bot/test/fixtures/mock-isc.js";
import { addTage, jetztBerlin, tagAlsText, type Tag } from "../../src/datum.js";

export { MOCK_EDV, MOCK_PASS, MOCK_USER };

export const SEMINAR_ID = "388524";
export const FREMDES_SEMINAR_ID = "999999";

export type MockTeilnehmer = {
  anmNr: string;
  nachname: string;
  vorname: string;
  rolle: string;
  status: string;
  verwalter: boolean;
  bezahlt: boolean;
  historie: { zeit: string; status: string }[];
  rechnungsNummer?: string;
};

export type MockRechnung = {
  nummer: string;
  id: number;
  seminarId: string;
  datum: Tag;
  faellig: Tag;
  empfaenger: string;
  status: string;
};

export type MockOptions = {
  heute: Date;
  zahlungsziel?: number;
  meldeschluss?: { datum: string; zeit: string };
  teilnehmer: Partial<MockTeilnehmer>[];
  rechnungen?: Partial<MockRechnung>[];
  statusFehlerFuer?: string[];
  filterVerzoegerungMs?: number;
  ersteListeLeer?: boolean;
};

export type Schreibaufruf = { art: "zahlungsziel" | "rechnung" | "status"; anmNr?: string; wert?: string; mail?: string };

export type MockIsc = {
  baseUrl: string;
  teilnehmer: MockTeilnehmer[];
  rechnungen: MockRechnung[];
  schreibaufrufe: Schreibaufruf[];
  requests: string[];
  zahlungsziel: () => number;
  close: () => Promise<void>;
};

function stempel(heute: Date): string {
  const jetzt = jetztBerlin(heute);
  const stunden = Math.floor((jetzt.minuten % 1440) / 60);
  const minuten = jetzt.minuten % 60;
  return `${tagAlsText(jetzt.tag)} - ${String(stunden).padStart(2, "0")}:${String(minuten).padStart(2, "0")}`;
}

function textTag(tag: Tag): string {
  return `${tag.t}.${tag.m}.${tag.j}`;
}

export async function startMockIsc(options: MockOptions): Promise<MockIsc> {
  let zahlungsziel = options.zahlungsziel ?? 14;
  const meldeschluss = options.meldeschluss ?? { datum: "2026-11-20", zeit: "08:00" };
  const heuteTag = jetztBerlin(options.heute).tag;
  const schreibaufrufe: Schreibaufruf[] = [];
  const requests: string[] = [];
  let naechsteRechnung = 1;
  let naechsteId = 1093630;
  let listenAufrufe = 0;

  const teilnehmer: MockTeilnehmer[] = options.teilnehmer.map((t, index) => ({
    anmNr: String(4309717 + index),
    nachname: "Muster",
    vorname: `Person${index + 1}`,
    rolle: "Teilnehmender",
    status: "aktiv",
    verwalter: false,
    bezahlt: false,
    historie: [{ zeit: "20.11.2026 - 10:00", status: "aktiv" }],
    ...t,
  }));
  const rechnungen: MockRechnung[] = (options.rechnungen ?? []).map((r) => ({
    nummer: `1002011-SEMAPP-2026-11-${String(naechsteRechnung++).padStart(3, "0")}`,
    id: naechsteId++,
    seminarId: SEMINAR_ID,
    datum: heuteTag,
    faellig: addTage(heuteTag, 14),
    empfaenger: "",
    status: "offen",
    ...r,
  }));

  const rechnungVon = (t: MockTeilnehmer): MockRechnung | undefined => rechnungen.find((r) => r.nummer === t.rechnungsNummer);

  const ja = (wert: boolean): string => `<td><i class="fas ${wert ? "fa-check" : "fa-times"}"><span class="d-none">${wert ? "ja" : "nein"}</span></i></td>`;

  const seminarSeite = (): string => {
    listenAufrufe += 1;
    const fuellen = !(options.ersteListeLeer === true && listenAufrufe === 1);
    const zeilen = teilnehmer
      .map(
        (t) => `<tr><td><input type="checkbox" name="teilnehmerAuswahlAusTeilnehmerList[]" value="${t.anmNr}"></td><td>${t.anmNr.slice(-1)}</td><td>${esc(t.nachname)}</td><td>${esc(t.vorname)}</td><td>30</td><td></td><td>${esc(t.rolle)}</td><td>${esc(t.status)}</td>${ja(false)}${ja(t.rechnungsNummer !== undefined)}${ja(t.verwalter)}${ja(t.bezahlt)}${ja(false)}<td>-</td></tr>`,
      )
      .join("");
    return layout(`
<main>
<h1>Seminar</h1>
<div>Datum:<br>30.01. - 01.02.2030</div>
<input type="date" id="LehrgangDetailsMeldeschlussDatum" value="${meldeschluss.datum}">
<input type="time" id="LehrgangDetailsMeldeschlussZeit" value="${meldeschluss.zeit}">
<input type="number" id="fin_zahlungsziel" name="fin_zahlungsziel" value="${zahlungsziel}" onchange="fetch('/apps/seminar?page=restFinanzen&noheader=1&format=json&action=&lehrgang_id=${SEMINAR_ID}', {method:'PUT', body: 'fin_zahlungsziel=' + this.value})">
<form id="planungTeilnehmerUebersichtForm" method="post" action="/apps/seminar?page=planung&id=${SEMINAR_ID}&sub=lehrgangTabTeilnehmer">
<table id="seminarTeilnehmerEventsTable"><thead><tr><th></th><th>Nr</th><th>Nachname</th><th>Vorname</th><th>Alter</th><th>Gliederung</th><th>Rolle Teilnehmender</th><th>Status aktiv</th><th>Bestätigt Tn nein</th><th>Rechnung nein</th><th>Verwalter nein</th><th>Bezahlt nein</th><th>Voraussetzungen nein</th><th>Verwalter-Notizen</th></tr></thead><tbody id="tn-body"><tr class="no-records-found"><td colspan="14">Keine passenden Ergebnisse gefunden</td></tr></tbody></table>
<div class="fixed-table-pagination"><div class="pagination-detail"><span id="tn-fuss"> Zeige Zeile 1 bis 0 von 0 Zeile. </span></div></div>
<button type="button" onclick="document.getElementById('SeminarModalTnChangeStatus').style.display='block'; jQuery('#SeminarModalTnChangeStatus').modal('toggle');">Status setzen</button>
<div id="SeminarModalTnChangeStatus" style="display:none">
<select id="teilnehmerStatusWechselNeuerStatus" name="teilnehmerStatusWechselNeuerStatus"><option value="">--- bitte wählen ---</option><option value="5">Bestätigt durch Verwalter</option><option value="25">Zahlungserinnerung</option></select>
<input type="hidden" id="sendMailStatus" name="sendMailStatus" value="">
<button type="button" id="sendMailStatus1Button" onclick="document.getElementById('sendMailStatus').value='1'">Ja</button>
<button type="button" id="sendMailStatus0Button" onclick="document.getElementById('sendMailStatus').value='0'">Nein</button>
<button type="submit" id="teilnehmerUebersichtFormStatusSubmitreal" name="teilnehmerUebersichtFormStatusSubmitreal">Status ändern/E-Mail senden</button>
</div>
</form>
</main>`, `window.jQuery = function () { return { modal: function () {} }; };
${fuellen ? `setTimeout(function () {
  document.getElementById('tn-body').innerHTML = ${JSON.stringify(zeilen)};
  document.getElementById('tn-fuss').textContent = ' Zeige Zeile 1 bis ${teilnehmer.length} von ${teilnehmer.length} Zeilen. ';
}, 1200);` : ''}`);
  };

  const teilnehmerSeite = (t: MockTeilnehmer): string => {
    const historie = t.historie.map((h) => `<tr><td>${h.zeit}</td><td>${esc(h.status)}</td><td>Bot</td><td>-</td><td></td><td></td></tr>`).join("");
    const rechnung = rechnungVon(t);
    const link = rechnung ? `<a href="/apps/seminar?page=planung&id=${SEMINAR_ID}&action=editrechnung&rechnung_id=${rechnung.id}">RPA -Test (2027-CK01-RPA) - ${rechnung.nummer}</a> 90,00 € Status: ${rechnung.status}` : "";
    return layout(`
<main>
<div id="tnTabStatus"><table><thead><tr><th>Am</th><th>Status</th><th>durch</th><th>Notiz</th><th>Empfänger</th><th>Fehler</th></tr></thead><tbody>${historie}</tbody></table></div>
<div id="tnTabFinanzen">${link}
<form id="teilnehmerRechnungAnlegen" method="post" action="/apps/seminar?page=planung&id=${SEMINAR_ID}&sub=tnTabFinanzen&anm_nr=${t.anmNr}">
<select name="rechnungsposition[]" multiple><option value="424429" selected>Teilnehmende CrashKurs (90,00€)</option></select>
<input type="checkbox" id="statusBdV" name="statusBdV" value="1">
<input type="submit" name="teilnehmerFormRechnungAnlegenSubmit" value="Rechnung anlegen">
</form></div>
</main>`);
  };

  const finanzenSeite = (): string => {
    const daten = rechnungen.map((r) => ({
      sem: r.seminarId,
      jahr: String(r.datum.j),
      zellen: ["RPA -Test", r.nummer, textTag(r.datum), textTag(r.faellig), r.empfaenger, "90,00 €", r.status],
    }));
    daten.push({
      sem: FREMDES_SEMINAR_ID,
      jahr: "2025",
      zellen: ["Fremdes Seminar", "1002011-SEMAPP-2025-09-010", "23.9.2025", "7.10.2025", "Fremd, Person", "0,00 €", "bezahlt"],
    });
    return layout(
      `<main>
<select id="jahr" name="jahr"><option value="2030">2030</option><option value="2026" selected>2026</option></select>
<select id="lehrgang_id" name="lehrgang_id"><option value="">bitte auswählen</option><option value="${SEMINAR_ID}">RPA -Test</option><option value="${FREMDES_SEMINAR_ID}">Fremdes Seminar</option></select>
<table><thead><tr><th>Lehrgang</th><th>Rech.Nr</th><th>Rechnungsdatum</th><th>Fällig</th><th>Empfänger</th><th>Betrag</th><th>Status</th></tr></thead><tbody id="rows"></tbody></table>
<div class="fixed-table-pagination"><div class="pagination-detail"><span id="fuss"></span></div></div>
</main>`,
      `var DATEN = ${JSON.stringify(daten)};
function zeigen(treffer) {
  document.getElementById('rows').innerHTML = treffer.length === 0
    ? '<tr><td colspan="7">Keine passenden Ergebnisse gefunden</td></tr>'
    : treffer.map(function (d) { return '<tr>' + d.zellen.map(function (z) { return '<td>' + z + '</td>'; }).join('') + '</tr>'; }).join('');
  document.getElementById('fuss').textContent = ' Zeige Zeile 1 bis ' + treffer.length + ' von ' + treffer.length + ' Zeilen. ';
}
function filtern() {
  var sem = document.getElementById('lehrgang_id').value;
  var treffer = DATEN.filter(function (d) { return d.sem === sem; });
  setTimeout(function () { zeigen(treffer); }, ${options.filterVerzoegerungMs ?? 200});
}
document.getElementById('lehrgang_id').addEventListener('change', filtern);
document.getElementById('jahr').addEventListener('change', filtern);
setTimeout(function () { zeigen(DATEN.filter(function (d) { return d.sem !== '${SEMINAR_ID}'; })); }, 300);`,
    );
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const jar = cookies(req.headers.cookie);
    const loggedIn = jar.isc_session === "1";
    const gld = jar.isc_gld ?? MOCK_EDV;
    requests.push(`${req.method} ${url.pathname}?${url.searchParams.get("page") ?? ""}&id=${url.searchParams.get("id") ?? ""}`);

    const senden = (status: number, body: string, headers: Record<string, string> = {}): void => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    const lies = (cb: (form: URLSearchParams) => void): void => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => cb(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    };

    if (url.pathname === "/" && req.method === "GET") return senden(200, loggedIn ? homePage(gld) : loginPage(false));
    if (url.pathname === "/" && req.method === "POST") {
      return lies((form) => {
        if (form.get("auth[user]") === MOCK_USER && form.get("auth[pass]") === MOCK_PASS) {
          return redirect(res, "/", { isc_session: "1", isc_gld: MOCK_EDV });
        }
        return senden(200, loginPage(true));
      });
    }
    if (url.pathname === "/logout") return redirect(res, "/", { isc_session: "", isc_gld: "" });
    if (!loggedIn) return senden(200, loginPage(false));
    if (url.pathname !== "/apps/seminar") return senden(404, "nicht gefunden");

    const seite = url.searchParams.get("page");
    const id = url.searchParams.get("id");
    const anmNr = url.searchParams.get("anm_nr");

    if (seite === "finanzen") return senden(200, finanzenSeite());
    if (seite === "restFinanzen" && req.method === "PUT") {
      return lies((form) => {
        zahlungsziel = Number(form.get("fin_zahlungsziel"));
        schreibaufrufe.push({ art: "zahlungsziel", wert: String(zahlungsziel) });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify("{}"));
      });
    }
    if (seite !== "planung" || id !== SEMINAR_ID) return senden(404, "nicht gefunden");

    if (anmNr) {
      const t = teilnehmer.find((kandidat) => kandidat.anmNr === anmNr);
      if (!t) return senden(404, "nicht gefunden");
      if (req.method === "POST") {
        return lies(() => {
          const nummer = `1002011-SEMAPP-2026-11-${String(naechsteRechnung++).padStart(3, "0")}`;
          rechnungen.push({
            nummer,
            id: naechsteId++,
            seminarId: SEMINAR_ID,
            datum: heuteTag,
            faellig: addTage(heuteTag, zahlungsziel),
            empfaenger: `${t.nachname}, ${t.vorname}`,
            status: "offen",
          });
          t.rechnungsNummer = nummer;
          schreibaufrufe.push({ art: "rechnung", anmNr: t.anmNr });
          redirect(res, `/apps/seminar?page=planung&id=${SEMINAR_ID}&anm_nr=${t.anmNr}&sub=tnTabFinanzen`, {});
        });
      }
      return senden(200, teilnehmerSeite(t));
    }

    if (req.method === "POST") {
      return lies((form) => {
        const nummern = form.getAll("teilnehmerAuswahlAusTeilnehmerList[]");
        const status = form.get("teilnehmerStatusWechselNeuerStatus") ?? "";
        for (const nr of nummern) {
          schreibaufrufe.push({ art: "status", anmNr: nr, wert: status, mail: form.get("sendMailStatus") ?? "" });
          const t = teilnehmer.find((kandidat) => kandidat.anmNr === nr);
          if (!t || options.statusFehlerFuer?.includes(nr)) continue;
          if (status === "5") {
            t.verwalter = true;
            t.historie.push({ zeit: stempel(options.heute), status: "Bestätigt durch Verwalter" });
            const rechnung = rechnungVon(t);
            if (rechnung) rechnung.status = "versandt";
          }
          if (status === "25") t.historie.push({ zeit: stempel(options.heute), status: "Zahlungserinnerung" });
        }
        redirect(res, `/apps/seminar?page=planung&id=${SEMINAR_ID}&sub=lehrgangTabTeilnehmer`, {});
      });
    }
    return senden(200, seminarSeite());
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    teilnehmer,
    rechnungen,
    schreibaufrufe,
    requests,
    zahlungsziel: () => zahlungsziel,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
