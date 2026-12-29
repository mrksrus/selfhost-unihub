---
id: mail-send-later
section: mail
title-user: Send an email later
title-admin: Send later and Send delay
search: schedule, scheduled, timer, timed, send at a time, send tomorrow, tomorrow morning, postpone, delay delivery, defer delivery, delayed, outbox, queue
---

## user

Your email goes out at the time you choose, even with your phone or computer off.

Turn it on once:

1. Open **Settings** and choose **Mail and rules**.
2. Under **Optional compose features**, turn on **Send later**.

Then, for each email:

1. Write your email.
2. Press the arrow beside **Send**.

![The arrow beside Send opens Send later, with four suggested times followed by “Pick a date and time…”.](img:mail-send-later-menu)

3. Choose a suggested time such as **Tomorrow morning**, or choose **Pick a date and time…**.
4. If you chose your own time, set **Date and time** at least a minute ahead and press **Schedule**.

A notice says **Scheduled for** and the time. The email waits in **Drafts** until then.

To change the time or stop the email, open **Drafts**. Press **Edit time** or **Cancel schedule** on the email.

![In Drafts, Cancel schedule and Edit time appear beside the scheduled time of Tuesday at 08:00.](img:mail-send-later-drafts)

### If it does not work

- Still in **Drafts** after its time: open **Settings** › **Pages and modules**. Turn on **Background work** for **Mail**.
- **Not sent** on the email in **Drafts**: the line below says why, for example that the account is disconnected. Put that right, then press **Send now** or **Reschedule**.
- **May have been sent: check Sent**: look in **Sent** before you send it again.

Related: [Stop an email after pressing Send](help:mail-stop-sending)

## admin

Settings › Mail and rules › Optional compose features: **Send later** and **Send delay** (Off, 30 seconds, 1 minute, 5 minutes, 15 minutes). Both are each person's own and off by default.

### How it works

- The server stores one schedule per draft. The draft stays in Drafts and can be edited until the send starts.
- The server sends it. A worker looks for due messages every 5 seconds, so no device has to be on, and a schedule survives a restart of the API.
- A send-once key makes sure a message goes out at most once.
- Send delay uses the same mechanism. **Send** schedules the draft for now plus the delay. **Undo** on the notice cancels the schedule and opens the draft again, unless another message is open; then the draft stays in Drafts. The notice lasts at most 60 seconds. While the message still waits, **Cancel schedule** in Drafts stops it. **Send now** skips the delay.
- The arrow beside **Send** is named "Send later" while Send later is on, and "More send options" with only a Send delay. Its menu starts with **Send now** when a delay is set. The times under "Send later": In 1 minute, In 15 minutes, In 1 hour, Tomorrow morning, and Monday morning on a Friday or Saturday.
- **Send now** on a scheduled email that the mail server refuses leaves the schedule as it was.
- The picker refuses a time less than a minute ahead; the server refuses one less than 10 seconds or more than a year ahead.
- A restore of the server's backup brings a scheduled draft back without its schedule.

### Limits

- There is no recall. Once the mail server has accepted a message, UniHub cannot take it back.
- A waiting message, scheduled or delayed, is held while Mail or its **Background work** is off for the person (Settings › Pages and modules), while the person is deactivated and while a restore runs.
- For that reason Send delay is ignored while **Background work** is off: **Send** sends at once.

### When it fails

- The row in Drafts says "Not sent", with the reason below it and the notification "Scheduled email not sent": the account is inactive or disconnected or has no password, or the mail server refused the message. **Send now** or **Reschedule**.
- The row says "May have been sent: check Sent", with the notification "Scheduled email may not have been sent": the outcome is unknown. UniHub does not try again by itself. The person checks Sent before sending again; **Clear** removes the note.
