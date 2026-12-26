---
id: mail-pictures-links
section: mail
title-user: Die Bilder einer E-Mail anzeigen
title-admin: Externe Bilder, Links und was UniHub aus E-Mails entfernt
search: Fotos werden nicht angezeigt, fehlen, darstellen, externe Inhalte, Zählpixel, Tracking-Pixel, Lesebestätigung, Privatsphäre, Datenschutz, Phishing, verdächtig, immer anzeigen, vertrauenswürdiger Absender, Whitelist, Dunkelmodus, einfache Ansicht, Logo, Layout kaputt, sieht falsch aus, Newsletter
---

## user

UniHub blockiert Bilder, die eine E-Mail aus dem Internet holt. Lädst du sie, kann ihr Absender erfahren, wann du die E-Mail geöffnet hast, und deine Internetadresse.

1. Öffne die E-Mail.
2. Zeigt sie unter **Leseansicht** oder **Dunkle Leseansicht** nur Text, tippe auf **Ursprüngliches Aussehen der E-Mail**.
3. Tippe im Kasten **Externe Bilder sind für diese E-Mail blockiert.** auf **Externe Bilder laden**.

Die Bilder erscheinen. **Mutmaßliche Tracking-Bilder blockieren** bleibt angehakt; Bilder, die dich wohl nur beobachten sollen, bleiben also blockiert. Entferne den Haken, wenn ein Bild fehlt, das du brauchst.

Wenn du die E-Mail verlässt, blockiert UniHub die Bilder wieder. Dauerhaft erlauben kannst du sie nicht, auch nicht für einen einzelnen Absender.

**Wählen, wie E-Mails sich öffnen**

Öffne **Einstellungen** › **E-Mail und Regeln**. Suche unter **Lesen** den Eintrag **Aussehen von Nachrichten**. **Vereinfacht** öffnet immer die Leseansicht, nur mit Text. **Ursprüngliches Aussehen** öffnet die E-Mail immer so, wie ihr Absender sie gestaltet hat.

**Links**

Im ursprünglichen Aussehen öffnet sich ein Link in einem neuen Tab. UniHub warnt nicht, wenn er woandershin führt, als sein Text sagt. In der Leseansicht lässt sich ein Link nicht antippen; seine Adresse steht hinter seinem Text.

### Wenn es nicht klappt

- **Externe Bilder bleiben blockiert**, und es gibt keine Schaltfläche: Die Bilder dieser E-Mail lassen sich nicht laden.
- **(Kein Textinhalt. Öffne die ursprüngliche E-Mail, um sie anzusehen.)**: Tippe auf **Ursprüngliches Aussehen der E-Mail**.

Verwandt: [Anhänge senden und öffnen](help:mail-attachments) · [Prüfen, ob eine E-Mail signiert ist](help:mail-smime-received)

## admin

Eine Servereinstellung gibt es für nichts davon. Jede Person wählt unter Einstellungen › E-Mail und Regeln › Lesen › **Aussehen von Nachrichten**. Im Download- und im Abgleich-Modus gelten dieselben Regeln.

### So funktioniert es

- Aus jeder Nachricht entfernt: Skripte, Styles, Frames, Objekte, Embeds, SVG, Formulare und Formularfelder, `<link>`, `<meta>`, `<base>`, Audio und Video. Es bleiben nur Formatierungsattribute und Formatierungs-CSS, und kein CSS, das etwas lädt.
- Die Leseansicht zeigt nur Text; die Adresse eines Links steht hinter seinem Text. Das ursprüngliche Aussehen zeigt das HTML in einem abgeschotteten Frame.
- Die Content-Security-Policy des Frames blockiert jede Anfrage außer der an UniHubs eigene Adresse für Anhänge. Externe Bilder sind erst nach **Externe Bilder laden** erlaubt, für diesen Besuch dieser Nachricht.
- Ein Bild, das an der Nachricht hängt (Content-ID), wird angezeigt, auch während externe Bilder blockiert sind.
- Als mutmaßliche Tracker gelten winzige oder versteckte Bilder und Adressen mit Wörtern wie track, pixel, beacon oder open. Der Haken **Mutmaßliche Tracking-Bilder blockieren** ist standardmäßig gesetzt. Im Kasten steht: „Die Erkennung kann Tracker übersehen oder nützliche Bilder blockieren. Angeklickte Links können dich weiterhin nachverfolgen.“
- Links: Es bleiben nur `http(s):`, `mailto:` und `tel:`. Sie öffnen sich in einem neuen Tab ohne Referrer.
- **Aussehen von Nachrichten**: **Wie das Design der App** (Standard), **Vereinfacht**, **Ursprüngliches Aussehen**, **Je Nachricht entscheiden**. Die letzte Option öffnet gestaltete E-Mails (Layout-Tabellen, Hintergründe, mehr als 2 Bilder) im ursprünglichen Aussehen. Ein Wechsel beim Lesen gilt für diese Nachricht.
- Ein HTML-Anhang wird ohne externe Bilder und ohne funktionierende Links gezeigt. Ein SVG wird nur als Bild gezeichnet.

### Grenzen

- Kein „Bilder immer laden“, weder je Absender noch für alle. Die Auswahl endet, wenn die Nachricht verlassen wird.
- „Erneutes Blockieren macht bereits gesendete Anfragen nicht rückgängig.“
- Keine Warnung, wenn der Text eines Links von seiner Adresse abweicht.
- Verschlüsselte E-Mails ohne bestätigte Signatur haben kein **Externe Bilder laden**: „Externe Bilder bleiben blockiert: Diese Nachricht war verschlüsselt, aber nicht signiert, ihr Inhalt könnte also unterwegs geändert worden sein.“
