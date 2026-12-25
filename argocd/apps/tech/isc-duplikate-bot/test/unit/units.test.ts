import { test } from "node:test";
import assert from "node:assert/strict";
import { teileEin, type ListenZeile } from "../../src/einteilung.js";
import { platzhalter, type Vergleich } from "../../src/vergleich.js";
import { istErlaubt } from "../../src/waechter.js";
import { validateAuftrag, validateAutomatik } from "../../src/validation.js";

const EIGENE = "Ortsgruppe Andernach e.V.";

function zeile(id: string, name: string, extra: Partial<ListenZeile> = {}): ListenZeile {
  return { id, name, geburtsdatum: "01.02.2000", wohnort: "", gliederungen: [], ...extra };
}

test("Sicher ist nur ein Paar mit gleichem Namen, echtem Datum und eigener Mitgliedschaft", () => {
  const ergebnis = teileEin(
    [
      zeile("2", "Muster, Kim", { wohnort: "Hauptstraße 1" }),
      zeile("1", "Muster, Kim", { gliederungen: [EIGENE], wohnort: "Hauptstr. 1" }),
      zeile("3", "Beispiel, Marie", { gliederungen: [EIGENE] }),
      zeile("4", "Beispiel, Marie-Christine"),
      zeile("5", "Platz, Ina", { geburtsdatum: "01.01.1900", gliederungen: [EIGENE] }),
      zeile("6", "Platz, Ina", { geburtsdatum: "01.01.1900" }),
      zeile("7", "Ohne, Paar"),
    ],
    EIGENE,
  );
  assert.deepEqual(ergebnis.kandidaten.map((g) => g.personen.map((p) => p.id)), [["1", "2"]]);
  assert.deepEqual(ergebnis.pruefen.map((g) => g.gruende), [["Namen weichen ab"], ["kein echtes Geburtsdatum"]]);
  assert.equal(ergebnis.ignoriert, 1);
});

test("Ein früheres Nichtmitglied der eigenen Gliederung zählt nicht als Mitglied", () => {
  const ergebnis = teileEin([zeile("1", "Muster, Kim", { gliederungen: [`${EIGENE} (09.09.2019 - 09.09.2019) - kein Mitglied`] }), zeile("2", "Muster, Kim")], EIGENE);
  assert.deepEqual(ergebnis.pruefen[0]?.gruende, ["kein Datensatz mit eigener Mitgliedschaft"]);
});

test("Wächter lässt nur das freigegebene Paar in der richtigen Richtung durch", () => {
  const url = "https://dlrg.net/apps/personen?page=duplikate";
  const freigabe = { original: "100", duplikat: "200", platzhalter: new Set(["200:kontakte:55", "200:adresse:77"]) };
  const post = (body: string, frei = true, ziel = url) => istErlaubt("POST", ziel, body, frei ? freigabe : undefined);
  const links = "personUid1=100&personUid2=200&action=auto_move_left&automove_person_2%5Badresse%5D=1";

  assert.equal(post("checkboxDuplikat%5B%5D=1&checkboxDuplikat%5B%5D=2", false), true);
  assert.equal(post(links), true);
  assert.equal(post(links, false), false);
  assert.equal(post(links.replace("auto_move_left", "auto_move_right")), false);
  assert.equal(post(links.replace("personUid2=200", "personUid2=300")), false);
  assert.equal(post("del=jepp&uid=200&newUid=100"), true);
  assert.equal(post("del=jepp&uid=100&newUid=200"), false);
  const kontakt = "action=delete2&personUid1=100&personUid2=200&format=json&person_2%5Bkontakte%5D=55";
  assert.equal(post(kontakt, true, `${url}Service`), true);
  assert.equal(post(kontakt.replace("kontakte%5D=55", "adresse%5D=77"), true, `${url}Service`), true);
  assert.equal(post(kontakt, false, `${url}Service`), false);
  assert.equal(post(kontakt.replace("=55", "=56"), true, `${url}Service`), false);
  assert.equal(post(kontakt.replaceAll("kontakte", "qualifikation"), true, `${url}Service`), false);
  assert.equal(post("action=delete1&personUid1=100&personUid2=200", true, `${url}Service`), false);
  assert.equal(istErlaubt("GET", `${url}&action=delete`, null, freigabe), false);
});

test("Ein echter Lauf braucht den Stand aus dem Testlauf", () => {
  assert.equal(validateAuftrag({ original: "1", duplikat: "2" }).testlauf, true);
  assert.equal(validateAutomatik({}).testlauf, true);
  assert.throws(() => validateAutomatik({ testlauf: "false" }));
  assert.throws(() => validateAuftrag({ original: "1", duplikat: "2", testlauf: false }));
  assert.throws(() => validateAuftrag({ original: "1", duplikat: "1" }));
  assert.throws(() => validateAuftrag({ original: "1", duplikat: "2", testlauf: "false" }));
});

test("Eigene Adresse und Anschrift bleiben am Datensatz ihres Besitzers", () => {
  const eintrag = (text: string) => [{ id: "1", text, sperrtLoeschen: false }];
  const vergleich: Vergleich = {
    person1: "1",
    person2: "2",
    loeschbar: {},
    felder: {
      name: { "1": eintrag("Peter Kretzer"), "2": eintrag("Kim Muster") },
      adresse: { "1": eintrag("Private Anschrift: Augsbergweg 58, 56626 Andernach"), "2": eintrag("Private Anschrift: Augsbergweg 58, 56626 Andernach") },
      kontakte: { "1": eintrag("E-Mail: peter.kretzer@dlrg.org"), "2": eintrag("E-Mail: Peter.Kretzer@dlrg.org") },
    },
  };
  assert.deepEqual(platzhalter(vergleich, ["1", "2"], { mails: ["peter.kretzer@dlrg.org"], anschriften: ["Augsbergweg 58, 56626 Andernach"] }).map((p) => `${p.person}:${p.feld}`), ["2:kontakte", "2:adresse"]);
});

test("Eine Platzhalter-Anschrift macht ein Paar nicht prüfpflichtig", () => {
  const ergebnis = teileEin(
    [zeile("1", "Muster, Kim", { gliederungen: [EIGENE], wohnort: "Testweg 1" }), zeile("2", "Muster, Kim", { wohnort: "Private Anschrift: Augsbergweg 58, 56626 Andernach" })],
    EIGENE,
    ["Augsbergweg 58, 56626 Andernach"],
  );
  assert.equal(ergebnis.kandidaten.length, 1);
});

test("Ein abweichender Zweitname ist nur bei gleicher Anschrift sicher", () => {
  const zeile = (id: string, name: string, wohnort: string) => ({ id, name, geburtsdatum: "01.02.2000", wohnort, gliederungen: ["OG Andernach e.V."] });
  const sicher = (a: [string, string], b: [string, string]) =>
    teileEin([zeile("1", ...a), zeile("2", ...b)], "OG Andernach").kandidaten.length === 1;
  const weg = "Robert-Koch-Straße 10, 56626 Andernach";
  assert.ok(sicher(["Muster, Kim Alex", weg], ["Muster, Kim", "Robert-Koch Str. 10, 56626 Andernach"]));
  assert.ok(sicher(["Muster, Kim-Lee", weg], ["Muster, Kim Lee", weg]));
  assert.ok(!sicher(["Muster, Kim Alex", weg], ["Muster, Kim", ""]));
  assert.ok(!sicher(["Muster, Kim Alex", weg], ["Muster, Kim", "Ringstr. 1, 56626 Andernach"]));
  assert.ok(!sicher(["Muster, Kim Alex", weg], ["Muster, Kim Luca", weg]));
  assert.ok(!sicher(["Muster-Meier, Kim", weg], ["Muster, Kim", weg]));
});
