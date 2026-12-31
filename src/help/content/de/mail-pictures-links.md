---
id: mail-pictures-links
section: mail
title-user: Die Bilder einer E-Mail anzeigen
title-admin: Externe Bilder, Links und was UniHub aus E-Mails entfernt
search: Fotos werden nicht angezeigt, fehlen, darstellen, externe Inhalte, Zählpixel, Tracking-Pixel, Lesebestätigung, Privatsphäre, Datenschutz, Phishing, verdächtig, immer anzeigen, vertrauenswürdiger Absender, Whitelist, Dunkelmodus, einfache Ansicht, Logo, Layout kaputt, sieht falsch aus, Newsletter, Proxy
---

## user

Wenn UniHub Bilder von außerhalb der E-Mail lädt, kann der Absender erkennen, dass du sie geöffnet hast. Deine Internetadresse und dein Gerät sieht er nicht.

1. Öffne die E-Mail.
2. Zeigt sie unter **Leseansicht** oder **Dunkle Leseansicht** nur Text, tippe auf **Ursprüngliches Aussehen der E-Mail**.
3. Steht im Kasten **Externe Bilder sind für diese E-Mail blockiert.**, tippe auf **Externe Bilder laden**.

![Der Kasten „Externe Bilder sind für diese E-Mail blockiert.“ mit angehaktem „Mutmaßliche Tracking-Bilder blockieren“ und „Externe Bilder laden“.](img:mail-pictures-links-blocked)

Die Bilder erscheinen. Ist **Mutmaßliche Tracking-Bilder blockieren** angehakt, bleiben Bilder blockiert, die wohl nur melden sollen, dass du die E-Mail geöffnet hast. Entferne den Haken, wenn ein Bild fehlt, das du brauchst.

Was du in einer E-Mail antippst, gilt, bis du sie verlässt.

**Für alle E-Mails festlegen**

Öffne **Einstellungen** › **E-Mail und Regeln** und sieh unter **Lesen** nach.

- **Externe Bilder**: UniHub beginnt mit **Laden, außer Tracker**. **Alle laden** lädt auch mutmaßliche Tracking-Bilder. **Blockieren** lädt keine externen Bilder. Für einen einzelnen Absender kannst du nicht wählen.
- **Aussehen von Nachrichten**: **Vereinfacht** öffnet immer die Leseansicht, nur mit Text. **Ursprüngliches Aussehen** öffnet die E-Mail immer so, wie ihr Absender sie gestaltet hat.

**Links**

Ein Weblink öffnet sich in einem neuen Tab. UniHub warnt nicht, wenn er woandershin führt, als sein Text sagt. In der Leseansicht steht die Adresse eines Links hinter seinem Text, sodass du vor dem Antippen siehst, wohin er führt.

### Wenn es nicht klappt

- **Externe Bilder bleiben blockiert**, und es gibt keine Schaltfläche: Die Bilder dieser E-Mail lassen sich nicht laden.
- **(Kein Textinhalt. Öffne die ursprüngliche E-Mail, um sie anzusehen.)**: Tippe auf **Ursprüngliches Aussehen der E-Mail**.

Verwandt: [Anhänge senden und öffnen](help:mail-attachments) · [Prüfen, ob eine E-Mail signiert ist](help:mail-smime-received) · [Festlegen, was sich bei einer E-Mail-Adresse öffnet](help:mail-email-links)

## admin

Eine Servereinstellung oder Regel gibt es für nichts davon. Jede Person wählt unter Einstellungen › E-Mail und Regeln › Lesen: **Externe Bilder** und **Aussehen von Nachrichten**. Im Download- und im Abgleich-Modus gelten dieselben Regeln.

### So funktioniert es

- Aus jeder Nachricht entfernt: Skripte, Styles, Frames, Objekte, Embeds, SVG, Formulare und Formularfelder, `<link>`, `<meta>`, `<base>`, Audio und Video. Es bleiben nur Formatierungsattribute und Formatierungs-CSS, und kein CSS, das etwas lädt.
- Die Leseansicht zeigt nur Text; Web-, E-Mail- und Telefonlinks funktionieren darin, die Adresse eines Links steht hinter seinem Text, und zwischen den Zellen einer Tabelle steht ein Strich. Den Seitentitel und Text, den der Absender im Element selbst versteckt hat, lässt sie weg wie das ursprüngliche Aussehen, außer die Nachricht enthält sonst nichts. Das ursprüngliche Aussehen zeigt das HTML in einem abgeschotteten Frame.
- **Externe Bilder**: **Laden, außer Tracker** (Standard), **Alle laden** oder **Blockieren**. Die Einstellung gehört der Person und gilt nicht je E-Mail-Konto.
- Externe Bilder erscheinen nur im ursprünglichen Aussehen. Der Server von UniHub ruft jedes ab, wenn die Nachricht angezeigt wird; beim Eintreffen einer E-Mail wird nichts abgerufen, und nichts wird aufbewahrt. Der Server des Absenders sieht weder Adresse noch Gerät noch Cookies der lesenden Person, kann aber erkennen, dass und wann die Nachricht geöffnet wurde.
- Der Abruf: nur http und https, auf den Ports 80 und 443; nie eine private Adresse, auch nicht nach einer Weiterleitung, höchstens 3 Weiterleitungen; 10 s und 5 MB je Bild; nur PNG, JPEG, GIF, WebP, AVIF und BMP; 4 gleichzeitig je Person; keine Cookies, kein Referer. Jedes Bild braucht ein Ticket für Sitzung und Nachricht, das 30 Minuten gilt. Die Content-Security-Policy des Frames erlaubt Bilder nur von UniHubs Adressen für Anhänge und externe Bilder sowie eingebettete `data:`-Bilder.
- Im Kasten einer Nachricht steht „Externe Bilder werden für diese E-Mail über UniHub geladen.“, „Externe Bilder sind für diese E-Mail blockiert.“ oder „Externe Bilder konnten gerade nicht geladen werden.“, dazu **Externe Bilder wieder blockieren** oder **Externe Bilder laden**. „Diese Auswahl wird zurückgesetzt, wenn du die Nachricht verlässt.“
- Ein Bild, das an der Nachricht hängt (Content-ID), wird angezeigt, auch während externe Bilder blockiert sind.
- Als mutmaßliche Tracker gelten winzige oder versteckte Bilder und Adressen mit Wörtern wie track, pixel, beacon oder open. Der Haken **Mutmaßliche Tracking-Bilder blockieren** ist bei **Blockieren** und **Laden, außer Tracker** zunächst gesetzt, bei **Alle laden** nicht. Ein Bild von höchstens 2 × 2 Pixeln wird nie angezeigt: Der Server beantwortet die Anfrage mit 422 `REMOTE_IMAGE_TRACKER`.
- Links: Es bleiben nur `http(s):`, `mailto:` und `tel:`. Weblinks öffnen sich in einem neuen Tab ohne Referrer. `mailto:`-Links: [E-Mail-Links (mailto)](help:mail-email-links).
- **Aussehen von Nachrichten**: **Wie das Design der App** (Standard), **Vereinfacht**, **Ursprüngliches Aussehen**, **Je Nachricht entscheiden**. Die letzte Option öffnet gestaltete E-Mails (Layout-Tabellen, Hintergründe, mehr als 2 Bilder) im ursprünglichen Aussehen. Ein Wechsel beim Lesen gilt für diese Nachricht.
- Ein HTML-Anhang wird ohne externe Bilder und ohne funktionierende Links gezeigt. Ein SVG wird nur als Bild gezeichnet.

### Grenzen

- Keine Auswahl je Absender.
- „Erneutes Blockieren macht eine bereits gestellte Anfrage nicht rückgängig.“
- Offline sind externe Bilder nicht verfügbar.
- Keine Warnung, wenn der Text eines Links von seiner Adresse abweicht.
- Verschlüsselte E-Mails ohne bestätigte Signatur haben kein **Externe Bilder laden**: „Externe Bilder bleiben blockiert: Diese Nachricht war verschlüsselt, aber nicht signiert, ihr Inhalt könnte also unterwegs geändert worden sein.“
