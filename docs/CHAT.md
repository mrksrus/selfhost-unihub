# Chat

UniHub's Chat module holds chats between the people of one UniHub
installation, on the web, in the installed web app and in the Android app:
1:1 chats since 0.33.0, since 0.34.0 group chats, files, voice messages,
mentions, search and a retention rule, since 0.35.0 voice calls between
two people and since 0.36.0 group calls of up to 8. Every chat is
end-to-end encrypted, since 0.40.14 with post-quantum methods beside the
classical ones ([below](#the-change-to-post-quantum-encryption)).
This page is the contract: what is encrypted, what it protects and what it
does not, how devices, groups, files, history and calls work, and the routes
and tables behind it. The other pages link here.

## What the server sees

Messages and files are encrypted on the sender's device and opened on the
devices of the people in the chat. The server stores and passes on bytes it
cannot read. It never sees a message's text, a reply's quote, a file's name,
type or content, a picture's preview, a voice message or the history. A
notification carries no message text.

The server does see, and keeps:

- **who is in which chat**: who added whom, who manages a group chat, which
  organisation group (or everyone) a chat follows, and from which message on
  each person reads;
- **the name of a group chat.** It is plain text on the server, not
  encrypted, and it appears in notification titles;
- **when each message was sent, by whom and from which device**, and how
  long it is: the encrypted message is padded to 256 bytes, but its archive
  copies are not, so the server can tell a message's length in bytes;
- which message edits or deletes which (an edit and a deletion name the
  message they change);
- **who was mentioned in a message.** The device names them to the server so
  that it can notify them; the server keeps this in each person's queued
  notification until that is cleaned up;
- **files**: how many a message carries, each file's size, chat, uploader
  and upload time. The server is not told which file is a picture's preview
  or a voice message, but sizes and upload times hint at both, as at how
  long a recording is;
- each person's devices that take part in Chat, their read and delivered
  marks, and who has a UniHub page open (presence);
- **each person's notification choice per chat**, and that a notification
  was sent to a device, and when;
- each chat's retention time and the moment deleting under it starts, and
  how many archive copies each person has;
- **calls**: who called whom (in a group chat who started the call, was
  rung, joined and left), when, how long and how it ended, until the call
  ends the devices' network addresses, and for a call through UniHub when
  and how much encrypted sound passes ([Calls](#calls)).

## What the encryption protects

**It protects** chats and their files against anyone who reads the server's
database, a backup, its disks or its logs, a curious administrator included.
None of them can read a message or open a file, now or later, without a
device of someone in the chat or that person's chat passphrase.

**Against a quantum computer**, chats, their history, the approval of a new
device and calls are protected by two methods at once, one classical and one
post-quantum; breaking one is not enough. What stays classical in and
around UniHub, and why, is one table in
[SECURITY.md](../.github/SECURITY.md#what-is-encrypted-and-how-safe-it-is).

**That rests on the passphrase.** The key backup is in the database. Someone
with a copy of the database or a backup can try passphrases offline, as fast
as their hardware allows: 600,000 rounds slow each guess but do not limit how
many. A new passphrase has at least 12 characters and is refused while it is
rated weak (one kind of character below 16, or hardly any different ones).
That is a rough check, so choose a long one of several unrelated words. A weak
passphrase chosen before 0.49.0 still opens the chats; replace it under
Settings › Chat.

**It does not protect** against a server that someone has changed to attack
its users. Every UniHub client runs code the server hands it: the browser
and the installed web app load the page from the server, and the Android app
is a frame around the same page, also loaded from the server. A changed
server could serve a page that sends the text elsewhere, or list a device of
its own as one of a person's devices. UniHub does not verify devices between
people (no safety numbers, no "the key changed" warning), because a server
that can lie about devices can also change the code that would check them.
This holds for every client.

What follows from that:

- **The server's lists are trusted.** A person's chat devices and a group
  chat's people are the ones the server lists, and so is the encryption a
  new group uses: the server says whether every device of a chat is ready
  for the post-quantum suite, and a device does not check that against the
  other devices. When a device or a person
  joins a chat, the chat shows a line ("Blair added a device", "Blair joined
  the chat"), so one nobody added can at least be noticed.
- **A device holds keys.** A device that has opened the history keeps the
  history key. Someone who has a removed device and a copy of the database
  can read that person's history, not only what the device had stored.
  Remove a lost device at once (below) and rely on the phone's own lock and
  encryption; the [app lock](APP_LOCK.md) is a gate, not encryption, and the
  chat store on the device is not encrypted by it.
- **Nobody outside a chat reads it.** There is no recovery key for the
  organisation and no administrator view of a chat's messages or files.
- **Screenshots.** The Android app refuses screenshots while Chat is open.
  A browser cannot block them.

## MLS and the library

Chat uses **MLS** (Messaging Layer Security, RFC 9420), the IETF standard
for end-to-end encrypted messaging between groups of devices. Each device
has its own keys; the devices of a group share a secret that no one outside
the group can compute; every message is encrypted for exactly the devices in
the group.

UniHub uses [OpenMLS](https://github.com/openmls/openmls) 0.9.2 (MIT) and
pads every message to 256 bytes. A group has one of two cipher suites:

- `MLS_128_MLKEM768X25519_CHACHA20POLY1305_SHA384_MLDSA44` (code 0x0052,
  suite 82 in UniHub's tables) for a new group whose devices all have a
  post-quantum key package, since 0.40.14. Its key exchange is X-Wing, a
  hybrid of ML-KEM-768 and X25519: a group's secrets stay safe while either
  of the two holds. Its signatures are ML-DSA-44 alone, because OpenMLS has
  no suite with a hybrid signature; a break of ML-DSA would let one member
  of a group forge as another, not read anything.
- `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` (code 1, the one RFC 9420
  makes mandatory) for groups made before 0.40.14 and, for 30 days after the
  update, for a new group with a device that has only classical key packages
  ([below](#the-change-to-post-quantum-encryption)).

A device holds one identity per suite. The suite's code and X-Wing itself
come from drafts (the MLS post-quantum cipher suites, X-Wing draft 06). Only
UniHub devices talk to each other, so a later change of either means new
groups and one more sealing format, not a broken installation.

A small wrapper crate of UniHub's own (`crypto/chat-mls`, about 500 lines of
Rust with its tests) exposes the few calls Chat makes, and the three X-Wing
steps (make a key, seal to a public key, open) that history and calls use. It is built to WebAssembly and runs in a
worker of the page, off the screen's thread; the Android app runs the same
file in its WebView. There is no native
MLS code. OpenMLS lists the WebAssembly target as unsupported but builds it
on every change; UniHub's CI builds the module from pinned versions and
tests it in Chromium and in the Android WebView.

**What the audit covers.** OpenMLS had an independent security audit by
SRLabs, paid by the Sovereign Tech Agency (report of March 2026). It covered
the protocol crates `openmls`, `openmls_traits` and
`openmls_basic_credential`. It did not cover the cryptographic provider
UniHub uses (`openmls_rust_crypto`, built on the RustCrypto libraries and
`hpke-rs`), the storage UniHub uses (`openmls_memory_storage`), the
WebAssembly build, or anything UniHub wrote: the wrapper crate, the loader,
the device store, the sealing, file and key backup code, and the server's
rules. Nor did it cover the RustCrypto crates `ml-kem`, `ml-dsa` and
`x-wing` that the post-quantum suite and UniHub's sealing run on; UniHub
knows of no independent audit of those three. The hybrid key exchange means
a flaw in ML-KEM alone does not open a chat; the signatures have no such
second method. UniHub itself has had no independent audit.

UniHub's own cryptography uses the module's X-Wing and the browser's
WebCrypto, no new primitive:

- **Sealing** (archive copies, the history key handed to an approved
  device, the proof, and the old history key during the change), format 2:
  one X-Wing encapsulation to the receiver's public key (1,216 bytes), then
  HKDF-SHA-256 over the shared secret with what the seal is for in its
  info, then AES-256-GCM. A sealed value is the byte 2, the X-Wing
  ciphertext (1,120 bytes) and the AES ciphertext, so each is about 1.1 kB
  larger than what it holds. The server seals the proof's challenge the
  same way with Node's own cryptography. Format 1, the Web Push format of
  RFC 8291 to a P-256 key, is what was sealed before 0.40.14; it is still
  read, and never written.
- **Files** in the content coding of RFC 8188 (`aes128gcm`, the coding
  inside RFC 8291), in records of 64 kB, with a random 16-byte key per file
  ([Files](#files-and-voice-messages)).
- **The key backup**: the history key's secret (32 bytes of an X-Wing key;
  before 0.40.14 a P-256 private key) wrapped with AES-GCM under a key
  derived from the chat passphrase with PBKDF2-SHA-256, 600,000 rounds and a
  random salt. This part is symmetric: it is as strong as the passphrase,
  against a quantum computer too.

The module's memory, the stored MLS state and the stored history key hold
keys as bytes that the page's JavaScript could read; no function of the
module hands a group's private key to the page. Under the limit above this
changes nothing: code that could read the keys is code the server served.

## Devices

A **chat device** is one of the person's devices (a browser profile, an
installed web app or an Android app installation, as listed under Settings ›
Security and devices) that enrolled for Chat.

- **Enrolment is silent.** The first UniHub page that starts with Chat on
  makes the device's MLS keys of both suites and its key packages (one-time
  keys others use to add the device to a group): 25 of the post-quantum
  suite and 100 classical ones, and one last-resort package of each (handed
  out when the others are used up, and reused). A post-quantum package is
  about 8.7 kB, 25 times a classical one, hence 25. It sends the public
  parts, about 350 kB in all. Nothing is asked. The device tops its
  packages up at every start; the classical ones only while the server
  still keeps some (it deletes them 30 days after the update to 0.40.14). Its state lives in an IndexedDB database of the person
  (`unihub-chat:<user id>`), written one step at a time, each step in one
  transaction with the MLS state it changed: the device's worker stores the
  state together with the step's records, or neither. Several tabs share one
  device: one of them runs it, the others hand it what they send.
- **A new device waits.** A chat device is *waiting* or *joined*. Only a
  joined device takes part in chats: it is in the groups, gets chat hints and
  chat notifications, and makes its person online. A waiting device enrols
  as above (so joining later is instant), but every chat route answers it
  `403 CHAT_DEVICE_WAITING`, except reading and creating the account and
  "Start a new key", enrolling, its own device and key packages, and the
  three routes it joins by. Every new device waits, also before its person
  set Chat up. The rest of UniHub works.
  Settings › Security and devices marks it "Waiting for Chat"
  (`chat_waiting`).
- **How a device joins.** Three ways, nothing else:
  - The first passphrase (setting Chat up), or "Start a new key", chosen on
    it after it enrolled. When two devices of a person choose a first
    passphrase at once, one wins; the other is answered `409
    CHAT_ACCOUNT_EXISTS`, keeps waiting and joins with that passphrase.
  - **The proof.** The device asks for a challenge: a value the server seals
    to the person's history public key (format 2; for a person whose key is
    still P-256, format 1), bound to this chat device and the current key
    and good for five minutes; nothing is stored for it. Only a device that holds
    the history key opens it: one that unwrapped the key backup with the
    passphrase, or one whose store kept it for this same chat device. It
    sends the value back and joins. The server never sees the passphrase or
    the key.
  - **An approval.** The waiting device makes a one-time X-Wing key and asks
    with its public half; both devices show a code made from it: nine
    digits from a SHA-256 over the whole public half, shown in three groups
    of three. The person compares the two. The code is all that ties the
    key being approved to the device in front of the person, so its length
    is what stands between a server changed to attack and a key of its own
    that shows the same code within the ten minutes a request lives. The
    person's joined devices get the hint `chat.device` and a notification
    "Approve a new device?" (for ten minutes). "Approve" on one of them
    hands over the history key sealed (format 2) to the one-time key, and
    the device joins; it reads the sealed key once, and has the history without typing
    anything. "This was not me" drops the request; the device keeps
    waiting and can be signed out. A request lives ten minutes and can be
    made again. Only a joined device of the same person, signed in, can
    list and answer requests; an administrator cannot approve for anyone.
- **"Start a new key"** is refused (`409 CHAT_DEVICE_SIGNED_IN`, naming the
  devices) while another joined device of the person is signed in: that
  device holds the key, or must be signed out first. Otherwise the account
  password alone would join every chat. A new key is written to the
  security log (`chat.new_key`).
- **Devices from before 0.35.0** stayed joined when the upgrade ran (step
  33).
- **What it does not protect.** A waiting device can fetch the key backup
  (it must, to check the passphrase), so someone with the account password
  can still guess the passphrase offline: this rule is as strong as the
  passphrase against them. Someone who can write to the database can still
  add a device; the server's lists stay trusted.
- **Who can be written to.** Any active person with Chat on who has a
  joined device: a colleague can be written to once they have set Chat up.
  Until then a 1:1 chat says "<name> has not set up Chat yet."; someone who
  set it up but has no joined device now (they signed every device out)
  gets "<name> is not signed in to Chat on any device."; someone whose
  devices are all left out because none has opened UniHub since the update
  to 0.40.14 ([below](#the-change-to-post-quantum-encryption)) gets "<name>
  has not opened UniHub since Chat's encryption was strengthened."
- **A group never changes.** One MLS group holds the devices of the chat's
  people. When those devices change (a new browser, a removed phone, a
  person added or removed), the next device that sends makes a new group
  with the current devices and posts its one Welcome (the message that lets
  each device join; every device fetches the same one). The server makes it
  current only while the group the sender saw is still current; two devices
  making a group at once converge. No group is ever changed after it was
  made, so the server orders messages per conversation and nothing else.
- **What that costs in a large chat.** Post-quantum keys and signatures are
  large. Measured in Chromium by the project's tests for a group of 150
  devices (50 people with three devices each): making it took 673 ms,
  joining it 161 ms, and its Welcome was 958 kB (a classical group: 111 ms,
  33 ms and 54 kB). A Welcome grows with the devices: about 40 kB for two
  people with three devices each, about 330 kB for 50 devices, about 1.9 MB
  for 300, and every device of the group downloads it. The server takes a
  Welcome of at most 2 MiB, about 6.4 kB per device, so a post-quantum
  group holds about 320 devices at most ([limits](#limits-and-known-behaviours)).
  A phone is slower;
  that was not measured. A message is about 2.6 kB as ciphertext where it
  was 0.3 kB, most of it the signature. Every sign-in on a new browser
  and every sign-out changes a chat's devices, so in a chat of many people
  the first message after such a change makes a new group, perhaps several
  times a day. A device that was away joins every group it missed, in order,
  before it shows their messages; the chat says "Catching up on the messages
  since you were last here…" meanwhile. A Welcome is deleted once every
  device of its group has joined, or 30 days after a newer group replaced
  it; a device unused for 30 days is removed anyway (below).
- **A stale device list gets 409.** The server refuses a message with `409
  CHAT_GROUP_STALE` (with the current group's id) when its group is not the
  current one, or when the current group's devices are not exactly the
  valid devices of the chat's people. The client reads again, uses the
  current group if it is in it, otherwise makes a new one, and sends again
  from its outbox. So no message is encrypted for a device after it was
  removed, or for a person after they left.
- **Removing a device.** Signing a device out under Settings › Security and
  devices (yourself or an administrator), the hourly clean-up of devices
  unused for 30 days without a session, and an instance restore remove the
  device's record and with it its chat device. Its session ends at once, so
  the server serves it nothing more; the next message in each chat goes to
  a new group without it. The device list marks devices that hold chat keys
  "Chat", and the sign-out dialog says such a device also leaves the chats.
- **Signing out** removes the chat device and deletes the browser's chat
  store: messages, picture previews, keys and the history key. A session
  that ends any other way (it expired, or an administrator set a new
  password, which ends every session) deletes the store too. Changing one's
  own password ends every session of the person as well, so every device
  empties its store and only the chat passphrase brings the history back.
  The store goes when the page starts without a session, and again at every
  sign-in, the same person's included. Signing in again then starts Chat
  like a new device: it asks for the chat passphrase or an approval and
  loads the history from the archive. What the browser held and the archive
  does not is lost: messages in its outbox not yet sent, and messages it
  received but had not archived yet (normally archived in the sync that
  fetched them; until the person answers the passphrase prompt of the
  post-quantum upgrade below, none are). A device removed while it was away
  (above) deletes its store at its next Chat start and waits for the
  passphrase or an approval like a new device. Firefox before 126 cannot
  list a site's stores: there the stores of the person who signs out and of
  the person signing in are deleted, and one left by another person whose
  session ended can stay until the site's data is cleared.
- **A device that was not in a group** (new, or away while the group was
  made) cannot read that group's messages through MLS. It reads them from
  the archive with the history key, from the passphrase or an approval
  (below).

## The change to post-quantum encryption

0.40.14 moves everything in Chat that rested on P-256, X25519 or Ed25519
alone to the methods above. The update itself changes no stored message or
key: the server has no key to do that with. Each person's devices do it.

- **Each person enters their chat passphrase.** A person's history key
  is replaced by an X-Wing key, and a new key needs a new key backup, which
  only the passphrase can wrap. So the first time a person opens Chat after
  the update, on whichever device that is, Chat asks: "Chat's encryption is
  being strengthened. Enter your chat passphrase to finish." There is no
  "Not now" on this prompt, and until it is answered on one of the person's
  devices none of them sends a message or uploads an archive copy; what
  they write waits on the device and goes out afterwards, in order. What
  others write still arrives and shows once the prompt is answered.
- **Any device will do, and any other continues.** The device that gets the
  passphrase makes the new key, wraps it, seals the old private key to the
  new key and posts all of it in one request (`POST
  /api/chat/account/upgrade`), which the server takes or refuses as a
  whole. The person's other devices then drop the old key and offer "Enter
  your chat passphrase" with "Not now", as a device without the history
  always did; they send and receive without it. Only the passphrase gives
  such a device the new key: an approval is for a device that is not in
  Chat yet. Until it is typed there, that device cannot load the history,
  approve a new device or offer "I forgot it", so the advice is to enter it
  on every device one keeps. No device is "the first":
  a lost, closed or replaced device cuts nobody off, because any device
  with the passphrase gets the new key from the key backup and the old one
  from the server, and a new device joins as before.
- **A forgotten passphrase.** On a device that holds the history, "I forgot
  it" sets a new passphrase with the account password, which makes the new
  key as well. When no device holds the history, "Start a new key" is what
  it always was ([below](#history-and-the-passphrase)).
- **The earlier messages are sealed again.** A device that holds the new key
  lists the person's archive copies in the old format, 200 at a time, opens
  each with the old key, seals it to the new one and uploads it; the server
  swaps each row in one statement, so a copy is never missing, and no copy
  is ever deleted by this. The chat list says "Securing your earlier
  messages…" meanwhile, without a count: the server gives no total. The
  work left is the server's rows, not a device's memory, so it goes on
  after a closed page, a lost connection or on another device. A copy the
  old key cannot open is marked and kept. When no old copy is left, the
  server deletes the old key.
- **30 days for devices that have not opened UniHub.** A group has one
  suite, and a post-quantum group needs a post-quantum key package from
  every device in it, which a device makes when it next opens UniHub (in
  any tab, or in the Android app; the app needs no update, since the page
  is the server's). For 30 days after the update, a chat with a device that
  has not opened UniHub since keeps the classical suite for new messages; a
  chat whose devices all have switches at its next message. After the 30
  days no classical group is made again: a device that still has not opened
  UniHub is left out of its chats until it does, like a device that is not
  signed in to Chat, and the Welcomes of the classical groups are deleted.
- **What someone who stays away longer loses.** A person none of whose
  devices opens UniHub within the 30 days cannot read the chat messages
  sent to them between the end of the 30 days and their return: no device
  of theirs was in those groups, so nothing was archived for them either.
  Of the 30 days they also lose the messages of every chat that made a new
  group meanwhile (someone in it added or removed a device), because that
  group's Welcome is deleted with the others before their device fetched
  it. What their devices had already received stays, and they are in every
  chat again from the first message after they open UniHub.
- **A page from before the update** (a tab left open) cannot send in a chat
  that can be post-quantum and cannot store an archive copy for a person
  who has changed: the server answers `409 CHAT_RELOAD` and the app's
  update notice does the rest. Once its person has finished on another
  device, such a page cannot seal to the new key at all: a message sent
  from it fails with the browser's own error text in place of that answer,
  stays on the device and can be sent again once the page is reloaded;
  nothing is lost. In a group call such a page hears nothing and is not
  heard, and nobody is told to reload: only a call between two people ends
  with "<name> needs to reload UniHub before you can call."
- **People who never enter the passphrase** (deactivated, or away for
  months) keep their history in the old format; nothing deletes it. Server
  settings › Chat encryption lists the active people who have not finished
  with the number of their copies, the copies left in all, the chats whose
  current group is classical and the end of the 30 days; it shows names and
  numbers, never content (`GET /api/admin/chat/encryption`).
- **Backups from before** still hold what they held
  ([Data recovery](DATA_RECOVERY.md#chat-history-in-instance-backups-from-before-04014)).

## History and the passphrase

MLS deletes old keys on purpose, so a new device cannot open old
ciphertext. Chat's history is a personal archive instead: each device seals
every message it sends or reads to its person's **history key** (an X-Wing
key) and uploads that copy. The server stores one copy per person and message, so a message
in a chat of 50 people is stored once as the MLS message and up to 50 times as
archive copies, each sealed to one person and about 1.5 kB larger as stored
than before 0.40.14. A copy holds the message's file keys too, so the
history also opens the files that are still on the server. A new device's
first load of a long history takes minutes rather than seconds (measured on
a slow, busy machine: about 3 minutes for 20,000 copies); it shows how far
it is and starts again after a break.

The history key's public half is on the server, so any device of the person
can seal to it. Its private half is on the server only in the **key
backup**, wrapped by the **chat passphrase**, and on every device where the
passphrase was chosen or entered. The passphrase never leaves the devices.

- **Choosing it.** Chat asks for a passphrase the first time it is opened,
  and cannot be used before: at least 12 characters (counted after Unicode
  normalisation), typed twice, with a hint at its strength. A weak one is
  accepted too, and can be guessed by someone who holds a copy of the
  database (above). It should not be the sign-in password, because the
  server sees that one at every sign-in; the screen says so and does not
  check it.
- **A new device** reads new messages at once, with nothing typed: the next
  message's sender includes it. "Enter your chat passphrase" brings the
  earlier messages; the chat list says how far they are. A wrong passphrase
  stays on the prompt with the reason. "Not now" opens the chats without
  the earlier messages, and the list keeps a line to enter it later. If the
  connection breaks while the earlier messages are fetched, the device
  fetches the rest at its next sync.
- **A new passphrase** is set under Settings › Chat on a device that holds
  the history, with the account password. The old passphrase is not needed,
  so a forgotten one loses nothing while one device still holds the history.
- **"Start a new key"**, for when the passphrase is forgotten and no device
  holds the history any more, asks for the account password and a new
  passphrase. The server starts it only while no other chat device of the
  person is signed in. Before it starts it says what is lost: the server
  drops every archive copy sealed to the old key, and the device that starts
  the new key seals what it holds again under it. Only the earlier
  messages on that device are kept (a device let in later with the new
  passphrase reads them too): the person's other devices delete their chat
  store when they next start without a session or sign in, so what they held
  is gone. Messages that device does not hold cannot be read again, by
  anyone. The other people keep their messages.
- **Nobody else can read or restore a chat.** There is no recovery key for
  the organisation and no administrator path to a person's messages or
  history. Without the passphrase and without another signed-in device, a
  lost device means lost history. Someone who can sign in as the person
  (an administrator can set a new password) and starts a new key reads
  what is written to the person from then on, not what was written before:
  the server starts a new key only while no other chat device of the
  person is signed in, and each of those deletes its store before it can
  sign in again. The person sees it: they were signed out, and the
  security log records the new password and the new key.
- **Archive copies are not signed.** A device checks that a copy's message
  and chat ids match the entry it is stored under, and drops it otherwise.
  Someone who can write to the database could still store a made-up copy for
  a message, because anyone with the public history key can seal to it.

## Group chats

A group chat has a name (1 to 80 characters, need not be unique, plain text
on the server) and at most **100 people**. "New group" in the chat list
starts one.

- **Chosen people.** Whoever starts it manages it. A member adds the people
  who share an organisation group with them, or anyone in the organisation
  while the administrator's rule `chat.reach` allows it for them; an
  administrator adds anyone. Each person added must be active and have Chat
  on. A 1:1 chat stays open between any two people.
- **Following a group.** A chat can follow one organisation group: made by
  one of that group's managers (also from Your groups › the group › "New
  group chat") or by an administrator. Only an administrator makes one that
  follows everyone. Its people are the group's people, so it changes with
  the group, and nobody adds, removes or leaves by hand. An administrator
  who makes one for a group they are not in does not see it.
- **The limit of 100** is checked when a chat is made and when people are
  added. A followed group that grows past 100 later keeps its chat.
- **Managers.** In a chat of chosen people the managers rename it, add
  people and remove them. In a followed chat the group's managers and the
  administrators who are in it manage it: they rename it, or stop
  following, after which it is a chat of the people it has at that moment,
  managed by whoever stopped it. Deleting the organisation group does the
  same, and leaves the chat without a manager of its own: its
  longest-standing active member then manages it. A chat of chosen
  people whose managers are all
  gone or deactivated is managed by its longest-standing active member (of
  people added at the same moment, the one with the lowest id). There is no
  "make manager".
- **Leaving.** Anyone leaves a chat of chosen people, a manager too. Nobody
  leaves a followed chat; its people change with the group. A chat cannot
  be deleted for everyone: the hourly job removes a chat nobody is in any
  more ([Retention](#retention)).
- **Joining.** Someone added sees the chat at once, empty: "You were added
  by Alex. Messages appear from now on." They read from the first group
  that holds their devices, never older messages or files: the server sets
  their place (`joined_seq`) when that group is made and serves nothing
  before it. Someone removed and added again counts as new. The chat shows
  "<name> joined the chat".
- **Removal and leaving.** A person removed, or who left, is refused on
  every route of the chat at once, and the next message goes to a new group
  without their devices. Their marks and their archive copies of the chat
  are deleted on the server: at once when a manager removes them or they
  leave, and when the next group is made for someone who left the
  organisation group a chat follows. Their devices drop the chat, its messages and its
  outbox at their next sync. A device that never syncs again keeps what it
  has; the remove dialog says "They keep nothing in UniHub. A copy they made
  elsewhere cannot be taken back." The chat shows "<name> left the chat"
  (also for a removal: a device cannot tell them apart).
- **People without a device.** Someone who has not set up Chat yet, is not
  signed in to Chat on any device, or is deactivated has no device in the
  chat. They do not block
  it: the people panel lists them with the reason, and they read from the
  first group that holds a device of theirs. What was written before stays
  unreadable for them: end-to-end encryption gives them no key for it,
  although they were in the chat on paper. Someone for whom Chat is off
  stays in its groups with the devices they had and is listed with "Chat is
  off for <name>"; they get no notifications and read the chat when Chat is
  on again.
- **Receipts and presence.** A group message shows "Read by 3 of 7", which
  opens the names, counting only the other people who share read receipts
  (both the reader and the sender have them on). The people panel shows the
  online dots under the same rules as a 1:1 chat.

## Messages

- **Text and files.** Text up to 8,000 characters, plain with line breaks;
  web and email addresses show as links; an email address opens like any
  [email link](PWA.md#email-links). A message can carry up to ten files (below),
  or be files alone. One 1:1 chat per pair of people: starting it again
  opens the same one. A 1:1 chat is started with **Message** on a
  colleague's entry in Contacts › Company, or on one of your contacts whose
  address is a colleague's.
- **Replies** quote the message they answer. The reference is inside the
  encrypted message.
- **Edits.** Only your own messages, at any time, marked "edited". An edit
  is a new message that names the one it replaces; the earlier text stays
  stored, encrypted, until the message is deleted. An edit changes no files
  and mentions nobody, and sends no notification.
- **Deleting** is for the sender only and removes the message for everyone
  in the chat. It is final: there is no bin. The message and its edits lose
  their ciphertext, their files, their archive copies and any notification
  not yet sent, and a deletion entry tells every device, which shows
  "Message deleted". While the administrator forbids deleting for good
  (`bin.delete`), Delete is greyed out with the reason and the server
  refuses it (`403 POLICY_FORBIDS`); the ciphertext and the files then stay,
  and reading them still needs a device or the passphrase of someone in the
  chat. Nobody, an administrator or a chat's manager included, can delete
  or read someone else's message. A message that was not sent can be
  discarded from its menu.
- **Mentions.** In a group chat, "@" offers the chat's active people. A
  mention is the "@Name" in the text, so a name typed by hand counts as
  well; the device names the people mentioned (at most 20) to the server
  for the notification. A mention is highlighted, the reader's own more
  strongly, and the chat shows "@" in the list while it is unread. A mail
  address mentions nobody. There is no "@everyone".
- **Unreadable messages** (damaged, changed, or one the encryption module
  stopped on) show "This message could not be read." and cost only
  themselves; the chat goes on.
- **Offline.** The Chat page reads the device's own store, so it opens
  without a connection. The store also keeps the chat list as the server
  last gave it, so a start shows the chats at once; it goes with the store.
  What you write waits in an outbox and goes out in order once online: a message's files are uploaded first, and the message
  is posted when every upload is done. A refused message shows "Not sent"
  with Try again.
- **A person who cannot be written to** (deactivated, deleted, Chat off for
  them, or no chat device yet) keeps a 1:1 chat readable, with the reason in
  place of the composer.

## Files and voice messages

- **Encrypted on the device.** The page encrypts each file with a random
  key in the standard content coding RFC 8188 (`aes128gcm`, 64 kB records),
  so a file cut off, reordered or missing a record is refused. The key
  travels inside the encrypted message, with the file's name, type and
  size. A picture the browser can draw (JPEG, PNG, WebP, or a GIF's first
  frame) gets a small preview, at most 320 px, as a second encrypted file
  with its own key.
- **Uploads.** One request per file, at most 101 MiB of ciphertext. The
  server checks the sender's limit, `chat.attachment_max_mb` (10, 25, 50 or
  100 MB; 50 unless the administrator changed it), against the encrypted
  file, which is a little larger than the original, and refuses a larger one
  with "Files in a chat can be at most 50 MB." The app itself refuses a file
  above 100 MB. A message carries at most ten files; their previews come on
  top. The upload shows its progress in the tab that sends it, and Cancel
  takes the message back. An upload no message names is deleted after a
  day, so the app uploads a file again, under a new id, when its message
  is still waiting 12 hours after the upload.
- **Waiting to be sent.** Files attached to a message that is not sent yet
  stay with their chat while UniHub is open, also while another chat or
  page is shown; a reload or signing out drops them. A recording that ends
  while a message is edited waits among them until the edit is done.
- **Fetched when opened.** Pictures show their preview; nothing else is
  downloaded until it is tapped. The page fetches the ciphertext with its
  own session and decrypts it in the page. Files are not kept on the device,
  only the previews: a file is fetched again whenever it is opened. The
  server serves a file to someone in the chat who reads its message (not to
  someone who joined after it), and to its uploader before it is sent.
- **What a received file's type means.** A file's name and type are chosen
  by its sender, so UniHub never trusts them to draw a file. It shows only
  JPEG, PNG, WebP and GIF pictures (the preview in the chat, the picture in
  a viewer), PDFs through its own reader (the one Mail uses, drawn on a
  canvas) and voice
  messages through the browser's audio player under a type from a fixed
  list. Everything else, an SVG or HTML file included, is only saved, never
  opened in the page. A saved file is whatever the sender sent: treat it as
  you would an email attachment. In the Android app, Save puts the file in
  Downloads, and Open with and Share hand it to another app
  ([below](#the-android-app)).
- **Voice messages.** The microphone beside the field records with the
  browser's own recorder, up to 10 minutes; the recording then stops by
  itself and waits among the files to send. The browser asks for the
  microphone the first time, and the Android app through Android's prompt,
  as for recordings. The recording's type depends on the browser that
  records it: Opus in WebM where the browser offers it, otherwise AAC in
  MP4. The other person sees its length and plays it with a tap, which
  fetches it; a browser that cannot play the type says so and offers Save.
  The project's tests record and play voice messages in Chromium; whether
  another browser records or plays them depends on that browser.
- **Deleting.** A file goes with its message. Retention deletes the files of
  the messages it deletes. A file stays when its uploader is deleted
  ([People who leave](#people-who-leave)). Rows go first and files after,
  through the file removal gate ([Data recovery](DATA_RECOVERY.md)).
- **Storage.** Admin › Server settings › Storage counts each file toward its uploader under
  "Chat files"; a deleted person's files count as "former colleagues".
  There is no quota.
- **A reverse proxy** in front of UniHub must let 101 MB bodies through on
  the upload route ([Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address)).

## Search

"Search chats and messages" above the chat list finds chats by name and
messages by their text and file names, the newest first, and opens a chat
at the message found. It looks only through what this device holds: the
server cannot read the chats, so it cannot search them. A new device finds
the messages it received since it enrolled; once the chat passphrase is
entered it finds the earlier ones too. It never finds what retention
deleted on this device.

## Retention

An administrator can have chat messages deleted after a time: the policy
`chat.retention_days` (kept, the default, or 365, 180, 90 or 30 days), for
everyone and per organisation group on Admin › Policies
([policies](AUTH_ADMIN_SETTINGS.md#data-safety-policies)). Shorter is
stricter, so a group's rule holds for its members when it is shorter.
Settings › Chat tells each person how long their messages are kept.

- **One time per chat.** A message is one row for all its readers, so a chat
  follows the shortest time among its active people (someone with Chat off
  counts; a deactivated person does not). A message's age counts
  from when it was sent; an edit does not renew it.
- **Deleting starts 24 hours later.** Whenever a chat's time gets shorter,
  deleting under the new time starts 24 hours later: after a rule is saved,
  after someone under a shorter rule joins an organisation group, and when
  someone under a shorter rule is added to a chat (counted from the hourly
  pass that first sees it, so up to an hour later). A longer time, or
  "Never", holds at once. "Never" ends a wait and deletes nothing; a longer
  time set during a wait keeps the wait's date and then deletes only what is
  older than the longer time.
- **The warnings.** Before a shorter rule is saved, the Policies page shows
  how many messages and files are older than it, in how many chats; saving
  needs the typed word DELETE and the administrator's password. Everyone the
  rule reaches gets the rules notice. While the 24 hours run, each affected
  chat says under its header "From 19 November at 14:00, messages older
  than 30 days are deleted here" (afterwards "Messages older than 30 days
  are deleted here"), and the Policies page shows the change that waits;
  right after the save it offers "Undo", which saves the earlier value
  again. Adding someone under a shorter rule to a chat says so in the add
  dialog before it is confirmed. The change is written to the security log,
  as every policy change is.
- **Only the owner skips the wait**, with "Apply now…" and their password
  (`admin.chat_retention_applied` in the security log). Deleting then
  happens at the next hourly pass, within the hour.
- **What goes.** Every hour, in each chat whose moment has passed, the
  messages older than its time, with their edits, deletion entries, archive
  copies, files and queued notifications. It deletes even while people may
  not delete for good (`bin.delete`): retention is the administrator's way
  to delete chat messages.
- **Devices** delete their own copies older than the chat's time at each
  sync once the chat's moment has passed. A device that is switched off
  keeps them until it is next opened.
- **Backups.** An instance backup made earlier still holds the deleted
  messages and files, as ciphertext, for as long as the backup is kept.
- **The same hourly job** clears the Welcome of a group replaced 30 days
  ago, once the 30 days after the update to 0.40.14 are over the Welcome of
  every classical group and the classical key packages, deletes uploads
  never sent, and deletes a chat nobody is in any more
  (not one that follows a group) with everything it holds; while the rule
  for everyone forbids deleting for good, such a chat stays until retention
  has emptied it.

## People who leave

- **Deactivated.** Their devices stop counting, so the next group of each
  chat leaves them out. They stay in their chats on paper, are left out of
  each chat's retention, and come back when activated. They cannot read
  what was written while they were away.
- **Deleted.** Their grants, marks, chat devices, chat account and archive
  go with them. Their messages stay for the others, with the sender
  emptied; their files stay, with the uploader emptied. Nothing is asked of
  the administrator at deactivation or deletion.
- **Shown.** Every message carries its sender's name inside the
  encryption. A message whose sender is deactivated or deleted shows that
  name with "former colleague". A 1:1 chat with such a person is read-only,
  with the reason in place of the composer; a deleted person's 1:1 chats
  show them as "Deleted person". Open pages hear of a deactivation, an
  activation and a deletion at once. In a group chat a device asks the server
  about someone who wrote there and is no member any more: whoever only left
  the chat gets no mark.

## Presence and read receipts

- **Presence** is "has a UniHub page open": a person counts as online while
  a page of theirs on a device in Chat (not one waiting to join) holds the
  live update stream. The Android app's
  background notification connection does not count. It is shown as a dot,
  only between people who share a chat, and only while both have it on. A
  change goes out at most once in ten seconds per person.
- **Delivery state** under your own messages: "Sent" once the server took
  it, "Delivered" once a device of another person fetched it, "Read" once
  they opened the chat while the page was visible; in a group chat, "Read
  by N of M" ([Group chats](#group-chats)).
- **Read receipts.** "Read" shows only while both people have read receipts
  on. Opening a chat always stores the read mark, because it also clears the
  unread count on the reader's other devices. With receipts off for either
  person, the other person is told nothing about the reading itself: they
  see "Delivered" at most, and reading moves the delivered mark only if no
  device of the reader had fetched the message yet. The server knows when
  someone read a chat either way.
- **Settings › Chat** has the two switches ("Show when I have UniHub open",
  "Read receipts"); with either off you do not see the other person's
  either. An administrator can lock each on or off for everyone or a group
  (`chat.presence`, `chat.read_receipts`;
  [policies](AUTH_ADMIN_SETTINGS.md#data-safety-policies)). Neither value is
  stricter, so a group's lock holds for a person only when all their groups
  agree; otherwise the value for everyone holds.

## Notifications

A chat message sends one notification (kind `chat`) to each other person in
the chat, never to the sender and never for an edit. Its detail is the
person's "What a notification shows" under Settings › Chat, floored by the
administrator's `notifications.detail`:

| Detail | Title | Text |
| --- | --- | --- |
| Sender (`sender`, and `full`, which shows the same) | The sender's name; in a group chat "Alex in Launch", or "Alex mentioned you in Launch" | "New message" |
| Nothing (`none`) | "New message" | none |

- **Never the message's text.** The server cannot read a message, so it can
  name the sender and a group chat at most. Until 0.40.14 the sender's
  device sealed the first 160 characters for each device of the other
  people, to a P-256 key; that was the one chat text outside MLS, and it is
  gone: a device seals none, the server stores and sends none (also not
  those an earlier version queued), and no app or browser opens one.
  Settings › Chat offers "Who it is from" and "Nothing"; an account whose
  stored choice is `full` keeps it and gets what `sender` gets.
- **Each person chooses per chat** from the bell in the chat's header: all
  messages, mentions only (group chats) or nothing. The server leaves the
  notification out accordingly; the unread count is not affected.
- **Not the app lock.** The app lock does not change a notification: the
  detail decides. A device short of a lock the administrator requires on
  Chat, or a person whose time to set up required two-factor sign-in has
  ended, gets the `none` text.
- **One per chat.** Each chat has one notification, replaced (and sounding
  again) by its newest message; tapping it opens the chat (`/chat?c=<id>`).
  A message read or deleted before its notification went out is not sent.
  A chat notification expires after a day; the queued notification is
  cleaned up about a month later, or at once when the message is deleted. A
  message posted triggers a delivery pass at once.

- **In the iPhone app** the page shows these notifications itself, only
  while UniHub is open ([iPhone app](IOS.md#notifications)). While the whole
  app is locked it shows no chat notification; the messages stay unread, and
  those younger than five minutes are announced after the unlock. Calls
  still ring.

Delivery details are in [PWA](PWA.md#enable-notifications),
[Android app](ANDROID.md#notifications) and [iPhone app](IOS.md#notifications).

## The Android app

- **Screenshots are blocked while Chat is open**: the app's window is secure
  as soon as the page moves to `/chat`, for everyone, with no setting (a frame
  drawn in the moment of moving there from another page may still be
  captured). Android
  then refuses screenshots and screen recording and shows the app blank in
  recent apps. Leaving Chat releases it, unless the administrator forbids
  screenshots in the whole app. A notification in the shade is not part of
  the window.
- **Notifications** show who a message is from and "New message", never its
  text, in a channel of their own, "Chat messages".
- **Chat in the app lock.** Chat is one of the modules the app lock covers.
- **Files.** The page decrypts a chat file and hands it to the app, which
  saves it to Downloads or gives Android's Open with or Share sheet a copy;
  nothing outside the page fetches it. The app you pick can read that one
  copy, under the name and type its sender chose; the copy is deleted after
  six hours and at sign-out, and an app package is never offered to
  Android's installer ([Android app](ANDROID.md#files-for-other-apps)). An
  app from before 0.34 has Save only.
- **An app from before 0.33** keeps working with Chat (the page is the
  server's) but does not block screenshots in Chat and cannot lock Chat: it locks the other modules, and
  Settings and the lock prompt say "Update the UniHub app to lock Chat."
  Where the administrator requires a lock on Chat, such an app falls short
  of the requirement and the server refuses it what it refuses any device
  short of the lock ([App lock](APP_LOCK.md#required-by-the-administrator)).

## Backups

- **Not in an export.** Chats are in no [export](DATA_EXPORT.md): the server
  cannot write a copy that opens outside UniHub, and a chat names other
  people. Settings › Delete data has no Chat entry.
- **Instance backup and restore.** The instance backup carries every chat
  table as stored, and the chat files (its file root `chat`): ciphertext
  stays ciphertext, and the history key stays wrapped by each person's
  passphrase. A restore deletes every device, so every device empties its
  chat store, enrols again with the passphrase or an approval, and the next
  message makes new groups. Messages up to the backup come back from the
  archive with the passphrase; messages newer than the backup are lost,
  also on the devices that held them
  ([Data recovery](DATA_RECOVERY.md#after-an-instance-restore)).
  A backup keeps what retention deleted after it was made, and one made
  before a person's history was sealed again keeps their copies in the old
  format ([Data recovery](DATA_RECOVERY.md#chat-history-in-instance-backups-from-before-04014)).

## Calls

Voice calls between the two people of a direct chat, and the call of a
group chat with up to 8 people in it at once, encrypted on the devices.
Calls belong to Chat: no module of their own, the app lock area and the
module gate are `chat`, and a device that has not joined Chat is refused
every call route and hears nothing of a call.

**How a call connects.** A call between two people, once answered, goes one
of two ways, the first preferred, and changes way while it goes on:

1. **Directly**, from device to device: the same network, an office, a
   VPN, or public addresses on both sides. Every sound frame is encrypted
   by UniHub with the call's own keys and then travels inside WebRTC's
   connection (DTLS-SRTP). The devices offer only their own addresses;
   UniHub hands out no STUN or relay server.
2. **Through UniHub**, while the direct connection is not connected: each
   end opens a WebSocket to `GET /api/chat/calls/:id/media` through the
   reverse proxy, and the server passes the devices' encrypted frames from
   one end to the other. The call's screen says "Through UniHub" under the
   time.

Both ends open their socket as soon as the call is answered and keep it for
the whole call, but send through it only while their direct connection is
not carrying the call; when it does, the sound moves to it, and back to
UniHub when it stops. The direct connection carries the call only while
both ends open each other's frames, not merely while it is connected: each
frame says whether its sender opens the other end's, so both ends decide
alike, and a call whose direct keys do not match goes through UniHub
instead of being silent. The call is active while either way carries
sound (frames from UniHub within the last two seconds), says
"Reconnecting…" while neither does, and fails after 30 seconds of neither.
A browser without WebCodecs audio (Firefox on Android, Safari before 26)
cannot go through UniHub and tells the other end so at the answer; neither
end then tries it, and the call connects directly only. A browser that
cannot encrypt the frames of a direct connection (no `RTCRtpScriptTransform`
and no `createEncodedStreams`) offers no direct connection, and its calls go
through UniHub (the Android app's WebView has `createEncodedStreams`); one
that can do neither cannot call and says "This browser
cannot make calls." with Call greyed out. Calls work between devices that
have loaded 0.40.14 or later: a tab left open since before the update sends
a call key of the earlier kind, and the updated end then ends the call at
once and says "<name> needs to reload UniHub before you can call."; the call
works once that tab is reloaded.

A group chat's call always goes through UniHub; there is no direct
connection. Each device opens its socket when it joins, also while others
are still rung, and sends one stream, which the server passes to every
other device in the call. The call is active on a device while its socket
is open, says "Reconnecting…" while it is not, and fails there after 30
seconds without it. A browser without WebCodecs audio cannot take part in a
group call.

**The keys of a call between two people.** At the answer each end makes an
X-Wing key for this call only and sends its public half (1,216 bytes) to
the other end as a call signal (`key`), with whether it can carry sound
through UniHub and whether it encrypts direct frames. X-Wing is not
symmetric: the caller encapsulates to the callee's half and sends the
ciphertext as one more signal (`kem`). A `key` or `kem` that could not be
sent is sent once more three seconds later; of two that arrive, the first
counts. Both derive, with HKDF-SHA-256 over
the shared secret, the call's id, the two public halves and the ciphertext,
one AES-128-GCM key and nonce prefix for each direction of each way: two
for the way through UniHub and two for the direct one. The X-Wing secret is
bytes in the page's memory between the two signals. The page overwrites its
own copy once the keys are agreed; the module that did the arithmetic does
not clear its memory. The AES keys are WebCrypto keys that cannot leave the
browser. Before 0.40.14 the whole agreement was P-256 inside WebCrypto and
no secret was ever readable by the page: this short moment is the price of
doing the agreement in the module, and under the limit of code served by
the server it changes nothing.

**The frames.** Through UniHub, a frame is a 7-byte header in clear
(version, sender, key, a sequence number), authenticated as additional
data, then the encrypted Opus packet (24 kbit/s, 20 ms, mono). On the
direct connection, a frame is a 4-byte counter in clear, authenticated the
same way, then the encryption of one flag byte and the Opus frame; a worker
of the page transforms each frame on its way into and out of WebRTC. On
either way a receiver drops a frame that does not open, one it has already
had and one more than 50 behind the newest. WebRTC's own encryption stays around
the direct frames as an outer layer; whether a browser's DTLS uses a
post-quantum key exchange cannot be told or set from a page, which is why
UniHub's layer is inside it. The server never holds a private half,
so it cannot compute the key, and it keeps no frame; but the two public
halves reach the other end through the server, as a direct call's media
fingerprints do, and nothing checks them between the two people. The same
limit as for messages applies: a server changed to attack its users could
hand each end a key of its own and listen
([What the encryption protects](#what-the-encryption-protects)).

**The keys of a group call.** Each device, when it joins, makes an X-Wing
key and a random sending key (AES-128-GCM with a 4-byte nonce prefix) for
this join only; a device that joins again makes new ones. It posts its
public half as a signal (`hello`). For each other device in the call it
encapsulates to that device's half, derives a key bound to the call, both
halves and the ciphertext, seals its sending key under it, and posts the
sealed keys as one signal (`keys`, about 11,200 characters for seven
others, under the limit of 16,384); a device already in the call does the
same for a newcomer once it reads the hello. A device keeps its X-Wing
secret in the page's memory for as long as it is in the call, since later
joiners send it keys. Signals stay until the call ends, so a device that
joins later reads everyone's hello. The frames are those of a call between
two people, their sender byte the number the server gave the member at the
join (0 to 7); a receiver picks the key by that number, keeps a replay
window per sender and mixes everyone's sound into one playback. Frames that
arrive before their key are dropped: a moment of silence at a join. Nobody
makes new keys when someone leaves: the server closes the leaver's socket,
so no more of the call's sound reaches them. Mute sends silence at the same
rate. Whether a device is muted travels inside the encryption, as one small
frame every two seconds from the join, the same from every member muted or
not, so the server cannot see who muted or when; the others see it within
about two seconds. A call between two people sends none. Who is speaking is
measured on each device from the sound it decodes and never leaves it.

**What the server sees.** Who calls whom and when, which devices ring and
which one answered, how long the call lasts and how it ended, and, until the
call ends, the connection data the two devices exchange (network
addresses and the fingerprints of the media keys). Those signals are rows
the other device fetches, are logged nowhere and are deleted when the call
ends. The call's line in the chat stays until retention removes it. Through
UniHub, the server sees each end's socket, as any request, and when and how
many frames of what size pass each way, with their clear headers; it logs
none of it. The two people see each other's network address. Of a group
call it sees who started it in which chat, who was rung, who joined,
declined, missed it and left and when, every device's network address, and
how many bytes each sends; every device sends at a constant rate, so it
does not see who speaks or who is muted.

**Limits through UniHub.** Per end: one socket per device (a second one
replaces the first), messages of at most 1,024 bytes, at most 60 a second
in bursts of 120 (more are dropped). A receiver that does not keep up loses
frames while more than 8 KiB for each other end wait for it and is closed
after 15 seconds of that; an end that sends nothing for 60 seconds is
closed. In a group call a message whose sender byte is not the member's own
number is dropped; it is the only byte the server reads. Every 25 seconds
the server pings each socket and checks the session and that the device is
still an end of the call; signing out, a revoked session and a deactivated
person close it at once, a member who leaves has their socket closed at
once, and the call's end closes all. Per server: 200 sockets and 400
forwarded streams at once, a call of n ends counting n × (n − 1): 100 calls
between two people, or 7 full group calls; a socket asked for beyond that
is refused (a reconnect of an end already there is not). The sockets live
in the one API process, like the live update stream.

**When it fails.** A call that ends without connecting says why where it
is known: "The call could not go through UniHub: the reverse proxy in front
of it does not pass WebSockets. An administrator can switch on WebSocket
support there."; "This browser cannot carry calls between networks. Call
from the UniHub app or another browser."; "<name> is on a browser that
cannot carry calls between networks." ("The other person" while Chat is
locked); "UniHub is carrying too many calls right now. Try again in a few
minutes." Otherwise the caller of a call that failed before it was
answered reads "The call did not connect on <name>'s device." (that device
says why); an answered call that
never connected says "Could not connect. Check the connection and try
again.", and one that was connected and broke for good "The connection was
lost and did not come back." A page tells the reverse proxy's refusal from
a socket that failed to open by one plain GET of the same address: only
UniHub answers it `426 CHAT_CALL_MEDIA_UPGRADE`.

**The flow.** The calling device starts the call (`POST /api/chat/calls`,
naming the person or the direct chat) and posts its offer as the first
signal. Every joined device of the callee rings for 45 seconds: open pages
by the hint `chat.call`, Android apps that can ring by a notification of
kind `call` over their own connection, sent at once. The first device to
answer takes the call (one conditional update); the others stop ringing.
The two ends exchange signals (`POST …/signals`, then `GET …/signals?after=`
after each hint) and send a sign of life every 30 seconds. Either ends the
call; the server deletes the signals, writes the call's entry in the chat
and tells both people. One call per person at a time, of either kind: a
second caller is answered busy and the callee gets a missed call; someone
rung for or in a group call is busy too. Two people calling each other at
once end in one call: the second start answers with the first call, to be
answered.

**Group calls.** Anyone a group chat reaches starts its call with "Call"
(`POST /api/chat/calls` naming the chat), from a joined device, while the
policy `chat.calls` allows calls for them and they are on no other call;
they are in it at once. Who is rung depends on the chat's people when it
starts:

- **Up to 8 people:** every other person who can take a call (active, Chat
  on, a joined device, calls allowed for them) and is not busy is rung for
  45 seconds, as in a call between two people, and its title is
  "<starter> in <chat>". Everyone else of the chat gets `call_started`.
- **More than 8:** nobody is rung, and everyone else of the chat gets
  `call_started`: "<starter> started a call in <chat>" ("Call started" at
  the detail `none`), which opens the chat, for as long as the call lasts
  and they are not in it, unless the chat notifies them of nothing or calls
  are off for them.

While the call goes on, the chat carries it (`call` on the group chat: its
id, its start, how many are in it, whether it is full), and "Call" in that
chat joins it. Anyone the chat reaches joins while it lasts (`POST
…/:id/answer`), also after declining, missing the ring or leaving, on one
device at a time; their other devices stop ringing, and the rules for
starting apply. At most 8 people are in it at once: another join is refused
with `409 CHAT_CALL_FULL` until someone leaves. Leaving (`POST …/:id/end`)
closes the device's socket at once, and the call goes on for the others; a
rung person who declines stops only their own ring. Someone the chat no
longer reaches is taken out at their next request of the call or the next
check of their socket, within half a minute. When the call starts, everyone
of the chat with a chat device gets a place in the chat, so its entry shows
also in a chat nobody has written in yet.

**Endings.** `answered`; `missed` (nobody answered in 45 seconds);
`cancelled` (the caller ended it while it rang); `declined`; `busy`;
`failed` (a device could not connect or lost the connection, the devices
stopped sending signs of life for 90 seconds, or the server started again
after an instance restore). A missed, cancelled or busy call is a missed
call for the callee: a `call_missed` notification on every joined device
("Missed call from Alex", "Missed call" at the detail `none`) until its
entry is read, and the entry counts as unread for them alone. An answered
call moves nobody's read mark.

A group call ends when its last person leaves: `answered` when anyone
besides its starter was ever in it, `cancelled` when not. A call that rang
and that nobody joined ends `missed` when the 45 seconds are over, or
`declined` once every rung person declined. A person without a sign of life
for 90 seconds is taken out, and a call that leaves empty ends `failed`, as
does a call left over in an instance restore. Each rung person who neither
joined nor declined missed it, also when others answered: "Missed call from
<starter> in <chat>", and the entry counts as unread for them. In a chat of
more than 8 nobody was rung, so nobody missed it.

**The entry.** Kind `call`, written by the server when the call ends, with
the caller (a group call's starter) as its sender, no ciphertext and no
group; `call` carries the outcome, the times, how many people were in it
and whether the person reading it missed it (as their unread count has it),
which alone shows it as a missed call. Nobody can edit or delete it; a device archives it like a message it
read. Retention removes it with the call's row; deleting a person empties
their side of the call and the entry stays.

**Who can be called.** Anyone who can be written to in a direct chat (active,
Chat on, a joined device), while the policy `chat.calls` allows calls for
both people. Reach does not apply. The callee's choice of what a chat
notifies them of does not stop the ring.

**Which phones ring.** The `call` notification goes only to an Android app
whose device reported the capability `calls: true` in its lock report
(`PUT /api/devices/current/lock`); its title is the caller's name (a group
call's "<starter> in <chat>"), or "Incoming call" at the detail `none`. When the call stops ringing, the phones
that rang get a second `call` message (`event: 'end'`) with a dedupe key of
its own; the phone that answered gets none. Browsers and older apps ring
only in an open page and get the missed-call notification. The app's side
is in [Android](ANDROID.md#calls).

**What calls do not protect.**

- **A script on UniHub's own address.** The Android app takes call
  messages from any page of the server it is signed in to. A script that
  runs on that address (a changed server, or another app served there) can
  make the app ring for up to 45 seconds or place a call, with the person's
  own session, as it could send a message.
- **A group call and a changed server.** By reading its database, a
  backup, its logs or its memory after the call, the server cannot hear a
  group call: it stores no frame, and the keys it passed on were sealed
  between the devices. A server changed to attack its users can swap the
  public halves and sit in the middle, add a listener the call's screen
  does not show, keep sending a call's frames to someone who left or was
  removed, or serve a page that sends the sound elsewhere. As for calls
  between two people and for Chat, there are no safety numbers.
- **Among the people of a group call.** Everyone in it holds everyone's
  sending key. The server stops a member from sending as another (it checks
  the sender byte); the encryption alone would not.
- **Someone who left a group call** keeps its keys until it ends. An honest
  server sends them no more of its sound.

## Limits and known behaviours

- **Not built.** Reactions, formatting, a typing indicator, blocking people,
  forwarding a file to another chat (attach it again), recording video,
  making pictures smaller before sending, and deleting a whole chat for
  everyone.
- **Calls.** Sound only: no video or screen sharing, hold, transfer or
  adding a person to a call between two people, at most 8 people in a group
  call, and no calls to phone numbers (a contact's number opens the phone's
  dialler). Nothing is written to the phone's own call list. Calls in
  Firefox and Safari use the same frame encryption; the project's tests run
  calls in Chromium and in the Android app's WebView only. In Android
  Auto a call rings and is answered in Android's own call view; there is no
  UniHub screen to start one from the car ([Android](ANDROID.md#in-the-car)).
- **About 320 devices in one chat.** A post-quantum group's Welcome is
  about 6.4 kB per device and the server takes at most 2 MiB, so a chat
  whose people have more than about 320 devices in Chat between them cannot
  make its next group: the sender sees "Invalid chat data" and the message
  is not sent. 100 people reach it with three or four devices each.
- **One large upload holds back later messages.** The outbox sends in order,
  so a message written after a large file waits until that file is through.
- **Upload progress** shows only in the tab that sends; the device's other
  tabs show "Sending…".
- **Browsers.** Chat needs WebAssembly and a browser that honours
  `'wasm-unsafe-eval'` in the security policy (Chrome and Edge 97, Firefox
  114, Safari 16.4 or later; Firefox 114 for the module worker Chat runs in).
  Where WebAssembly is switched off (an iPhone in
  Lockdown Mode, some hardened settings), the page says "Chat needs
  WebAssembly, which this browser has switched off." The module is about
  half a megabyte compressed and is fetched only by a signed-in page with
  Chat on.
- **Offline copies.** The offline snapshot holds no chats, and the
  `offline.copies` policy does not remove the device's chat store: Chat
  keeps its messages on each device.

## Reference

### Routes

Every route under `/api/chat/` is in the module `chat` and the app lock area
`chat`. The request and response
shapes are in [`api/src/contracts/chat.ts`](../api/src/contracts/chat.ts).
Shared refusals: `403 MODULE_DISABLED` while Chat is off for the person,
`403 APP_LOCK_REQUIRED` for a device short of a required lock on Chat,
`403 CHAT_DEVICE_WAITING` for a device that has not joined (above), and
`404 CONVERSATION_NOT_FOUND` for a chat the person is not in (a missing one
included).

| Route | What it does |
| --- | --- |
| `GET /api/chat/account` | The person's history public key and key backup; null before the first passphrase |
| `POST /api/chat/account` | The first passphrase, with an X-Wing key (`409 CHAT_ACCOUNT_EXISTS` after; `409 CHAT_RELOAD` for a P-256 key, as a page from before 0.40.14 sends) |
| `PUT /api/chat/account/key-backup` | A new passphrase for the same key, with the account password |
| `POST /api/chat/account/upgrade` | From a joined device of a person whose history key is still P-256: the opened challenge, the X-Wing key with its key backup and the old private key sealed to the new one. The account takes the new key and every archive copy stays (`403 CHAT_PROOF_INVALID`, `409 CHAT_ACCOUNT_UPGRADED`); written to the security log (`chat.key_upgraded`) |
| `POST /api/chat/account/new-key` | A new key and passphrase, with the account password; drops the person's archive |
| `POST /api/chat/devices` | Enrol this device; an earlier chat device of it is removed |
| `GET /api/chat/devices/current` | This device's chat device (`404 CHAT_DEVICE_NOT_ENROLLED` without one) |
| `POST /api/chat/devices/current/key-packages` | More key packages, at most 100 unclaimed of the classical suite and 25 of the post-quantum one; a new last resort replaces the old one of its suite |
| `POST /api/chat/devices/current/challenge` | A value sealed to the history key, for the proof (`404 CHAT_ACCOUNT_NOT_FOUND` without an account) |
| `POST /api/chat/devices/current/proof` | The opened value; the device joins (`403 CHAT_PROOF_INVALID`) |
| `POST /api/chat/devices/current/approval` | A waiting device asks to be approved, with its one-time public key |
| `GET /api/chat/devices/approvals` | The person's open requests, with each device's name |
| `POST /api/chat/devices/:id/approve` | Hand over the sealed history key; the device joins (`404 CHAT_APPROVAL_NOT_FOUND`) |
| `DELETE /api/chat/devices/:id/approval` | "This was not me": drop the request |
| `GET /api/chat/conversations` | The person's chats, latest first, with unread counts, marks, the notification choice, the retention, the other person's or the group's state and presence |
| `POST /api/chat/conversations` | Find or make the 1:1 chat with a person; with `kind: 'group'`, a group chat of people (`user_ids`) or following a group or everyone (`follow`); `400 CHAT_TOO_MANY_PEOPLE`, `403 CHAT_OUT_OF_REACH` |
| `PUT /api/chat/conversations/:id` | A manager renames a group chat |
| `GET /api/chat/conversations/:id/members` | Its people with role, reason, marks and presence |
| `POST /api/chat/conversations/:id/members` | A manager adds people |
| `DELETE /api/chat/conversations/:id/members/:userId` | A manager removes someone |
| `POST /api/chat/conversations/:id/leave` | The caller leaves |
| `POST /api/chat/conversations/:id/unfollow` | A manager stops following the group |
| `PUT /api/chat/conversations/:id/notify` | `all`, `mentions` or `none` for the caller |
| `GET /api/chat/candidates?q=` | People within reach with their retention, and the groups the caller may follow |
| `GET /api/chat/conversations/:id/devices` | The valid chat devices of the chat's people, with whether each is ready for the post-quantum suite |
| `POST /api/chat/conversations/:id/key-packages?suites=1,82` | Claim one key package of every other device, for a new group, with the suite the group must have: 82 when every valid device of the chat is ready for it, otherwise 1 during the 30 days. A page that names no suites is answered `409 CHAT_RELOAD` where 82 applies |
| `POST /api/chat/conversations/:id/groups` | A new group and its Welcome; `409 CHAT_GROUP_STALE` when the chat moved on |
| `POST /api/chat/groups/:id/joined` | This device joined; the Welcome goes once every device has |
| `POST /api/chat/conversations/:id/attachments?id=` | Upload a file's ciphertext (body kind `upload`, at most 101 MiB); `413 CHAT_FILE_TOO_LARGE` with the limit |
| `GET /api/chat/attachments/:id` | A file's ciphertext, `Cache-Control: no-store` |
| `POST /api/chat/conversations/:id/messages` | A message or an edit, with the sender's archive copy, the mentions (at most 20) and the files (at most 20 uploads); previews, which a page from before 0.40.14 still sends, are ignored; `409 CHAT_GROUP_STALE`, `403 CHAT_UNAVAILABLE`, `400 CHAT_MENTION_INVALID`, `400 CHAT_ATTACHMENT_INVALID` |
| `GET /api/chat/conversations/:id/messages` | Entries after a sequence number (never before the caller's place), with the Welcomes this device has not joined |
| `DELETE /api/chat/messages/:id` | Delete for everyone in the chat; declares `bin.delete` |
| `PUT /api/chat/conversations/:id/marks` | Move the read and delivered marks forward |
| `POST /api/chat/archive`, `GET /api/chat/archive` | Store and list the person's own archive copies. Once the person's key is X-Wing a copy must be format 2 (`409 CHAT_RELOAD`), and a format 2 copy replaces an older one of the same message, never the other way; `unreadable` marks own old copies the old key could not open. `?format=1` lists only the old copies, and deletes the old key once none is left |
| `POST /api/chat/calls` | Call the other person of a direct chat, or start a group chat's call or find the one going on ([Calls](#calls)): `409 CHAT_CALL_BUSY`, `409 CHAT_CALL_IN_PROGRESS`, `403 POLICY_FORBIDS` for `chat.calls`, `403 CHAT_UNAVAILABLE` |
| `GET /api/chat/calls/current` | The person's ringing or active call |
| `POST /api/chat/calls/:id/answer` | The first answering device takes the call; in a group call it joins (`409 CHAT_CALL_ANSWERED`, `409 CHAT_CALL_ENDED`, `409 CHAT_CALL_FULL`) |
| `POST /api/chat/calls/:id/end` | Decline, cancel, hang up, leave a group call, or report a failed connection |
| `POST /api/chat/calls/:id/signals`, `GET …/signals?after=` | Signals between the ends, at most 16,384 characters each; in a group call to every device in it, each with the device that posted it, at most 300 per device |
| `POST /api/chat/calls/:id/alive` | A sign of life |
| `GET /api/chat/calls/:id/media` | The call's sound through UniHub, a WebSocket of an end of the answered call (in a group call, of a joined member's device, also while it rings); refused before the handshake with `409 CHAT_CALL_ENDED`, `409 CHAT_CALL_NOT_ACTIVE` (a call between two people still ringing), `503 CHAT_CALL_MEDIA_BUSY`, `400 CHAT_CALL_MEDIA_INVALID`, and `426 CHAT_CALL_MEDIA_UPGRADE` without the upgrade; the close codes are `ChatCallMediaClose` |
| `GET /api/chat/calls/check` | A WebSocket accepted and closed at once, for the Server page's check; open to a device that has not joined Chat; a plain GET answers `426 CHAT_CALL_MEDIA_UPGRADE` |

Three administrator routes need `server.settings` and no module:

| Route | What it does |
| --- | --- |
| `GET /api/admin/chat/encryption` | How far the change to post-quantum encryption has come: people with a chat account and how many have an X-Wing key, the active ones who have not with their old copies, old and unreadable copies in all, chats whose current group is classical, and the end of the 30 days |
| `GET /api/admin/chat/retention-preview?days=&group_id=` | Messages, files and chats a shorter value would delete; and how many chats wait to start deleting, and from when |
| `POST /api/admin/chat/retention/apply-now` | The owner ends the waits, with the password (`403 OWNER_REQUIRED` for anyone else) |

A group chat's people change only through these routes and the
organisation group a chat follows. A direct chat answers `400
CHAT_NOT_GROUP` to rename, add, remove and stop following, and a followed
chat `409 CHAT_FOLLOWS_GROUP` to add, remove and leave.

### Live hints

Events on the existing live update stream (`GET /api/events`), withheld
from a page whose person has Chat off, and, but for `chat.device`, from a
page of a device that has not joined. They carry ids only; the page fetches
through the routes above. Messages, files and a call's signals travel only
in ordinary requests ([Architecture](ARCHITECTURE.md#live-status-events));
the one WebSocket is a call's sound through UniHub ([Calls](#calls)).

- `chat.changed` (`conversation_id`): a chat has a new group, message,
  deletion, mark, name or people. A mark that only records reading, with
  receipts off, is told only to the reader.
- `chat.presence` (`user_id`, `online`): a person someone shares a chat with
  opened their first page of a device in Chat or closed their last.
- `chat.call` (`call_id`): to both people, a call started, was answered or
  ended; to the other end, a signal was posted. For a group call: to
  everyone of the chat when it starts, someone is rung, joins, declines or
  leaves, and it ends (with `chat.changed`), and to those in it when a
  signal is posted.
- `chat.device` (`chat_device_id`): to every page of the person, a device
  asked for an approval, was answered or dropped, or joined. A page of a
  device that joined takes the other chat hints from then on.

The page also fetches when the stream reconnects and when it becomes
visible. With the Android app in the background, a message arrives as its
notification over the app's own connection; the page fetches when opened.

### Tables

Upgrade step 31 adds nine tables; step 32 adds `chat_attachments`, and to
`chat_conversations` the name and the retention columns and to
`chat_members` the notification choice; step 33 adds to `chat_devices`
when each joined and the columns of an open approval, and marks every
existing chat device joined; step 34 adds `chat_calls` and
`chat_call_signals`, and lets a message have no group (a call's entry);
step 35 adds `chat_call_members`; step 39 (0.40.14) adds columns only: to
`chat_accounts` room for an X-Wing key, the old key while old copies remain
and when the account changed, to `chat_archive` each copy's format (1 the
old seal, 2 X-Wing, 9 an old copy the old key could not open), to
`chat_key_packages` and `chat_groups` the suite (1 or 82), and room for an
X-Wing one-time key in `chat_devices`. Every row from before keeps its
meaning: format 1 and suite 1. The moment step 39 ran starts the 30 days.
The instance backup carries each as stored; an export holds none. The manifest is
`api/src/modules/chat.ts`.

| Table | Holds | Owner | Class |
| --- | --- | --- | --- |
| `chat_accounts` | The history public key and the passphrase-wrapped key backup; after the change, while old copies remain, the old public key and its private half sealed to the new key | person | ciphertext |
| `chat_devices` | Chat devices, when each joined and its open approval (preview keys from before 0.40.14 stay, unused); a removed one has no device | person | installation |
| `chat_key_packages` | Unclaimed key packages and last resorts, each with its suite | person | installation |
| `chat_conversations` | Chats, a group chat's name, the current group, the last sequence number, and the retention in force with the moment deleting starts | organisation | org |
| `chat_members` | Each person's read, delivered and joined marks and notification choice | person | org |
| `chat_groups` | Groups with their suite, and their Welcome until every device joined | organisation | installation |
| `chat_group_devices` | Which chat devices are in which group, and whether they joined | organisation | installation |
| `chat_messages` | Messages, edits and deletions, ciphertext only | organisation | ciphertext |
| `chat_archive` | Each person's sealed archive copies, each with its format | person | ciphertext |
| `chat_attachments` | A file's chat, message, uploader and size; its ciphertext under `chat/<conversation>/<id>` of the uploads volume | organisation | ciphertext |
| `chat_calls` | A call's chat, its two people and their two devices (a group call's starter and their device), state, outcome, times and entry in the chat; a call left ringing or going on in an instance backup ends as failed at the next start | organisation | org |
| `chat_call_signals` | The signals of a call being set up; deleted when it ends | organisation | installation |
| `chat_call_members` | Each person rung for or in a group chat's call: their state (ringing, joined, declined, missed, left), their device and number while in it, and the times; it goes with its call and with its person | person | org |

Membership of a chat is grants of the access kind `conversation`: one per
person (`member` or `manage`), or for a followed chat one to the
organisation group or to everyone. A removed chat device stays as a row
without a device while a current group still names it, so the server knows
the group is out of date; the hourly clean-up deletes it after that.
Deleting a person deletes their chat account, devices, marks and archive;
their messages and files stay for the others without a sender or uploader.
