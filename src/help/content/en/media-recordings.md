---
id: media-recordings
section: media
title-user: Record audio or import an audio file
title-admin: Recordings: limits, uploads and storage
search: voice memo, dictaphone, dictation, record a meeting, audio note, upload audio, play back, listen, rename, transcribe, speech to text, offline recording, recording lost, voice recorder, audio recorder
---

## user

1. Open **Recordings** and press **Record**. On a small screen it is the microphone at the top.
2. Allow the microphone if your browser asks.
3. Speak. Press **Pause** for a break and **Resume** to carry on. Press **Stop** to finish.
4. Under **Save the recording**, enter a **Name**. **Tags** and **Category** are optional.
5. Press **Save recording**.

The recording uploads on its own. It stays under **On this device** until the upload finishes. You can leave the page. If UniHub tells you to keep the app open, wait for the upload to finish first.

**Import a file instead**

Open **Recordings**. Under **Recording lists**, choose **Import audio file** and pick your file. Check the **Name** and press **Save recording**.

**Play, change or delete**

Press the round button on a recording to play it. Behind **⋯** are **Edit** for the name and the other fields, **Download**, **Download as MP3** and **Delete**. A deleted recording goes to the bin and can be restored from there.

![The recording has a round play button on the left and a ⋯ menu on the right with Edit, Download, Download as MP3 and Delete.](img:media-recordings-menu)

Recordings are yours alone; they cannot be shared. UniHub has no transcription.

### If it does not work

- **Recovered, not saved yet** under **On this device**: a recording was interrupted. Press **Continue**, check it and save it.
- **Upload refused** or **Waiting to upload**: the line says why. Press **Try again** or **Retry now**.
- **This browser could not play the original audio.**: press **Try MP3 playback**.

Related: [Keep the chords of your songs](help:media-music) · [Get back something you deleted](help:account-bin) · [Read without a connection](help:start-offline)

## admin

Recordings and Music are one module, **Recordings and Music**, switched per person or group. Admin › Policies › **Music page** removes only the Music page.

### How it works

- A recording is mono WAV, about 5 to 6 MB a minute. It is written to the device every 2 seconds, so a closed app or a crash loses at most the last 2 seconds.
- The device keeps a recording (IndexedDB) until the server has it. Uploads go one at a time, in pieces of 512 KiB. They continue with the page closed in Chrome, Edge and on Android (Background Sync), in Safari and Firefox only briefly.
- An upload that has not moved for 10 minutes sends "Recording not uploaded yet" with the percentage. Further notifications: "Sign in to finish uploading", "Recording could not be uploaded".
- **Download** gives the original file. **Download as MP3** converts on the server and caches the result; the original stays.
- **Delete** moves the recording with its file to the bin.
- Recordings belong to one person and are never shared.

### Limits

- 500 MB per recording. No storage quota.
- 20 tags of at most 80 characters; name 255, description 5,000 and chords 10,000 characters. A longer tag, name or description is cut without a notice; longer chords are refused when you edit a recording.
- A partial upload expires after 24 hours.
- MP3 conversion: one at a time per server, 15 minutes at most.
- Import: MP3, M4A, MP4, WAV, OGG, WEBM, FLAC, AAC, AIFF.
- No transcription.

### When it fails

- "Recording exceeds the 500 MB limit".
- "Recording upload failed" with the reason, or "Sign in again, then save the recording."
- "This browser does not allow storing recordings on the device. Keep the app open until an upload finishes."
- "The browser keeps audio processing on": automatic volume, noise suppression or echo cancellation stayed on; the volume may change during the recording.
- "Recording was interrupted" / "The system paused audio. The recording may have a gap."
- "This browser could not play the original audio." with **Try MP3 playback**, then "MP3 playback is unavailable. You can still download the original."
