// Emailed receipts: rules shared by the server function (netlify/functions/receipts-inbox.mjs),
// the app and the tests.
//
// Receipts reach the app's own Gmail inbox (loye10shopping@gmail.com) two ways:
//  - forwarded by hand: the From line is the person who forwarded it.
//  - forwarded by a Gmail filter: the From line stays the store, and Gmail adds an
//    X-Forwarded-For header that starts with the forwarding person's address.
// Either way the forwarder's address decides whose list the receipt belongs to. Mail is only
// ever shown to a signed-in member whose Google address matches it.
import { bestMatch } from './match.js';
import { foldCategory, HOUSEHOLD_CATEGORIES } from './categories.js';

export const INBOX_ADDRESS = 'loye10shopping@gmail.com';

export function emailOf(s) {
  const m = String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);
  return m ? m[0] : '';
}

// Whose receipt this is. X-Forwarded-For reads "forwarder@x.com loye10shopping@gmail.com".
export function forwarderOf(from, forwardedFor) {
  const fwd = String(forwardedFor || '').split(/[\s,]+/).map(emailOf).find((e) => e && e !== INBOX_ADDRESS);
  return fwd || emailOf(from);
}

// One spelling per Gmail account: Gmail ignores dots and anything after a plus in the part
// before the @, and googlemail.com is the same as gmail.com. Other addresses are lowercased only.
// Gmail's forwarding sender looks like "name+caf_=app=gmail.com@gmail.com", so "=" is allowed.
const addrOf = (s) => String(s || '').toLowerCase().match(/[a-z0-9._%+=-]+@[a-z0-9.-]+\.[a-z]{2,}/)?.[0] || '';
export function canonicalEmail(s) {
  const e = addrOf(s);
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let [local, domain] = [e.slice(0, at), e.slice(at + 1)];
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replace(/\./g, '');
  return `${local}@${domain}`;
}

// Which household member sent an email, proven by Gmail itself, or '' when it isn't proven.
// The From line can be typed by anyone, so this reads the Authentication-Results header that
// Gmail's own mail server (mx.google.com) puts at the top of every email it receives:
//  - forwarded by a Gmail filter: Gmail sends it from "name+caf_=...@gmail.com", so SPF passes
//    for that address, and X-Forwarded-For starts with the same person.
//  - forwarded by hand: SPF passes for the person's own Gmail address, and the message carries
//    Gmail's DKIM signature (header.i=@gmail.com) with DMARC passing for gmail.com.
// The Apps Script holds an exact copy of this check (docs/apps-script/receipts-forwarder.gs).
export function provenSender(rawHeaders, household) {
  const members = new Set((household || []).map(canonicalEmail).filter(Boolean));
  if (!members.size) return '';
  const head = String(rawHeaders || '').split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
  const lines = head.split(/\r?\n/);
  const value = (name) => lines.filter((l) => l.toLowerCase().startsWith(name.toLowerCase() + ':')).map((l) => l.slice(name.length + 1).trim());
  // Only the topmost result counts: it is the one Gmail added on arrival. Lower ones could
  // have been written by the sender.
  const auth = value('Authentication-Results')[0] || '';
  if (!/^mx\.google\.com\s*;/i.test(auth)) return '';
  const spf = /\bspf=(\w+)/i.exec(auth)?.[1]?.toLowerCase();
  const mailFrom = addrOf(/smtp\.mailfrom=("?)([^\s;"]+)\1/i.exec(auth)?.[2] || '');
  if (spf !== 'pass' || !/@(gmail|googlemail)\.com$/.test(mailFrom)) return '';
  const who = canonicalEmail(mailFrom);
  if (!members.has(who)) return '';
  if (/\+caf_=/.test(mailFrom)) {
    const fwd = (value('X-Forwarded-For')[0] || '').split(/[\s,]+/).map(canonicalEmail).find(Boolean);
    return fwd === who ? who : '';
  }
  const dkim = /\bdkim=pass\b[^;]*header\.i=@gmail\.com/i.test(auth);
  const dmarc = /\bdmarc=pass\b[^;]*header\.from=gmail\.com/i.test(auth);
  const from = canonicalEmail(value('From')[0] || '');
  return dkim && dmarc && from === who ? who : '';
}

// Gmail's "confirm this forwarding address" mail must stay in the inbox for a person to read.
export const isForwardingConfirmation = (from) => /forwarding-noreply@google\.com/i.test(String(from || ''));

// A safe key part for an email address or message id.
export const keyPart = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9@._+-]/g, '').slice(0, 120);

// Whether an email could be a receipt, judged from its words alone, before any AI read. When
// a person forwards all their mail, most of it isn't receipts: mail that fails this is never
// stored by the server, never sent to the AI reader and never shown in the list. It leans
// toward yes, so a receipt is rarely set aside; the AI reader then makes the real call.
const RECEIPT_WORDS = /\b(receipts?|invoices?|orders?|ordered|purchases?|purchased|payments?|paid|charged?|transactions?|totals?|subtotal|amount due|bill|billed|billing|folio|itinerar(?:y|ies)|trips?|you(?:'|\u2019)?re going to|e-?tickets?|tickets?|boarding pass|flights?|hotels?|booking|booked|reservations?|confirmations?|confirmed|refund(?:ed)?|rentals?|subscriptions?|renewal|renewed|shipped|delivered|checkout)\b/i;
const MONEY = /(?:US\$|C\$|\$|USD|€|£|EUR|GBP|PLN|zł|CAD)\s?\d|\d[\d,]*\.\d{2}\s?(?:USD|EUR|GBP|PLN|zł|CAD)\b/i;
export function looksLikeReceipt(m) {
  // A PDF or a photo attached to the email (a photo of a paper receipt) counts.
  if (Array.isArray(m?.pdfs) && m.pdfs.length) return true;
  if (Array.isArray(m?.files) && m.files.length) return true;
  if (RECEIPT_WORDS.test(String(m?.subject || ''))) return true;
  const text = String(m?.text || '').slice(0, 20000);
  return RECEIPT_WORDS.test(text) && MONEY.test(text);
}

// Splits a read receipt into lines that can be saved straight away and lines a person should
// check. A strong match (the AI named a list item exactly, or the names agree closely) is safe
// to check off; a weaker guess is held for the person to confirm. Lines that match nothing
// become new items in the household's inventory.
export const STRONG = 0.85;
export function planLines(res, items, cats = HOUSEHOLD_CATEGORIES) {
  const lines = (res?.items || []).map((ln) => {
    const m = bestMatch(ln, items);
    const category = foldCategory(ln.category, cats);
    const weak = !!m.item && m.score < STRONG;
    return { ...ln, category, itemId: m.item?.id || '', newName: ln.name, skip: false, weak, score: m.score };
  });
  return { lines, weak: lines.filter((l) => l.weak).length, matched: lines.filter((l) => l.itemId && !l.weak).length };
}

// Whether a read email is already saved: same email, or the same store order number.
export function alreadySaved(receipts, { emailId, orderId, store }) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return (receipts || []).some((r) =>
    (emailId && r.emailId === emailId) ||
    (orderId && r.orderId && norm(r.orderId) === norm(orderId) && norm(r.store) === norm(store)));
}
