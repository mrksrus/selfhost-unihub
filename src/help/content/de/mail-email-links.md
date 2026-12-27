---
id: mail-email-links
section: mail
title-user: Festlegen, was sich bei einer E-Mail-Adresse öffnet
title-admin: E-Mail-Links (mailto)
search: mailto, Standard-Mail-App, Standard-E-Mail-Programm, E-Mail-Handler, öffnen mit, Outlook öffnet sich, Apple Mail öffnet sich, Thunderbird, Gmail öffnet sich, falsche App öffnet sich, Adresse anklicken, aus Link schreiben, Kontaktlink, Protokoll-Handler, nichts passiert beim Klick auf eine Adresse
---

## user

Tippe in **Kontakte**, in einer E-Mail oder im **Chat** auf eine E-Mail-Adresse. In UniHub öffnet sich eine neue E-Mail, in der die Adresse schon steht. Nichts wird von selbst gesendet.

**Stattdessen die E-Mail-App deines Geräts öffnen**

1. Öffne **Einstellungen** und wähle **E-Mail und Regeln**.
2. Suche unter **Schreiben** den Eintrag **E-Mail-Adressen** und wähle **Die E-Mail-App des Geräts öffnen**.

Um zurückzuwechseln, wähle **In UniHub schreiben**.

**E-Mail-Adressen auf anderen Websites**

1. Öffne in einem Browser **Einstellungen** und wähle **E-Mail und Regeln**.
2. Tippe neben **E-Mail-Links auf anderen Websites** auf **UniHub verwenden**.
3. Stimme zu, wenn der Browser fragt.

Eine E-Mail-Adresse auf einer anderen Website öffnet jetzt eine neue E-Mail in UniHub. Bist du abgemeldet, meldest du dich zuerst an.

Auf einem Android-Telefon kann die UniHub-App das für das ganze Telefon übernehmen. Die E-Mail-App eines iPhone kann UniHub nicht sein.

### Wenn es nicht klappt

- Die E-Mail-App deines Geräts öffnet sich, obwohl **In UniHub schreiben** gewählt ist: Füge in UniHub ein E-Mail-Konto hinzu, oder schalte **E-Mail** ein.
- **Dieser Browser kann E-Mail-Links von anderen Websites nicht in UniHub öffnen.**: Safari kann das nicht, und auf einem iPhone oder iPad kann es kein Browser. Nimm auf einem Computer Chrome, Edge oder Firefox.
- Keine Zeile **E-Mail-Links auf anderen Websites**: Du bist in der Android- oder der iPhone-App.

Verwandt: [Die UniHub-App auf dein Android-Telefon holen](help:apps-android) · [Eine E-Mail schreiben und senden](help:mail-write) · [Einen Kontakt finden, anrufen oder anschreiben](help:contacts-find-call)

## admin

Einstellungen › E-Mail und Regeln › Schreiben › **E-Mail-Adressen** ist die eigene Einstellung jeder Person: **In UniHub schreiben** (Standard seit 0.47.2) oder **Die E-Mail-App des Geräts öffnen** (Standard davor).

### So funktioniert es

- Die Wahl gilt für eine Adresse in den Kontakten, für einen `mailto:`-Link in einer Nachricht und für Adressen und `mailto:`-Links im Chat, die dort anklickbar werden.
- Ein `mailto:`-Link in einer Nachricht öffnet die Seite von UniHub zum Schreiben; in der Android- und der iPhone-App öffnet er sich in der App selbst.
- Ohne das Modul E-Mail oder ohne E-Mail-Konto öffnet ein Link immer die E-Mail-App des Geräts.
- Andere Websites: Die Zeile **E-Mail-Links auf anderen Websites** mit **UniHub verwenden** bittet den Browser, UniHub zu seiner E-Mail-App zu machen. Die installierte Web-App meldet in Chromium-Browsern einen `mailto`-Handler an.
- Ist die Person abgemeldet, meldet sie sich zuerst an; dann öffnet sich die neue E-Mail.

### Grenzen

- Safari hat diese Funktion nicht, und auf einem iPhone oder iPad hat sie kein Browser. In der Zeile steht dann „Dieser Browser kann E-Mail-Links von anderen Websites nicht in UniHub öffnen.“
- In der Android- und der iPhone-App wird die Zeile nicht angezeigt.
- Die Android-App ist die E-Mail-App des Telefons, sobald die Person beim ersten Link UniHub mit **Immer** wählt: [Die Android-App: Download, Signatur und Updates](help:apps-android).
- Die iPhone-App kann nicht die E-Mail-App des Telefons sein: E-Mail-Links in anderen Apps öffnen die E-Mail-App, die auf dem iPhone eingestellt ist.

### Wenn es fehlschlägt

- „UniHub konnte nicht als E-Mail-App dieses Browsers eingerichtet werden“: Der Browser hat die Registrierung abgelehnt; seinen Grund nennt die Zeile unter der Meldung. Wer nur die Frage des Browsers abgelehnt hat, sieht keine Meldung und kann noch einmal **UniHub verwenden** wählen.
