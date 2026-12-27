---
id: calendar-invite
section: calendar
title-user: Invite guests to a meeting, or answer an invitation
title-admin: Meeting invitations through Microsoft 365 and Google
search: RSVP, meeting request, participants, video call, video conference, online meeting, Zoom, conference link, calendar invite, ics invitation, accept meeting, tentative, propose new time, reschedule request, schedule a call, Outlook meeting, Google Meet link missing
---

## user

To invite guests, connect your Microsoft 365 or Google calendar through your email account in UniHub.

1. Open **Calendar** and press **New event**. On a phone or in a narrow window it is the **+** at the top.
2. Under **Calendar**, choose your own Microsoft 365 calendar or your Google account's primary calendar. Other calendars cannot send invitations.
3. Enter **Title**, **Start** and **End**. The meeting needs times and must not repeat.
4. Under **Invite guests with …**, type the email addresses, separated by commas.
5. For a video meeting, turn on **Add Microsoft Teams** or **Add Google Meet**.
6. Check the line **Send from … to …** and press **Send invitations (…)**.

![Microsoft Teams is on, and the Send from line lists two guests above Send invitations (2).](img:calendar-invite-guests)

Microsoft or Google sends the invitations from your address. Change the meeting later in Outlook or Google Calendar, not in UniHub.

In UniHub's own calendars, the addresses under **Attendees** stay in UniHub and nobody is invited.

**Answer an invitation**

1. Open the meeting in **Calendar**.
2. Press **Check invitation in …**.
3. Press **Accept**, **Maybe** or **Decline**.

A Microsoft 365 calendar may also offer **Suggest another time**.

### If it does not work

- No field **Invite guests with …**: the calendar belongs to no Microsoft 365 or Google account, or the event exists already.
- **Choose your own Microsoft 365 or primary Google calendar.**: choose that calendar under **Calendar**. If it is already chosen, [connect it through your email account](help:calendar-connect-account). Then send again.
- **Choose a timed meeting, a connected work calendar and valid guest addresses.**: the event is all-day or repeats, or an address is mistyped or your own.

Related: [Connect a calendar from Google, Microsoft or another service](help:calendar-connect-account) · [Add, change or delete an event](help:calendar-add-event)

## admin

Nothing to switch on. A person invites from their own Microsoft 365 calendar or from the primary calendar of their Google account, and only when that calendar account is linked to a mailbox signed in at the provider: [Calendar accounts and sync](help:calendar-connect-account), [Microsoft 365 sign-in for mailboxes](help:admin-microsoft-365), [Google sign-in for mailboxes](help:admin-google-sign-in).

### How it works

- The field **Invite guests with Outlook** or **Invite guests with Google Calendar** shows for a new event in any calendar of a Microsoft 365 or Google account, also where sending is refused.
- With an address in the field, the dialog adds **Add Microsoft Teams** or **Add Google Meet** and the line "Send from <mailbox> to <guests>. Guests can see the meeting details and may see each other’s addresses."
- UniHub sends no invitation itself. The provider creates the meeting and mails the guests from the person's mailbox.
- Afterwards the meeting is changed at the provider. In UniHub, edit and delete stay locked: "Meetings are changed in Outlook. Use the original calendar for changes to the meeting details."
- An invited person presses **Check invitation in …**, which reads the meeting from the provider, then **Accept**, **Maybe** or **Decline**. The answer goes to the organiser through the provider. **Suggest another time**: Microsoft 365 only, and only when the organiser allows it.

### Limits

- Single meetings with times: not all-day, not repeating. Recurring meetings and delegated replies stay with the provider.
- 1 to 200 guests, never the person's own address. Title up to 255 characters. At most 3 reminders; on Microsoft 365, one.
- No fallback to a local reply.
- The **Attendees** field shows only in UniHub's own calendars, not in group calendars, and sends nothing.
- An AI connection sends no invitations while **May AI assistants send mail and invitations?** is on drafts only: [AI access: rules, sign-in and the reverse proxy](help:account-ai-access).

### When it fails

- "Choose a timed meeting, a connected work calendar and valid guest addresses.": a limit above, or an invalid address.
- "Choose your own Microsoft 365 or primary Google calendar.": another calendar of the account, or a calendar account without a linked mailbox.
- "Teams meetings are unavailable on this calendar.": send without **Add Microsoft Teams**.
- "Meeting submission unconfirmed. Check the organizer calendar before trying again.": the provider did not confirm. Refresh before a second try.
