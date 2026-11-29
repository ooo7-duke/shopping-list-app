// Sends receipts that reach loye10shopping@gmail.com to the shopping list app.
//
// Runs inside the loye10shopping@gmail.com Google account, as a Google Apps Script that its
// owner creates and authorizes. Every 5 minutes it looks at new mail in that inbox. It sends
// on only email that Gmail proves came from someone in the household (see provenSender
// below), with its text and any PDF receipt or photo of a receipt, and adds the label
// "sent-to-app" so the same mail isn't sent again. Any other email is never sent anywhere: it
// gets the label "not-sent" and stays in the inbox. The script never deletes mail, never
// replies, and never changes whether a message is read or unread. Gmail's "confirm forwarding"
// mail is left alone so its owner can read the code.
//
// Setup, once (see docs/EMAIL_RECEIPTS.md for the full steps):
//   1. In script.google.com, signed in as loye10shopping@gmail.com, make a new project and
//      paste this file in.
//   2. On the HOUSEHOLD line below, type the Gmail addresses of the people whose receipts
//      this inbox takes, separated by commas. They stay in this copy of the script and in its
//      settings. They are not part of the app's public code.
//   3. Run setUp. Approve the access it asks for. It saves the household, makes a secret,
//      shows the secret in the log, and starts the 5-minute timer.
//   4. Only the first time: copy the secret from the log into Netlify as
//      RECEIPTS_INBOX_SECRET, then redeploy.
// Pasting a newer version of this file later: the saved household and secret stay. Leave
// HOUSEHOLD empty to keep the saved list, or type it again to change it, then run setUp.

const HOUSEHOLD = '';

const APP_URL = 'https://loye10-shopping-list.netlify.app/.netlify/functions/receipts-inbox';
const LABEL = 'sent-to-app';
const NOT_SENT = 'not-sent';
const MAX_TEXT = 60000;
// One email goes to the app per request, and a request can't pass 6 MB, so an attachment can
// be about 4.3 MB at most (a phone photo usually is). A larger one is named so the app can say so.
const MAX_FILE_BYTES = 4300000;
const FILE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif))$/i;

function setUp() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('INBOX_SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('INBOX_SECRET', secret);
  }
  if (HOUSEHOLD.trim()) props.setProperty('HOUSEHOLD', HOUSEHOLD);
  const household = savedHousehold();
  if (!household.length) throw new Error('Type the household Gmail addresses on the HOUSEHOLD line, then run setUp again.');
  props.deleteProperty('HOUSEHOLD_SENT_AT'); // tell the app about the household on the next run
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendReceiptsToApp').timeBased().everyMinutes(5).create();
  if (!GmailApp.getUserLabelByName(LABEL)) GmailApp.createLabel(LABEL);
  if (!GmailApp.getUserLabelByName(NOT_SENT)) GmailApp.createLabel(NOT_SENT);
  Logger.log('Household: ' + household.join(', '));
  Logger.log('Copy this into Netlify as RECEIPTS_INBOX_SECRET (only needed the first time): ' + secret);
}

function savedHousehold() {
  return String(PropertiesService.getScriptProperties().getProperty('HOUSEHOLD') || '')
    .split(/[\s,]+/).map(canonicalEmail).filter(Boolean);
}

function post(secret, body) {
  return UrlFetchApp.fetch(APP_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-inbox-secret': secret },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  }).getResponseCode() === 200;
}

function sendReceiptsToApp() {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('INBOX_SECRET');
  const household = savedHousehold();
  if (!secret || !household.length) throw new Error('Run setUp first.');
  // Once a day (and after setUp), tell the app who the household is, so it shows the
  // forwarding steps to them and to nobody else.
  const sentAt = Number(props.getProperty('HOUSEHOLD_SENT_AT')) || 0;
  if (Date.now() - sentAt > 864e5 && post(secret, { household: household, messages: [] })) {
    props.setProperty('HOUSEHOLD_SENT_AT', String(Date.now()));
  }
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const notSent = GmailApp.getUserLabelByName(NOT_SENT) || GmailApp.createLabel(NOT_SENT);
  const threads = GmailApp.search('in:inbox -label:' + LABEL + ' -label:' + NOT_SENT + ' newer_than:30d', 0, 20);
  threads.forEach((thread) => {
    const mail = thread.getMessages().filter((m) => !/forwarding-noreply@google\.com/i.test(m.getFrom()));
    if (!mail.length) return; // only Gmail's forwarding code: leave it for a person
    const proven = [];
    mail.forEach((m) => {
      const who = provenSender(headersOf(m), household);
      if (who) proven.push(toPayload(m, who));
    });
    if (!proven.length) { thread.addLabel(notSent); return; } // nobody in the household: never sent
    // One email per request, so photos stay under the size limit.
    const allSent = proven.every((msg) => post(secret, { messages: [msg] }));
    // Label only once the app has every email in it. If not, the next run tries again.
    if (allSent) thread.addLabel(label);
  });
}

// The email's header block, as Gmail stored it. Reading it doesn't mark the email as read.
function headersOf(m) {
  const raw = m.getRawContent();
  const end = raw.search(/\r?\n\r?\n/);
  return end < 0 ? raw : raw.slice(0, end);
}

// ---- The sender check. An exact copy of the one in src/lib/inbox.js, which has its tests. ----
function emailOf(s) {
  const m = String(s || '').toLowerCase().match(/[a-z0-9._%+=-]+@[a-z0-9.-]+\.[a-z]{2,}/);
  return m ? m[0] : '';
}

// One spelling per Gmail account: Gmail ignores dots and anything after a plus in the part
// before the @, and googlemail.com is the same as gmail.com.
function canonicalEmail(s) {
  const e = emailOf(s);
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replace(/\./g, '');
  return local + '@' + domain;
}

// Which household member sent an email, proven by Gmail itself, or '' when it isn't proven.
// The From line can be typed by anyone, so this reads the Authentication-Results header that
// Gmail's own mail server (mx.google.com) puts at the top of every email it receives:
//  - forwarded by a Gmail filter: Gmail sends it from "name+caf_=...@gmail.com", so SPF passes
//    for that address, and X-Forwarded-For starts with the same person.
//  - forwarded by hand: SPF passes for the person's own Gmail address, and the message carries
//    Gmail's DKIM signature (header.i=@gmail.com) with DMARC passing for gmail.com.
function provenSender(rawHeaders, household) {
  const members = {};
  (household || []).map(canonicalEmail).filter(Boolean).forEach((e) => { members[e] = true; });
  if (!Object.keys(members).length) return '';
  const head = String(rawHeaders || '').split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
  const lines = head.split(/\r?\n/);
  const value = (name) => lines.filter((l) => l.toLowerCase().indexOf(name.toLowerCase() + ':') === 0).map((l) => l.slice(name.length + 1).trim());
  // Only the topmost result counts: it is the one Gmail added on arrival.
  const auth = value('Authentication-Results')[0] || '';
  if (!/^mx\.google\.com\s*;/i.test(auth)) return '';
  const spf = ((/\bspf=(\w+)/i.exec(auth) || [])[1] || '').toLowerCase();
  const mailFrom = emailOf((/smtp\.mailfrom=("?)([^\s;"]+)\1/i.exec(auth) || [])[2] || '');
  if (spf !== 'pass' || !/@(gmail|googlemail)\.com$/.test(mailFrom)) return '';
  const who = canonicalEmail(mailFrom);
  if (!members[who]) return '';
  if (/\+caf_=/.test(mailFrom)) {
    const fwd = (value('X-Forwarded-For')[0] || '').split(/[\s,]+/).map(canonicalEmail).filter(Boolean)[0];
    return fwd === who ? who : '';
  }
  const dkim = /\bdkim=pass\b[^;]*header\.i=@gmail\.com/i.test(auth);
  const dmarc = /\bdmarc=pass\b[^;]*header\.from=gmail\.com/i.test(auth);
  const from = canonicalEmail(value('From')[0] || '');
  return dkim && dmarc && from === who ? who : '';
}

function toPayload(m, sender) {
  const files = m.getAttachments({ includeInlineImages: false })
    .filter((a) => FILE_TYPES.test(a.getContentType()));
  const tooBig = files.filter((a) => a.getSize() > MAX_FILE_BYTES).map((a) => a.getName());
  let room = MAX_FILE_BYTES;
  const pdfs = files.filter((a) => a.getSize() <= MAX_FILE_BYTES)
    .filter((a) => (room -= a.getSize()) >= 0)
    .slice(0, 2)
    .map((a) => ({ name: a.getName(), type: a.getContentType(), data: Utilities.base64Encode(a.getBytes()) }));
  return {
    id: m.getId(),
    sender: sender,
    auth: 'pass',
    from: m.getFrom(),
    subject: m.getSubject(),
    date: m.getDate().getTime(),
    text: (m.getPlainBody() || '').slice(0, MAX_TEXT),
    pdfs: pdfs,
    tooBig: tooBig,
  };
}
