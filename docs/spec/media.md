# Recordings and Music

Covers the Recordings page (the recorder, imports, the list on this device, the library) and the Music page.

## media-recordings

**Recordings: limits, uploads and storage**

- **Can do:** everyone with Recordings and Music on records audio in the browser or app, imports audio files, and plays, edits, downloads and deletes their own recordings.
- **Where:** Recordings (**Aufnahmen**) › **Record** (**Aufnehmen**; on a small screen the microphone at the top) › **Pause** (**Pausieren**), **Resume** (**Fortsetzen**), **Stop** (**Stoppen**) › **Save the recording** (**Aufnahme speichern**): **Name**, **Tags**, **Category** (**Kategorie**: None, Music, Journal, Memory, Reminder), **Recorded** (**Aufgenommen**), **Description** (**Beschreibung**) › **Save recording** (**Aufnahme speichern**). **Recording lists** (**Aufnahmelisten**) › **Import audio file** (**Audiodatei importieren**). A recording's **⋯**: **Edit**, **Download** (**Herunterladen**), **Download as MP3** (**Als MP3 herunterladen**), **Delete**. The section **On this device** (**Auf diesem Gerät**) with **Continue** (**Weiter**), **Try again**, **Retry now** (**Jetzt erneut versuchen**), **Discard**.
- **Limits and messages:** 500 MB per recording ("Recording exceeds the 500 MB limit" / "Die Aufnahme überschreitet die Grenze von 500 MB"); no storage quota. The server keeps at most 20 tags of 80 characters, a name of 255 and a description of 5,000 characters, and cuts anything longer without a message; chords over 10,000 characters are refused when a recording is edited and cut when an upload starts. Import: MP3, M4A, MP4, WAV, OGG, WEBM, FLAC, AAC, AIFF. A partial upload expires after 24 hours. "Recording upload failed" with the reason, or "Sign in again, then save the recording." "Recovered, not saved yet" after an interruption. "This browser does not allow storing recordings on the device. Keep the app open until an upload finishes." "The browser keeps audio processing on". "Recording was interrupted" / "The system paused audio. The recording may have a gap." "This browser could not play the original audio." with **Try MP3 playback** (**MP3-Wiedergabe versuchen**). No transcription; recordings cannot be shared.
- **How it works:** a recording is mono WAV, about 5 to 6 MB a minute, written to the device every 2 seconds, so a crash loses at most the last 2 seconds. The device keeps it in IndexedDB until the server has it. Uploads go one at a time in pieces of 512 KiB (`POST /api/recordings/uploads/start`, `…/:id/chunk`, `…/:id/complete`); they continue with the page closed in Chrome, Edge and on Android through Background Sync, in Safari and Firefox only briefly. An upload stalled for 10 minutes sends "Recording not uploaded yet" with the percentage; also "Sign in to finish uploading" and "Recording could not be uploaded". Rows of `recordings` with `recording_tags` and `recording_tag_links`; files under `/app/uploads/recordings`. **Download** gives the original (`GET /api/recordings/:id/file`); **Download as MP3** converts on the server, one at a time, 15 minutes at most, and caches the result. **Delete** moves the recording with its file to the bin. Everything is owner-scoped.
- **Rules:** `modules.recordings` (**Recordings and Music**), per person or group; `ai.recordings` (**Recordings for AI**).
- **More:** [Recordings](../RECORDINGS.md) · [Modules](../MODULES.md)

## media-music

**The Music page**

- **Can do:** everyone with Recordings and Music on keeps the chords of recordings whose category is Music and plays them.
- **Where:** Music (**Musik**) › **With chords** (**Mit Akkorden**) or **Missing chords** (**Akkorde fehlen**) › the field under a song › **Save chords** (**Akkorde speichern**); the pencil beside saved chords. A song is added in Recordings: record or **Import audio file**, then **Category** › **Music**. Empty page: **No music yet** (**Noch keine Musik**) with **Open Recordings** (**Aufnahmen öffnen**).
- **Limits and messages:** "Chords saved" ("Akkorde gespeichert"). "Could not save chords" ("Akkorde konnten nicht gespeichert werden") with the server's text; chords over 10,000 characters are refused on an edit (`CHORDS_TOO_LONG`). One field, **Chords** (**Akkorde**); lyrics have no field of their own. One song plays at a time, and playback stops when the person leaves the page or switches the view. No playlists, albums, artists or shuffle.
- **How it works:** Music has no data and no route of its own: it lists the person's recordings with category `music`, and the chords are stored in the recording's metadata through `PUT /api/recordings/:id`. Limits are those of Recordings. Playback is the page's own audio element. Export my data writes Music recordings under `Music/`.
- **Rules:** `modules.recordings` (**Recordings and Music**); `pages.music` (**Music page**) hides only the page, and Recordings keep working.
- **More:** [Recordings](../RECORDINGS.md) · [Modules](../MODULES.md)
