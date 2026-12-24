# App Privacy answers

The answers for App Store Connect → App Privacy, and the reasons. Apple counts
data as "collected" when it leaves the device in a way that lets the
developer or a third party access it beyond what serving a request in real
time needs.

## Data collection

**Answer: "No, we do not collect data from this app."**

- The app sends data only to the UniHub server the person connects it to,
  apart from what the person chooses to load: **Load remote images** in a
  mail fetches those images from the sender's servers, as in any mail app.
  That server is run by the person or their organisation, not by the
  developer of the app; the developer has no access to it and receives
  nothing from the app.
- The app has no analytics, no advertising, no crash reporting of its own and
  no third-party framework (`ios/scripts/check-ipa.sh` checks that the bundle
  holds none). It uses no push service.
- Tracking: none. `NSPrivacyTracking` is false and there are no tracking
  domains (`ios/App/PrivacyInfo.xcprivacy`, `ios/Widgets/PrivacyInfo.xcprivacy`).

## What stays on the iPhone or goes to the person's own server

For the privacy policy and for a reviewer who asks; none of it reaches the
developer.

| Data | Where |
| --- | --- |
| Server address, lock settings | On the iPhone (the app's own settings) |
| Sign-in session, chat keys, page data | In the app's web view storage, excluded from iCloud and computer backups |
| Contacts | Only when the person turns them on: between their UniHub server and the iPhone's contacts (their default account, which may be iCloud) |
| Photos, camera, microphone, files | Only what the person picks, records or opens, sent to their UniHub server |
| Face ID, Touch ID, passcode | Checked by iOS; the app gets only the result |
| Widget data | A file in the app's App Group, written by the app, read by its widgets |

## Required reason APIs

`NSPrivacyAccessedAPICategoryUserDefaults`, reason `CA92.1`: the app reads
and writes its own settings. The widget extension's manifest declares none.

## Permissions the app asks for

Camera, microphone, contacts, Face ID, local network and adding to Photos,
each with the text in `ios/Config/App-Info.plist`, each asked only when the
person first uses the feature.
