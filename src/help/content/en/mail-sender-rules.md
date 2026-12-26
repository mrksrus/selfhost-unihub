---
id: mail-sender-rules
section: mail
title-user: Sort email from a sender into a folder
title-admin: Sender rules
search: filter, filters, automatic, automatically, auto-sort, newsletter, organise inbox, rule does not work, rule not running, not applied, block sender, whitelist, sieve
---

## user

A rule moves email only when you press **Sort now**. The page says **Move mail from a domain or sender into a folder as it arrives.** New email still stays in **Inbox** until you press **Sort now** again.

1. Open **Settings** and choose **Mail and rules**.
2. Under **Rules**, press **Open rules** beside **Sender rules**.
3. Find the sender under **Frequent senders**, or an address ending such as example.org under **Frequent domains**.
4. Press **Add rule** beside it.
5. Choose the folder under **Move to** and press **Save**.
6. Press **Sort now** beside **Sort the inbox**.

The notice **Inbox sorted** says how many emails were moved.

You cannot type in a sender. The lists show your 20 most frequent senders and domains. A rule whose sender drops out of these lists is no longer shown. You cannot change or delete it on this page then, but **Sort now** still applies it.

To pause a rule, press **Edit rule** and turn **Active** off. **Delete rule** removes it.

### If it does not work

- **Sorted part of the inbox**: press **Continue sorting** until the notice says **Inbox sorted**.
- **This folder requires a rule for its own mail account**: choose that account under **For**.
- A sender has a rule of their own and one for their domain: the sender's rule wins, whatever **Priority** says.

Related: [Create, rename and delete email folders](help:mail-folders) · [Move, archive or delete an email](help:mail-move-delete)

## admin

Settings › Mail and rules › Rules › **Sender rules** › **Open rules** opens the sub-page **Mail rules**.

### How it works

- Rules are applied only by **Sort now**, to messages that are in the Inbox at that moment, at most 5000 per press. No code applies a rule while mail is fetched, although the row reads "Move mail from a domain or sender into a folder as it arrives."
- Two kinds: domain (every address at exactly that domain, no subdomains) and email (one address). The only action is a move to a folder.
- A rule can be made only from a row of **Frequent domains** or **Frequent senders**, the 20 most frequent of each. There is no field to type one. A rule whose sender drops out of the 20 is no longer shown and cannot be edited or deleted on the page; **Sort now** still applies it.
- **For** limits a rule to one account or leaves it at **All accounts**. A rule that is not **Active** is ignored. A rule whose folder does not accept the message's account is skipped.
- On a Sync account **Sort now** queues a server move for each match. A message whose folder is not on that account's server stays and counts as skipped.
- Deleting a folder points its rules back to Inbox.

### Which rule wins

The dialog says "When rules overlap, the lower number wins." That holds only between rules of the same scope and kind. The order is:

1. A rule for this account beats an **All accounts** rule.
2. An email rule beats a domain rule.
3. The lower **Priority** number (default 100).
4. The older rule.

### When it fails

- The notice after **Sort now** counts: "<moved> of <scanned> inbox emails moved.", "<n> also move on the mail server." and "<n> skipped because they changed meanwhile or the folder is not on that server."
- "This folder requires a rule for its own mail account": a folder of one account with **For** set to **All accounts**.
- "Nothing yet. Senders appear here once mail has synced.": the lists are empty until mail is in.
- "Could not save the rule", "Could not delete the rule", "Could not sort the inbox", "Could not load senders".
