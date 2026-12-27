---
id: admin-security
section: admin
title-admin: Security: review, events, networks and checks
search: intrusion, break-in, brute force, password guessing, suspicious login, hacked, compromised account, attack, IP address, allowlist, whitelist, blocklist, blacklist, ban, block an address, fail2ban, VPN, office network, audit, export events, alert, alarm
---

## user

**New sign-in to your account** means a browser or app has signed in as you for the first time. If it was not you, see [Check where you are signed in](help:account-devices).

## admin

Admin › Security, with the tabs **Review**, **Events**, **Networks** and **Checks**. To block sign-ins from a network, use your reverse proxy. Labelling a network here never blocks a sign-in.

**Review a finding**

1. Open **Review** and read the finding under **To review**.
2. Press **Fine** if you know the sign-in. That remembers the network for that person.
3. Otherwise press **End it**, shown where a device is named, and confirm with your password. The device is signed out at once. **Also deactivate this account** stops every sign-in to the account.

![The window End this sign-in? with the tick box Also deactivate this account and the field Your password.](img:admin-security-end)

**Name your networks**

Networks › **Add label**: enter a **Name**, choose **Allowed** or **Flag** under **Sign-ins from these networks**, and enter **Addresses and ranges**, one per line or as a CSV file of at most 2 MB and 20,000 ranges. Press **Save label**. A sign-in from an Allowed network is never flagged; every sign-in from a Flag network is.

### How it works

- **Security checks** under **Checks** switches all four checks. All are on by default.
- **Failed sign-ins**: 10 failures from one network in 15 minutes, 5 on one account from 3 or more networks in an hour, or a sign-in on a new device right after several failures.
- **New device**: a browser or app never seen for that person. The person is told and can answer "That wasn't me".
- **Changes on administrators' accounts**: two-factor authentication turned off, new recovery codes, someone made administrator.
- **Mass changes**: one person binning, deleting or moving 500 or more items in 10 minutes. It needs the Activity log: [Logs: the Activity log and the App log](help:admin-logs).
- Administrators get "Security: …" for every finding except a member's new device.
- **Events** keeps sign-ins, refused requests and changes to accounts and server settings for a year. It has no export.
- **Erase addresses and device details after**: 30, 90 (default), 180 or 365 days. The entries themselves stay.
- A network is an IPv4 /24 or an IPv6 /64.

### When it fails

- "Check the reverse proxy", or the finding "Every sign-in comes from one address": UniHub sees your reverse proxy in place of the visitors. See [Trusted proxies: the visitor's real address](help:admin-trusted-proxies).
