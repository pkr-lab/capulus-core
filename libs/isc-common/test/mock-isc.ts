import http from "node:http";
import type { AddressInfo } from "node:net";

export const MOCK_USER = "testuser";
export const MOCK_PASS = "testpass-platzhalter";
export const MOCK_EDV = "1002011";
export const OTHER_EDV = "2000002";
export const MOCK_CATEGORIES = [
  { value: "13", name: "DSM 2017" },
  { value: "4", name: "DLRG Andernach" },
  { value: "5", name: "Einsatzgruppe" },
  { value: "6", name: "Schwimmtraining" },
  { value: "3", name: "Lehrgänge/Kurse" },
  { value: "7", name: "DLRG Jugend" },
  { value: "14", name: "Wasserrettungsdienst" },
  { value: "15", name: "Wachstation frei" },
  { value: "16", name: "Wachstation belegt" },
  { value: "21876", name: "Material" },
  { value: "22926", name: "Warteliste" },
  { value: "22607", name: "EDV" },
];

const GLIEDERUNG_NAMES: Record<string, string> = {
  [MOCK_EDV]: "Ortsgruppe Andernach e.V.",
  [OTHER_EDV]: "Zweite Gliederung",
};

type MockAsset = { id: string; name: string; keywords: string };

type MockNews = {
  id: number;
  db: string;
  title: string;
  subtitle: string;
  html: string;
  type: string;
  categories: string[];
  status: "gesperrt" | "veroeffentlicht";
  disallowResize: boolean;
  firstAssetOnlyTeaser: boolean;
  assets: MockAsset[];
};

export type MockOptions = {
  vorhandeneNews?: { title: string; db: string }[];
  sichtbareVorschau?: boolean;
  freigabeWirkungslos?: boolean;
  initialEdv?: string;
  failSwitch?: boolean;
  failLogin?: boolean;
  saveUnconfirmedFor?: string;
  failUploadFor?: string;
  noEditor?: boolean;
  socialText?: string;
  formError?: string;
  startNewsId?: number;
  urkunden?: unknown[];
  urkundenOhneService?: boolean;
  urkundenDetails?: Record<string, unknown>;
  trainingTeilnehmer?: unknown[];
  trainingGruppen?: unknown[];
  trainingOhneService?: boolean;
  trainingFalscheAnsicht?: boolean;
  trainingOhneSpaltenmenue?: boolean;
  trainingOhneTabelle?: boolean;
  personenEmails?: Record<number, string[]>;
  seminarListe?: Array<{ start: string } & Record<string, unknown>>;
  seminarTermine?: Record<string, string[]>;
};

export type MockIsc = {
  baseUrl: string;
  news: MockNews[];
  requests: string[];
  urkundenAnfragen: unknown[];
  ansichtLog: string[];
  close: () => Promise<void>;
};

export function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function cookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) result[key] = rest.join("=");
  }
  return result;
}

const SCRIPT = `
window.jQuery = function (sel) {
  var els = typeof sel === 'string' ? Array.prototype.slice.call(document.querySelectorAll(sel)) : [sel];
  var api = {
    length: els.length,
    selectpicker: function (cmd, val) {
      if (cmd === 'val') {
        els.forEach(function (el) {
          Array.prototype.forEach.call(el.options, function (o) { o.selected = val.indexOf(o.value) !== -1; });
        });
      }
      return api;
    },
    val: function () {
      var el = els[0];
      if (!el) return undefined;
      if (el.multiple) return Array.prototype.filter.call(el.options, function (o) { return o.selected; }).map(function (o) { return o.value; });
      return el.value;
    },
    trigger: function (ev) {
      els.forEach(function (el) { el.dispatchEvent(new Event(ev, { bubbles: true })); });
      return api;
    },
    parsley: function () { return { validate: validateParsley }; }
  };
  return api;
};
window.jQuery.fn = { parsley: function () {} };
function validateParsley() {
  var list = document.querySelector('.parsley-errors-list');
  list.innerHTML = '';
  var author = document.getElementById('AUTHOR').value;
  if (author.indexOf('FORMFEHLER') !== -1) {
    list.innerHTML = '<ul><li>Autor enthält ungültige Zeichen</li></ul>';
    return false;
  }
  return true;
}
function typSelect() {
  var v = document.getElementById('TYP').value;
  ['nt0', 'nt1', 'nt2'].forEach(function (id, i) {
    document.getElementById(id).style.display = String(i) === v ? 'block' : 'none';
  });
}
document.getElementById('TYP').addEventListener('change', typSelect);
typSelect();
function showTab(id) {
  document.querySelectorAll('.tab-pane').forEach(function (p) { p.style.display = p.id === id ? 'block' : 'none'; });
}
document.querySelectorAll('a[href^="#tab-"]').forEach(function (a) {
  a.addEventListener('click', function (e) { e.preventDefault(); showTab(a.getAttribute('href').slice(1)); });
});
var ribbon = document.getElementById('uploadRibbonButton');
if (ribbon) ribbon.addEventListener('click', function () {
  document.getElementById('uploadRibbon').style.display = 'block';
});
if (ribbon) (function () {
  var hidden = document.getElementById('mainUploadUploadKeywordTk');
  var typed = document.getElementById('token-input-mainUploadUploadKeywordTk');
  var list = typed.parentElement.parentElement;
  function refresh() {
    hidden.value = Array.prototype.map.call(document.querySelectorAll('#mainUpload li.token-input-token-facebook'), function (li) {
      return li.getAttribute('data-value');
    }).join(',');
  }
  typed.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    var value = typed.value.trim();
    if (!value) return;
    var li = document.createElement('li');
    li.className = 'token-input-token-facebook';
    li.setAttribute('data-value', value);
    li.innerHTML = '<p>' + value + '</p><span class="token-input-delete-token-facebook">x</span>';
    list.insertBefore(li, typed.parentElement);
    typed.value = '';
    refresh();
  });
  document.addEventListener('click', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('token-input-delete-token-facebook')) {
      e.target.parentElement.remove();
      refresh();
    }
  });
})();
if (ribbon) (function () {
  var zone = document.getElementById('mainUpload');
  var input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.className = 'dz-hidden-input';
  input.style.display = 'none';
  zone.appendChild(input);
  zone.addEventListener('click', function () { input.click(); });
  input.addEventListener('change', function () {
    Array.prototype.slice.call(input.files).forEach(function (file) {
      var fd = new FormData();
      fd.append('files', file, file.name);
      fd.append('uploadKeywords', document.getElementById('mainUploadUploadKeywordTk').value);
      fd.append('folderId', document.getElementById('mainUploadUploadFolderId').value);
      fd.append('submit', 'upload');
      var endpoint = '/apps/news?page=mediaService&format=json&id=' + document.querySelector('input[name="ID"]').value;
      fetch(endpoint, { method: 'POST', body: fd })
        .then(function (r) { return r.json().then(function (body) { return { status: r.status, body: body }; }); })
        .then(function (res) {
          var msg = document.getElementById('mainUploaduploadMessages');
          msg.textContent = (res.body.messages || []).join('; ');
          if (res.status >= 400 || !res.body.assets) return;
          res.body.assets.forEach(function (a) {
            document.getElementById('assetContentTableBody').insertAdjacentHTML('beforeend', '<tr><td>' + a.name + '</td></tr>');
          });
        });
    });
    input.value = '';
  });
})();
`;

function editorScript(noEditor: boolean): string {
  if (noEditor) return "";
  return `
window.CKEDITOR = { instances: { TEXT: {
  setData: function (h) { document.getElementById('TEXT').value = h; },
  getData: function () { return document.getElementById('TEXT').value; }
} } };
`;
}

export function layout(body: string, script = ""): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>DLRG ISC (Mock)</title></head><body>${body}<script>${script}</script></body></html>`;
}

export function loginPage(failed: boolean): string {
  const alert = failed ? '<div class="alert alert-danger">Benutzername oder Passwort falsch</div>' : "";
  return layout(`
<form name="Login" method="POST" action="/">
  <input type="hidden" name="csrf" value="csrf-test">
  <input type="text" name="auth[user]">
  <input type="password" id="passwordInput" name="auth[pass]">
  <input type="checkbox" id="stayLoggedInBig" name="auth[stayLoggedIn]" checked>
  <button type="submit" value="Anmelden">Login</button>
</form>${alert}`);
}

export function homePage(edv: string): string {
  const name = GLIEDERUNG_NAMES[edv] ?? "Unbekannt";
  return layout(`
<nav>
  <a id="navbarDropdownMenuLink" title="${esc(name)} (${edv})" href="#">Gliederung</a>
  <div id="gldPickerMenu">
    <a class="dropdown-item ${edv === MOCK_EDV ? "active" : ""}" href="#">Ortsgruppe Andernach e.V. (${MOCK_EDV})</a>
    <a class="dropdown-item ${edv === OTHER_EDV ? "active" : ""}" href="#">Zweite Gliederung (${OTHER_EDV})</a>
  </div>
  <form id="changeGliederung" method="POST" action="/">
    <input type="hidden" id="edvnummer" name="edvnummer" value="">
  </form>
  <a id="LogoutButton" href="/logout">Abmelden</a>
</nav>
<h1>Startseite</h1>`);
}

function newsPage(news: MockNews | undefined, options: MockOptions, alert = ""): string {
  const id = news?.id ?? -1;
  const selected = (value: string): string => (news?.type === value ? " selected" : "");
  const categories = MOCK_CATEGORIES.map(
    (c) => `<option value="${c.value}"${news?.categories.includes(c.value) ? " selected" : ""}>${esc(c.name)}</option>`,
  ).join("");
  const assets = (news?.assets ?? [])
    .map((a) => `<tr><td>${esc(a.name)}</td></tr>`)
    .join("");
  const locked = news && news.status === "gesperrt" ? '<span class="status"><i class="fa-lock"></i> gesperrt</span>' : "";
  const social = `<textarea id="social-text">${esc(options.socialText ?? `Neu: ${news?.title ?? ""}`)}</textarea>`;
  const textValue = news?.html ?? "";
  const vorschau =
    options.sichtbareVorschau && news
      ? `<h2>${esc(news.title)}</h2><p>${esc(news.subtitle)}</p><div class="ck-editor"><div contenteditable="true">${news.html}</div></div>`
      : "";
  const releaseBlock =
    news && news.status === "gesperrt"
      ? `<form id="releaseForm" method="POST" action="/apps/news?page=uebersicht&action=release&ID=${news.id}"><button type="submit" id="release">Veröffentlichen</button></form>`
      : "";
  const formErr = options.formError ? `<ul><li>${esc(options.formError)}</li></ul>` : "";
  return layout(
    `
<ul class="nav"><li><a href="#tab-start">News</a></li>${news ? `<li><a href="#tab-asset">Medien</a></li><li><a href="#tab-social">Social-Media</a></li>` : ""}</ul>
${alert}
${locked}
<form name="newsForm" method="POST" action="/apps/news?page=uebersicht">
  <input type="hidden" name="csrf" value="csrf-test">
  <input type="hidden" name="ID" value="${id}">
  <input type="hidden" name="tabId" value="tab-test">
  <div id="tab-start" class="tab-pane">
    <input id="STARTDATE" name="STARTDATE" type="datetime-local" value="2026-10-05T10:00">
    <input id="ARCHIVEDATE" name="ARCHIVEDATE" type="datetime-local">
    <input id="ENDDATE" name="ENDDATE" type="datetime-local">
    <select id="TYP" name="TYP">
      <option value="0"${selected("text")}>Text</option>
      <option value="1"${selected("link")}>Link</option>
      <option value="2"${selected("typo3")}>TYPO3 Link</option>
    </select>
    <select id="CATEGORIES__" name="CATEGORIES[]" multiple>${categories}</select>
    <input id="TITLE" name="TITLE" value="${esc(news?.title ?? "")}">
    <div id="nt0" class="type-block"><textarea id="TEXT" name="TEXT" data-ckeditor-config="standard">${esc(textValue)}</textarea></div>
    <div id="nt1" class="type-block" style="display:none"><input id="LINK" name="LINK" type="url"></div>
    <div id="nt2" class="type-block" style="display:none"><input id="TYPO3ID" name="TYPO3ID" type="number"></div>
    <textarea id="SUBTITLE" name="SUBTITLE">${esc(news?.subtitle ?? "")}</textarea>
    <input id="AUTHOR" name="AUTHOR" value="DLRG Andernach e.V./cdi">
    <input id="AUTHOR_EMAIL" name="AUTHOR_EMAIL" value="kommunikation@andernach.dlrg.de">
    <div class="parsley-errors-list">${formErr}</div>
    <button type="submit" id="save" name="save" value="1">Speichern</button>
  </div>
  ${news ? `<div id="tab-asset" class="tab-pane" style="display:none">
    <input type="checkbox" id="disallowResizeImage" name="disallowResizeImage"${news?.disallowResize ? " checked" : ""}>
    <input type="checkbox" id="firstAssetOnlyTeaser" name="firstAssetOnlyTeaser"${news?.firstAssetOnlyTeaser ? " checked" : ""}>
    <button type="button" id="uploadRibbonButton">Medien hochladen</button>
    <div id="uploadRibbon" style="display:none">
      <div id="mainUpload">
        <ul class="token-input-list-facebook"><li class="token-input-input-token-facebook"><input type="text" autocomplete="off" id="token-input-mainUploadUploadKeywordTk"></li></ul><input class="form-control" id="mainUploadUploadKeywordTk" name="uploadKeywords" style="display: none;">
        <input type="hidden" id="mainUploadUploadFolderId" name="folderId" value="">
      </div>
      <div id="mainUploaduploadMessages"></div>
    </div>
    <table><tbody id="assetContentTableBody">${assets}</tbody></table>
  </div>
  <div id="tab-social" class="tab-pane" style="display:none">${social}</div>` : ""}
</form>
<div id="releaseArea">${releaseBlock}</div>${vorschau}`,
    SCRIPT + editorScript(options.noEditor === true),
  );
}

function urkundenPage(ohneService: boolean): string {
  const script = ohneService
    ? ""
    : `
window.dlrg_DoPost = function (url, aktion, data, ok, fehler) {
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: aktion, data: data }) })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (json) { ok(json); })
    .catch(function () { if (fehler) fehler(); });
};
`;
  return layout(`<h1>Urkunden</h1><table id="qualifikationen"></table>`, script);
}

function trainingPage(options: MockOptions, korrigiert: boolean): string {
  const falsch = options.trainingFalscheAnsicht === true && !korrigiert;
  const spalten = [
    ["nachname", "Name"],
    ["vorname", "Vorname"],
    ["mitglied", "Mitglied"],
    ["managerId", "DLRG-Manager-ID"],
  ] as const;
  const sichtbar = options.trainingFalscheAnsicht || options.trainingOhneSpaltenmenue ? ["nachname"] : ["nachname", "vorname", "managerId"];
  const gruppe = falsch ? "Kartei-Leichen" : "Alle aktiven Gruppen";
  const tabelle = options.trainingOhneTabelle
    ? ""
    : `<div id="gruppenleiste">
  <button type="button" role="combobox" title="${gruppe}" id="gruppenwahl">${gruppe}</button>
  <div role="listbox" id="gruppenliste" style="display:none"><a role="option" href="#" id="alleGruppen">Alle aktiven Gruppen</a></div>
</div>
<div class="bootstrap-table">
<div class="fixed-table-toolbar">
  <div class="${options.trainingOhneSpaltenmenue ? "umgebaut" : "keep-open btn-group"}">
    <button type="button" title="Spalten auswählen" aria-label="Spalten auswählen" id="spaltenknopf">Spalten auswählen</button>
    <div class="dropdown-menu" id="spaltenmenue" style="display:none">${spalten
      .map(([feld, name]) => `<label><input type="checkbox" data-field="${feld}"${sichtbar.includes(feld) ? " checked" : ""}> <span>${name}</span></label>`)
      .join("")}</div>
  </div>
  <input type="search" placeholder="Suchen" value="${falsch ? "xyz" : ""}" id="suche">
  <button type="button" name="clearSearch" title="Suche zurücksetzen" id="filterweg">Suche zurücksetzen</button>
</div>
<table id="teilnehmerListe"><thead><tr>${spalten
      .map(([feld, name]) => `<th data-field="${feld}"${sichtbar.includes(feld) ? "" : ' style="display:none"'}>${name}</th>`)
      .join("")}</tr></thead><tbody>${(options.trainingTeilnehmer ?? [])
      .map(() => `<tr><td>x</td></tr>`)
      .join("")}</tbody></table>
</div>`;
  const script = `
window.dlrg_DoPost = function (url, aktion, data, ok, fehler) {
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: aktion, data: data }) })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (json) { ok(json); })
    .catch(function () { if (fehler) fehler(); });
};
function melden() {
  var felder = Array.prototype.filter.call(document.querySelectorAll("#teilnehmerListe th"), function (th) { return th.style.display !== "none"; }).map(function (th) { return th.dataset.field; });
  fetch("/__ansicht?spalten=" + felder.join(",") + "&suche=" + encodeURIComponent(document.getElementById("suche") ? document.getElementById("suche").value : ""));
}
var knopf = document.getElementById("spaltenknopf");
if (knopf) {
  knopf.onclick = function () { var m = document.getElementById("spaltenmenue"); m.style.display = m.style.display === "none" ? "block" : "none"; };
  document.querySelectorAll("#spaltenmenue input").forEach(function (box) {
    box.onchange = function () {
      document.querySelector('#teilnehmerListe th[data-field="' + box.dataset.field + '"]').style.display = box.checked ? "" : "none";
      melden();
    };
  });
  document.getElementById("filterweg").onclick = function () { document.getElementById("suche").value = ""; melden(); };
  document.getElementById("gruppenwahl").onclick = function () { var l = document.getElementById("gruppenliste"); l.style.display = l.style.display === "none" ? "block" : "none"; };
  document.getElementById("alleGruppen").onclick = function () { location.href = "/apps/training?page=gruppen&ID=-1&korrigiert=1"; };
}
`;
  return layout(`<h1>Training</h1>${tabelle}`, script);
}

function successAlert(text: string): string {
  return `<div class="alert alert-success">${text}</div>`;
}

export async function startMockIsc(options: MockOptions = {}): Promise<MockIsc> {
  const news: MockNews[] = [];
  const requests: string[] = [];
  const urkundenAnfragen: unknown[] = [];
  const ansichtLog: string[] = [];
  let nextId = options.startNewsId ?? 1000;
  let nextAsset = 1;
  for (const { title, db } of options.vorhandeneNews ?? []) {
    news.push({ id: nextId++, db, title, subtitle: "", html: "", type: "text", categories: [], status: "veroeffentlicht", disallowResize: false, firstAssetOnlyTeaser: false, assets: [] });
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const jar = cookies(req.headers.cookie);
    const loggedIn = jar.isc_session === "1";
    const gld = jar.isc_gld ?? options.initialEdv ?? MOCK_EDV;
    requests.push(`${req.method} ${url.pathname}${url.search.includes("page=") ? `?${url.searchParams.get("page")}` : ""}`);

    const send = (status: number, body: string, headers: Record<string, string> = {}): void => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    const sendJson = (status: number, body: unknown): void => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const readForm = (cb: (form: URLSearchParams) => void): void => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => cb(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    };

    if (url.pathname === "/" && req.method === "GET") {
      return send(200, loggedIn ? homePage(gld) : loginPage(false));
    }
    if (url.pathname === "/" && req.method === "POST") {
      return readForm((form) => {
        const edv = form.get("edvnummer");
        if (edv !== null) {
          if (options.failSwitch) return redirect(res, "/", { isc_session: "1", isc_gld: gld });
          const target = edv.replace(/#gld$/, "");
          return redirect(res, "/", { isc_session: "1", isc_gld: target });
        }
        if (form.get("auth[user]") === MOCK_USER && form.get("auth[pass]") === MOCK_PASS && !options.failLogin) {
          return redirect(res, "/", { isc_session: "1", isc_gld: options.initialEdv ?? MOCK_EDV });
        }
        return send(200, loginPage(true));
      });
    }
    if (url.pathname === "/logout") {
      return redirect(res, "/", { isc_session: "", isc_gld: "" });
    }
    if (!loggedIn) {
      return send(200, loginPage(false));
    }
    if (url.pathname === "/apps/urkunden" && url.searchParams.get("page") === "uebersicht" && req.method === "GET") {
      return send(200, urkundenPage(options.urkundenOhneService === true));
    }
    if (url.pathname === "/apps/urkunden" && url.searchParams.get("page") === "service" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { aktion?: string; data?: unknown };
        urkundenAnfragen.push(body);
        if (body.aktion === "ladeUrkunde") {
          const detail = options.urkundenDetails?.[String((body.data as { qualiUid?: number }).qualiUid)];
          return detail === undefined ? sendJson(404, { messages: ["Unbekannte Urkunde"] }) : sendJson(200, detail);
        }
        if (body.aktion !== "ladeUrkundenListe") return sendJson(400, { messages: ["Unbekannte Aktion"] });
        return sendJson(200, options.urkunden ?? []);
      });
      return;
    }
    if (url.pathname === "/apps/seminar" && url.searchParams.get("page") === "restAdminUebersicht") {
      const jahr = url.searchParams.get("planungUebersichtFilterJahr") ?? "";
      return sendJson(200, (options.seminarListe ?? []).filter((s) => s.start.startsWith(jahr)));
    }
    if (url.pathname === "/apps/seminar" && url.searchParams.get("page") === "planung" && req.method === "GET") {
      const id = url.searchParams.get("id");
      if (!id) return send(200, layout(`<table id="LehrgangUebersicht" data-url="/apps/seminar?page=restAdminUebersicht"></table>`));
      const koepfe = ["Name", ...(options.seminarTermine?.[id] ?? [])].map((k) => `<th>${esc(k)}</th>`).join("");
      return send(200, layout(`<table id="seminarPlanungTeilnehmerAnwesenheitUebersicht"><thead><tr>${koepfe}</tr></thead></table>`));
    }
    if (url.pathname === "/__ansicht") {
      ansichtLog.push(`${url.searchParams.get("spalten")}|${url.searchParams.get("suche")}`);
      return sendJson(200, {});
    }
    if (url.pathname === "/apps/personen" && url.searchParams.get("action") === "edit" && req.method === "GET") {
      const mails = options.personenEmails?.[Number(url.searchParams.get("uid"))];
      if (mails === undefined) return send(200, layout("<h1>Person</h1>"));
      const zeilen = mails
        .map((mail, i) => `<div id="personcontactrow${i}"><select name="contact[${i}][contact_type]"><option value="3" selected>E-Mail</option></select><input name="contact[${i}][contact_entry]" value="${mail}"></div>`)
        .join("");
      return send(200, layout(`<form id="personcontactform">${zeilen}</form>`));
    }
    if (url.pathname === "/apps/training" && url.searchParams.get("page") === "gruppen" && req.method === "GET") {
      return send(200, options.trainingOhneService === true ? layout("<h1>Training</h1>") : trainingPage(options, url.searchParams.get("korrigiert") === "1"));
    }
    if (url.pathname === "/apps/training" && url.searchParams.get("page") === "teilnehmerService" && req.method === "POST") {
      let roh = "";
      req.on("data", (teil) => (roh += String(teil)));
      req.on("end", () => {
        const { aktion, data } = JSON.parse(roh || "{}") as { aktion?: string; data?: { teilnehmerIds?: number[]; targetGruppenId?: number } };
        const liste = (options.trainingTeilnehmer ?? []) as { id: number; trainingsgruppenId?: number }[];
        if (aktion === "removeTeilnehmer") options.trainingTeilnehmer = liste.filter((t) => !data?.teilnehmerIds?.includes(t.id));
        if (aktion === "moveTeilnehmer") {
          options.trainingTeilnehmer = liste.map((t) => (data?.teilnehmerIds?.includes(t.id) ? { ...t, trainingsgruppenId: data.targetGruppenId } : t));
        }
        sendJson(200, options.trainingTeilnehmer ?? []);
      });
      return;
    }
    if (url.pathname === "/apps/training" && url.searchParams.get("page") === "service" && url.searchParams.get("ent") === "gruppenAnwesenheiten" && req.method === "POST") {
      req.resume();
      return sendJson(200, options.trainingGruppen ?? []);
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("page") === "uebersicht" && url.searchParams.has("create") && req.method === "GET") {
      return send(200, newsPage(undefined, options));
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("action") === "edit" && req.method === "GET") {
      const target = news.find((n) => n.id === Number(url.searchParams.get("ID")));
      return target ? send(200, newsPage(target, options)) : send(404, "nicht gefunden");
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("page") === "finder" && req.method === "GET") {
      const needle = (url.searchParams.get("str") ?? "").toLocaleLowerCase("de-DE");
      const db = url.searchParams.get("db") ?? "";
      const hits = news
        .filter((n) => n.db === db && n.title.toLocaleLowerCase("de-DE").includes(needle))
        .map((n) => [n.title, n.id]);
      return sendJson(200, hits);
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("page") === "mediaService" && req.method === "POST") {
      const id = Number(url.searchParams.get("id"));
      const target = news.find((n) => n.id === id);
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        if (!target) return sendJson(404, { messages: ["Unbekannte News"] });
        const raw = Buffer.concat(chunks).toString("latin1");
        const fileName = /filename="([^"]+)"/.exec(raw)?.[1] ?? "unbekannt";
        const keywords = /name="uploadKeywords"\r\n\r\n([^\r]*)\r\n/.exec(raw)?.[1] ?? "";
        if (options.failUploadFor && fileName.includes(options.failUploadFor)) {
          return sendJson(500, { messages: [`Datei ${fileName} wurde abgelehnt`] });
        }
        const asset: MockAsset = { id: `asset-${nextAsset++}`, name: fileName, keywords };
        target.assets.push(asset);
        return sendJson(200, { messages: [`${fileName} gespeichert`], assets: [{ id: asset.id, name: asset.name }] });
      });
      return;
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("page") === "uebersicht" && url.searchParams.get("action") === "release" && req.method === "POST") {
      const id = Number(url.searchParams.get("ID"));
      const target = news.find((n) => n.id === id);
      if (!target) return send(404, "nicht gefunden");
      if (!options.freigabeWirkungslos) target.status = "veroeffentlicht";
      return send(200, newsPage(target, options, successAlert("Erfolgreich veröffentlicht!")));
    }
    if (url.pathname === "/apps/news" && url.searchParams.get("page") === "uebersicht" && req.method === "POST") {
      return readForm((form) => {
        const requestedId = Number(form.get("ID"));
        const title = form.get("TITLE") ?? "";
        const existing = news.find((n) => n.id === requestedId);
        const record: MockNews = existing ?? {
          id: nextId++,
          db: gld,
          title: "",
          subtitle: "",
          html: "",
          type: "text",
          categories: [],
          status: "gesperrt",
          disallowResize: false,
          firstAssetOnlyTeaser: false,
          assets: [],
        };
        record.title = title;
        record.subtitle = form.get("SUBTITLE") ?? "";
        record.html = form.get("TEXT") ?? "";
        record.type = form.get("TYP") === "1" ? "link" : form.get("TYP") === "2" ? "typo3" : "text";
        record.categories = form.getAll("CATEGORIES[]");
        record.disallowResize = form.has("disallowResizeImage");
        record.firstAssetOnlyTeaser = form.has("firstAssetOnlyTeaser");
        if (!existing) news.push(record);
        if (options.saveUnconfirmedFor && title.includes(options.saveUnconfirmedFor)) {
          return send(200, newsPage(record, options, '<div class="alert alert-danger">Speichern fehlgeschlagen</div>'));
        }
        return send(200, newsPage(record, options, successAlert("Erfolgreich gespeichert!")));
      });
    }
    return send(404, "nicht gefunden");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    news,
    requests,
    urkundenAnfragen,
    ansichtLog,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export function redirect(res: http.ServerResponse, location: string, set: Record<string, string>): void {
  res.writeHead(302, {
    Location: location,
    "Set-Cookie": Object.entries(set).map(([k, v]) => `${k}=${v}; Path=/`),
  });
  res.end();
}
