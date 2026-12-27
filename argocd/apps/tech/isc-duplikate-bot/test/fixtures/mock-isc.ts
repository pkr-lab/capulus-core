import http from "node:http";
import type { AddressInfo } from "node:net";
import { MOCK_EDV, MOCK_PASS, MOCK_USER, cookies, esc, homePage, layout, loginPage, redirect } from "../../../../../../libs/isc-common/test/mock-isc.js";

export { MOCK_EDV, MOCK_PASS, MOCK_USER };

export const EIGENE = "Ortsgruppe Andernach e.V.";

export type MockPerson = {
  id: string;
  name: string;
  geburtsdatum?: string;
  wohnort?: string;
  gliederungen?: string[];
  felder?: Record<string, string[]>;
  sperrt?: string[];
  bleibt?: string[];
};

export type MockIsc = {
  baseUrl: string;
  personen: MockPerson[];
  schreibaufrufe: string[];
  close: () => Promise<void>;
};

const FELDER = ["name", "dlrgManagerId", "geschlecht", "geburt", "adresse", "kontakte", "mitgliedschaft", "qualifikation"];

export async function startMockIsc(start: MockPerson[]): Promise<MockIsc> {
  const personen = start.map((p) => structuredClone(p));
  const schreibaufrufe: string[] = [];
  const finde = (id: string) => personen.find((p) => p.id === id);

  const werte = (p: MockPerson, feld: string): string[] => {
    if (feld === "name") return [p.name.split(", ").reverse().join(" ")];
    if (feld === "geburt") return [p.geburtsdatum ?? "24.08.2015"];
    return p.felder?.[feld] ?? [];
  };

  const liste = (): string =>
    layout(`<main><form id="checkbox_multiForm" method="post" action="/apps/personen?page=duplikate"><table><tbody>${personen
      .map(
        (p) => `<tr><td><label><input type="checkbox" name="checkboxDuplikat[]" value="${p.id}"><label>${esc(p.name).replace(", ", ",&nbsp;")}&nbsp;<small>(${p.id})</small></label></label></td><td>${p.geburtsdatum ?? "24.08.2015"}</td><td>${esc(p.wohnort ?? "")}</td><td><ul>${(p.gliederungen ?? []).map((g) => `<li>${esc(g)}</li>`).join("")}</ul></td></tr>`,
      )
      .join("")}</tbody></table></form></main>`);

  const zelle = (p: MockPerson, seite: 1 | 2, feld: string): string => {
    const eintraege = werte(p, feld);
    const inhalt = eintraege.length
      ? eintraege
          .map(
            (w) => `<div class="${p.sperrt?.includes(w) ? `personenLoeschenVerhindern_${p.id}` : ""}"><label><input type="hidden" name="automove_person_${seite}[${feld}][]" value="${esc(w)}"><i class="fa-arrow"></i> <span>${esc(w)}</span> <i class="fa-trash-can" onclick="feldLoeschen(this, ${seite}, \'${feld}\', \'${esc(w)}\');">x</i></label></div>`,
          )
          .join("")
      : "--";
    return `<div id="zelle_${feld}_${p.id}">${inhalt}</div>`;
  };

  const vergleich = (a: MockPerson, b: MockPerson): string => {
    const papierkorb = (p: MockPerson, neu: MockPerson): string =>
      `<span id="trash_${p.id}" class="${(p.sperrt ?? []).some((w) => FELDER.some((f) => werte(p, f).includes(w))) ? "d-none" : ""}" onclick="frage('${p.id}','${neu.id}')">Löschen</span>`;
    return layout(
      `<main>
<form id="delPersonForm" method="post" action="/apps/personen?page=duplikate"><input type="hidden" name="del" value="jepp"><input type="hidden" name="uid" id="delPersonUid"><input type="hidden" name="newUid" id="delPersonNewUid"></form>
<form id="duplikatsForm" method="post" action="/apps/personen?page=duplikate">
<input type="hidden" name="personUid1" value="${a.id}"><input type="hidden" name="personUid2" value="${b.id}">
<button type="submit" name="action" value="auto_move_right">Alles nach rechts</button>
<button type="submit" name="action" value="auto_move_left">Alles nach links</button>
<div>${papierkorb(a, b)} ${papierkorb(b, a)}</div>
${FELDER.map((feld) => `<div>${zelle(a, 1, feld)}${zelle(b, 2, feld)}</div>`).join("")}
</form></main>`,
      `function feldLoeschen(knopf, nr, feld, wert) {
  var box = document.createElement('div'); box.className = 'bootbox modal show';
  box.innerHTML = '<button type="button" class="btn-danger">Löschen</button>';
  box.querySelector('.btn-danger').onclick = function () {
    var daten = new URLSearchParams({ action: 'delete' + nr, personUid1: '${a.id}', personUid2: '${b.id}', format: 'json' });
    daten.set('person_' + nr + '[' + feld + ']', wert);
    box.remove();
    fetch('/apps/personen?page=duplikateService', { method: 'POST', body: daten });
  };
  document.body.appendChild(box);
}
function frage(uid, neu) {
  var box = document.createElement('div'); box.className = 'bootbox modal show';
  box.innerHTML = '<button type="button" class="btn-warning">Abbrechen</button><button type="button" class="btn-danger">Löschen</button>';
  box.querySelector('.btn-danger').onclick = function () { document.getElementById('delPersonUid').value = uid; document.getElementById('delPersonNewUid').value = neu; document.getElementById('delPersonForm').submit(); };
  document.body.appendChild(box);
}
fetch('/apps/personen?page=duplikateService', { method: 'POST', body: 'action=ping' }).catch(function () {});`,
    );
  };

  const verschiebe = (von: MockPerson, nach: MockPerson): void => {
    for (const feld of FELDER.filter((f) => !["name", "geburt", "geschlecht"].includes(f))) {
      const quelle = von.felder?.[feld] ?? [];
      const ziel = nach.felder?.[feld] ?? [];
      const wandert = quelle.filter((w) => !von.bleibt?.includes(w));
      nach.felder = { ...nach.felder, [feld]: [...ziel, ...wandert.filter((w) => !ziel.includes(w))] };
      von.felder = { ...von.felder, [feld]: quelle.filter((w) => von.bleibt?.includes(w)) };
    }
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const jar = cookies(req.headers.cookie);
    const loggedIn = jar.isc_session === "1";
    const senden = (status: number, body: string): void => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
      res.end(body);
    };
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      if (url.pathname === "/" && req.method === "GET") return senden(200, loggedIn ? homePage(jar.isc_gld ?? MOCK_EDV) : loginPage(false));
      if (url.pathname === "/" && req.method === "POST") {
        if (form.get("auth[user]") === MOCK_USER && form.get("auth[pass]") === MOCK_PASS) return redirect(res, "/", { isc_session: "1", isc_gld: MOCK_EDV });
        return senden(200, loginPage(true));
      }
      if (url.pathname === "/logout") return redirect(res, "/", { isc_session: "", isc_gld: "" });
      if (!loggedIn) return senden(200, loginPage(false));
      if (url.pathname !== "/apps/personen") return senden(404, "nicht gefunden");
      const seite = url.searchParams.get("page");
      if (req.method === "GET") return senden(200, seite === "duplikate" ? liste() : layout("<main>Personen</main>"));
      if (seite !== "duplikate") {
        schreibaufrufe.push(`dienst:${form.get("action")}`);
        const nr = form.get("action")?.replace("delete", "");
        const person = finde(form.get(`personUid${nr}`) ?? "");
        for (const feld of ["kontakte", "adresse"]) {
          const wert = form.get(`person_${nr}[${feld}]`);
          if (person?.felder && wert) person.felder[feld] = (person.felder[feld] ?? []).filter((w) => w !== wert);
        }
        return senden(200, "{}");
      }
      const paar = form.getAll("checkboxDuplikat[]");
      if (paar.length === 2) {
        const [a, b] = paar.map(finde);
        return a && b ? senden(200, vergleich(a, b)) : senden(404, "nicht gefunden");
      }
      if (form.get("del") === "jepp") {
        const index = personen.findIndex((p) => p.id === form.get("uid"));
        schreibaufrufe.push(`loeschen:${form.get("uid")}->${form.get("newUid")}`);
        if (index >= 0) personen.splice(index, 1);
        return senden(200, liste());
      }
      const a = finde(form.get("personUid1") ?? "");
      const b = finde(form.get("personUid2") ?? "");
      const aktion = form.get("action");
      if (!a || !b || !aktion?.startsWith("auto_move_")) return senden(400, "ungültig");
      schreibaufrufe.push(`${aktion}:${a.id},${b.id}`);
      if (aktion === "auto_move_left") verschiebe(b, a);
      else verschiebe(a, b);
      return senden(200, vergleich(a, b));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    personen,
    schreibaufrufe,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
