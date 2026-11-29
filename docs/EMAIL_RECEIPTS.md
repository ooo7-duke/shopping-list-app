# Emailed receipts

Receipts forwarded to **loye10shopping@gmail.com** show up on the Receipts tab, for one household
only: the people listed in the script's settings. Everyone else never sees the emailed receipts
section and adds receipts with a photo, a screenshot or a file. The app reads
each one, sorts every item into the list's categories, checks off items that clearly match the
list, and asks before it counts a weaker guess as bought.

## How it works

1. A Google Apps Script inside loye10shopping@gmail.com (`docs/apps-script/receipts-forwarder.gs`)
   runs every 5 minutes. For each new inbox message it reads the `Authentication-Results`
   header that Gmail's own server adds on arrival, and sends the message on only when Gmail
   confirms a household address sent it:
   - forwarded by a Gmail filter: SPF passes for `name+caf_=...@gmail.com` and
     `X-Forwarded-For` starts with the same person;
   - forwarded by hand: SPF passes for the person's Gmail address, Gmail's DKIM signature
     (`header.i=@gmail.com`) passes, DMARC passes for gmail.com, and From is that address.
   A typed From line is never enough. Sent mail is labeled `sent-to-app`; everything else is
   labeled `not-sent` and stays in the inbox, never sent anywhere. The script never deletes
   mail and never changes read or unread.
2. The script also sends the household list once a day. The Netlify function `receipts-inbox`
   keeps only a SHA-256 fingerprint of each address, so the list is stored nowhere but the
   script. The function refuses any message the script didn't mark as proven, and any sender
   not in the household. Each kept message waits under its sender's address; only that person,
   signed in with a confirmed Google address, can see it. Waiting mail is removed after 30 days
   or when that person deletes their account.
3. When that person opens the Receipts tab, the app reads the email with Gemini, saves the
   purchases, and tells the server it's done, so the same email is never used twice. An order
   number already saved (for example a second email about the same order) is skipped.

The check is tested in `src/lib/lib.test.js`, which also runs the script's own copy of it.

Matching uses item names only. No product codes are stored.

## Setup (done by the owner of loye10shopping@gmail.com)

1. Sign in to Google as loye10shopping@gmail.com and open https://script.google.com.
2. New project (or open the existing one). Replace the code with `receipts-forwarder.gs`.
3. On the `HOUSEHOLD` line near the top, type the household's Gmail addresses, separated by
   commas, and save. They stay in your copy of the script. Don't commit them to the repository,
   which is public.
4. Pick `setUp` in the toolbar and press Run. Approve the access it asks for (the first time,
   Google shows "Google hasn't verified this app" because the script is your own: choose
   Advanced, then go to the project). The log lists the household and shows a secret.
   After setUp has run once you can clear the `HOUSEHOLD` line again; the list stays saved.
5. Only the first time: in Netlify (Site configuration > Environment variables), add
   `RECEIPTS_INBOX_SECRET` with that secret, scoped to Functions. Then redeploy the site.
6. In your own Gmail, forward receipts to loye10shopping@gmail.com by hand, or add it as a
   forwarding address (Settings > Forwarding and POP/IMAP). Gmail emails a confirmation code to
   loye10shopping@gmail.com; read it there and enter it. Then add a filter that forwards order
   emails, for example `from:(amazon.com OR target.com OR walmart.com OR costco.com) subject:(order OR receipt)`.

Forward from the same Google address you sign in to the app with. Within 5 minutes of setUp,
the emailed receipts section appears on the Receipts tab for the household, and only for them.

## Limits

- Paper receipts from a store don't arrive by email. Snap those on the Receipts tab.
- Store shorthand and brand names can make a match uncertain; those wait for your OK.
