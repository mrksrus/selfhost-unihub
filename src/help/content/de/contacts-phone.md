---
id: contacts-phone
section: contacts
title-user: Deine UniHub-Kontakte auf dem Android-Telefon sehen
title-admin: Kontakte auf dem Telefon (Android-App)
search: Anruferkennung, wer ruft an, unbekannte Nummer, WhatsApp-Namen, Telefonbuch, Handy, Smartphone, Kontakte synchronisieren, Synchronisierung, Kontakte fehlen auf dem Handy, vom Handy entfernen, Samsung, Pixel, Google Kontakte, Zwei-Wege
---

## user

Für das iPhone siehe [Herausfinden, was die iPhone-App kann und was nicht](help:apps-iphone-use).

1. Öffne die UniHub-App auf deinem Android-Telefon und melde dich an.
2. Fragt die App **UniHub-Kontakte auf diesem Telefon anzeigen?**, tippe auf **Kontakte anzeigen**.
3. Erlaube den Zugriff auf die Kontakte, wenn Android danach fragt.

Deine UniHub-Kontakte stehen jetzt in den Kontakten des Telefons, sodass andere Apps ihre Namen zeigen können.

Was du im UniHub-Konto des Telefons hinzufügst, änderst oder löschst, ändert sich auch in UniHub, und umgekehrt. Das Telefon aktualisiert sich etwa alle sechs Stunden und immer, wenn du die UniHub-App verlässt.

**Company** und geteilte Adressbücher kommen nur zum Lesen aufs Telefon. Was du dort an ihnen änderst, wird überschrieben. Soll eines nicht auf deine Telefone, öffne es in UniHub und schalte **Auf meinen Telefonen** aus.

![Im geteilten Adressbuch „Suppliers“ ist „Auf meinen Telefonen“ ausgeschaltet.](img:contacts-phone-switch)

**Nicht jetzt getippt, oder die App hat nicht gefragt?**

Öffne die Einstellungen des Telefons und wähle **Konten**, dann **Konto hinzufügen** und **UniHub**.

**Beenden**

Die App schreibt: „Zum Beenden entferne das UniHub-Konto in den Einstellungen des Telefons unter Konten.“ Das nimmt alle UniHub-Kontakte vom Telefon, auch das, was nur das Telefon gespeichert hat, etwa Klingeltöne. In UniHub bleiben deine Kontakte erhalten.

### Wenn es nicht klappt

- **Ohne Zugriff auf die Kontakte kann UniHub sie auf diesem Telefon nicht anzeigen**: Erlaube UniHub in den Einstellungen des Telefons den Zugriff auf die Kontakte.
- Android fragt bei vielen Löschungen nach: Es wartet, wenn du zehn oder mehr Kontakte auf einmal löschst und das mindestens ein Viertel deiner Kontakte ist. Öffne die Meldung von Android und wähle, ob die Kontakte gelöscht werden oder zurückkommen.

Verwandt: [UniHub auf dein Telefon oder deinen Computer holen](help:start-install) · [Kontakte in einem Adressbuch teilen](help:contacts-shared-books) · [Einen Kontakt hinzufügen, ändern oder löschen](help:contacts-add)

## admin

Nach der Anmeldung fragt die Android-App einmal je Server, sofern die Person mindestens einen Kontakt oder ein Adressbuch für das Telefon hat. Später: Android-Einstellungen › Konten › Konto hinzufügen › UniHub. Auch die iPhone-App gleicht Kontakte ab (Einstellungen › Offline lesen › **Kontakte auf diesem iPhone**), nach anderen Regeln: Nichts, was auf dem iPhone geschieht, löscht einen Kontakt in UniHub. Siehe [Die iPhone-App: Sperre, Kontakte, Benachrichtigungen und Grenzen](help:apps-iphone-use).

### So funktioniert es

- Persönliche Kontakte werden in beide Richtungen abgeglichen, in einem Android-Konto „UniHub“, das nach dem Server benannt ist.
- Abgeglichen: jedes Feld mit seiner Bezeichnung, der Favoritenstern und das Foto, außer Notizen, Kategorien und den Details aus Importen.
- Nur auf dem Telefon: phonetische Namen, weitere Ereignisse, Gruppen, Klingeltöne, eine Nummer mit mehr als 64 Zeichen. Ein Kontakt ohne Namen, Organisation, E-Mail-Adresse und Nummer kommt nicht aufs Telefon.
- Konflikte: Ein Feld, das auf beiden Seiten geändert wurde, bekommt UniHubs Wert; Listen werden Wert für Wert zusammengeführt. Ein Kontakt, der auf dem Telefon mit derselben E-Mail-Adresse oder Nummer wie einer in UniHub angelegt wird, wird mit diesem verbunden.
- Auf dem Telefon gelöscht: in UniHubs Papierkorb, außer UniHub hat den Kontakt seit dem letzten Abgleich geändert; dann kommt er zurück. In UniHub gelöscht: Der Kontakt verschwindet vom Telefon, außer er wurde dort seither geändert. Zehn oder mehr Löschungen auf einmal, die mindestens ein Viertel der Kontakte sind, warten in Androids Meldung „Zu viele Löschungen“: in UniHub löschen oder auf dem Telefon wiederherstellen.
- Zeitpunkt: etwa alle sechs Stunden, kurz nachdem eine Kontakte-App etwas ändert, und immer, wenn die App verlassen wird.
- Geteilte Adressbücher und Company gehen nur vom Server zum Telefon, als schreibgeschützte Gruppen mit dem Namen des Adressbuchs; eine Änderung auf dem Telefon wird überschrieben. **Auf meinen Telefonen** gilt je Adressbuch, ist anfangs eingeschaltet und betrifft alle Telefone der Person.
- Abmelden, eine beendete Sitzung oder ausgeschaltete Kontakte entfernen UniHubs Kontakte beim nächsten Abgleich; nach dem Anmelden kommen sie zurück.

### Was du festlegen kannst

Verwaltung › Richtlinien › Telefon und offline › **Kontakte auf dem Telefon**. Verboten: Die Anfragen des Telefons bekommen 403 `MODULE_DISABLED`, und **Auf meinen Telefonen** ist ausgegraut. Bei einer Änderung meldet UniHub: „Telefone entfernen UniHub-Kontakte beim nächsten Abgleich; in UniHub bleiben sie. Änderungen, die seit dem letzten Abgleich auf einem Telefon gemacht wurden, gehen verloren.“

### Grenzen

Die App schreibt „Zum Beenden entferne das UniHub-Konto in den Einstellungen des Telefons unter Konten.“ Wer das Konto entfernt, die App deinstalliert oder sie mit einem anderen Server verbindet, löscht auch, was nur das Telefon gespeichert hat. Wer stattdessen in den Android-Einstellungen den Abgleich für das Konto ausschaltet, behält die Kopie auf dem Telefon. Beides ändert nichts an den Kontakten in UniHub.
