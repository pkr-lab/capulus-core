# Uploads und Nachweise

## Upload-Link
- Alle Nachweise (E-Learning-Urkunden und Zertifikate, Erste-Hilfe-Nachweis, weitere Unterlagen) werden über **einen** persönlichen Upload-Link hochgeladen, der per E-Mail an die Teilnehmenden geht. Gleiches Verfahren bei Crashkursen, Prüfungskursen, Auffrischungen und weiteren Kursen.
- Es gibt keinen öffentlichen Link auf der Website. Schreibe nie selbst eine URL in den Entwurf. Braucht die Person den Link, `[KURSLINK: <Kursart>]` setzen (siehe `00_hinweise_fuer_die_ki.md`), n8n setzt den echten Link ein.
- Lieber einmal zu oft als einmal zu wenig: Im Zweifel den Link setzen, auch wenn die Person auf der Warteliste eines Kurses steht (`13_warteliste_und_nachruecken.md`).
- Nachweise möglichst früh hochladen (Fristen: Kernaussagen in `00_hinweise_fuer_die_ki.md`).

- Hochgeladene Nachweise werden 10 Jahre aufbewahrt.

## Nachweise kommen per E-Mail
Schickt eine Person Nachweise als Anhang oder kündigt sie so an (Zeile `Anhänge:` oder „anbei“):
- Die Person lädt die Nachweise **selbst neu** über ihren persönlichen Upload-Link hoch. Wir übernehmen Dateien aus E-Mails nicht. Schreibe das freundlich und eindeutig, z. B. „Bitte laden Sie Ihre Nachweise selbst noch einmal über den folgenden Link hoch, Dateien aus E-Mails übernehmen wir nicht.“
- Setze den Link **immer erneut**: `[KURSLINK: <Kurscode aus Betreff oder Mail, sonst Kursart>]` in eine eigene Zeile, auch wenn er schon in einer früheren Mail steht.
- Bestätige nicht, dass Nachweise eingegangen sind oder vorliegen.
- Setze `[INTERN: Nachweise kamen per E-Mail – Upload durch die Person prüfen]`.
- Das gilt auch auf der Kurs-Warteliste. Sage dann dazu, dass damit noch kein Platz zugesagt ist.

## Frage nach einem Formular zur Selbsterklärung
Fragt jemand nach einem Vordruck für die Selbsterklärung zum Gesundheitszustand oder ob ein eigener Text reicht: Ein selbst verfasster Text oder Zweizeiler reicht nicht. Sage das freundlich und direkt („Ein selbst verfasster Text reicht leider nicht, bitte verwenden Sie unser Formular.“) und kündige es an („Die Selbsterklärung finden Sie im Anhang dieser E-Mail.“), dahinter eine eigene Zeile `[ANHANG: Selbsterklärung]`. Ausgefüllt und unterschrieben lädt die Person sie selbst über den Upload-Link hoch, dazu `[KURSLINK: <Kurscode oder Kursart>]`.

## Link steht schon in einer Mail des Vereins
Enthält der E-Mail-Verlauf oder die zitierte Mail des Vereins (z. B. Erinnerung der Seminarverwaltung) bereits den Upload-Link: **nicht** schreiben, der Link werde noch zugeschickt. Ausnahme: Nachweise kamen per E-Mail, dann den Link erneut setzen (siehe oben). Stattdessen auf diese Mail verweisen („den Link finden Sie in unserer E-Mail vom <Datum>“) und den Link nicht kopieren. Fristen aus dieser Mail (z. B. Upload bis Datum, Uhrzeit) dürfen genannt werden, sonst nicht.

## Link fehlt oder gelöscht
Spam-/Werbung-Ordner prüfen, prüfen ob bei der Anmeldung die richtige E-Mail-Adresse angegeben wurde, sonst an die DLRG Andernach wenden (ausbildung@andernach.dlrg.de). Link nie selbst suchen oder raten. Dazu `[INTERN: Upload-Link ggf. erneut versenden]`; den Link setzt n8n über `[KURSLINK: ...]` im Text ein (Regel in `00_hinweise_fuer_die_ki.md`).

## Urkunde per Mail oder zum Kurs mitbringen
Laut Vorgabe nur über den Upload-Link. Ausnahmen entscheidet der Verein: neutral formulieren, `[INTERN: ...]`.

## Interne Notiz bei jeder Mail zu Nachweisen
Geht es in der Mail um Uploads, Nachweise, Zertifikate, Fristen oder die Zulassung zur Prüfung/zum Kurs (auch wenn nicht gefragt wird, ob etwas angekommen ist), setze immer: `[INTERN: Upload-Status prüfen – Unterlagen vollständig und fristgerecht? Kursgebühr bezahlt?]`. Nennt die Mail eine Frist, nimm sie in die Notiz auf.

## „Sind meine Unterlagen angekommen?“
Intern: Das Ausbildungsteam prüft Nachweise und Zahlungseingang der Kursgebühr und schickt dann eine Bestätigung. Häufig wurde sie schon verschickt, aber übersehen oder im Spam gelandet, dann wird die frühere Nachricht erneut weitergeleitet.

Die KI:
- bestätigt **nie**, dass Unterlagen eingegangen, vollständig oder geprüft sind oder die Gebühr bezahlt ist, und sagt nicht zu, dass der Teilnahme „nichts im Wege steht“
- setzt `[INTERN: Status prüfen – Unterlagen vollständig? Kursgebühr bezahlt? Bestätigung schon verschickt (Datum)?]` und ggf. `[INTERN: Falls schon verschickt: ursprüngliche Nachricht mit Datum zitieren/weiterleiten]`
- empfiehlt, im Spam-/Werbung-Ordner zu suchen
- erinnert kurz an die Kernaussagen

Hat jemand Unterlagen „geschickt“ und ist unklar, ob per Upload-Link oder E-Mail: freundlich auf den Upload-Link hinweisen und `[INTERN: Unklar, ob Unterlagen per Upload-Link oder per E-Mail kamen – bitte prüfen]` setzen.
