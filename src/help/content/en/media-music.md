---
id: media-music
section: media
title-user: Keep the chords of your songs
title-admin: The Music page
search: song book, songbook, guitar, piano, tabs, sheet music, upload a song, add music, mp3 player, background music, band, rehearsal
---

## user

Music lists your recordings with the category **Music** and keeps their chords.

1. Open **Recordings** and record the song or import its file: see [Record audio or import an audio file](help:media-recordings).
2. Set its **Category** to **Music**. For a recording you already have, press **⋯**, choose **Edit** and set it there.
3. Open **Music** and choose **Missing chords**.
4. Type the chords into the field under the song and press **Save chords**.

![Under Missing chords, the field below Harbour song contains two lines of chords above Save chords.](img:media-music-chords)

The notice **Chords saved** appears, and the song is now under **With chords**. To change the chords later, press the pencil beside them.

There is one field. If you want the lyrics too, type them into it.

Press the round button to play a song. One song plays at a time, and it stops when you leave the page.

Music has no playlists, albums, artists or shuffle.

### If it does not work

- **No music yet**: no recording has the category **Music**. Press **Open Recordings** and set it.
- **Could not save chords**: the line under it says why. Chords can be up to 10,000 characters long.
- **This browser could not play the original audio.**: press **Try MP3 playback**.

Related: [Record audio or import an audio file](help:media-recordings) · [Download a copy of your data](help:account-export)

## admin

Music has no data and no route of its own: it lists the recordings whose category is Music. A song is added in Recordings.

### How it works

- The module is **Recordings and Music**, switched per person or group. Admin › Policies › **Music page** (`pages.music`) hides only the page; Recordings keep working.
- Limits are those of Recordings: 500 MB per file, chords 10,000 characters.
- One field, **Chords**. Lyrics have no field of their own.
- Playback is the page's own audio element. It stops when the person leaves the page or switches the view.
- **Export my data** writes Music recordings under `Music/`.

### What people ask

- "Where do I upload music?" In Recordings: record or **Import audio file**, then set **Category** to **Music**.
- "Can I make a playlist?" No. There are no playlists, albums, artists or shuffle.
