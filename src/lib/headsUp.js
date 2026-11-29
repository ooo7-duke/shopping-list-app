import { fmtQty } from './format.js';

export const HEADS_UP_MAX_LINES = 15;
const DAY = 86400000;

// When this person last sent a heads-up for this list, kept on this device only.
const key = (accountId, uid) => `sla-headsup-${accountId}-${uid}`;
export function lastHeadsUp(accountId, uid) {
  try { return Number(localStorage.getItem(key(accountId, uid))) || 0; } catch { return 0; }
}
export function rememberHeadsUp(accountId, uid, at = Date.now()) {
  try { localStorage.setItem(key(accountId, uid), String(at)); } catch { /* private window */ }
}

// Items this person added since their last heads-up (or in the last day if they never sent one).
export function newSince(items, uid, since, now = Date.now()) {
  const from = Math.max(since || 0, now - DAY);
  return items.filter((it) => it.addedAt && it.addedAt > from && (!uid || !it.addedBy || it.addedBy === uid));
}

export function headsUpText(items, link) {
  const n = items.length;
  const lines = items.slice(0, HEADS_UP_MAX_LINES).map((it) => {
    const q = fmtQty(it.qty, it.unit);
    const extra = [q, it.store].filter(Boolean).join(', ');
    return `- ${it.name}${extra ? ` (${extra})` : ''}`;
  });
  if (n > HEADS_UP_MAX_LINES) lines.push(`- and ${n - HEADS_UP_MAX_LINES} more`);
  return [
    `Heads-up: we need ${n === 1 ? '1 thing' : `${n} things`} from the store. Could you grab ${n === 1 ? 'it' : 'them'} on your way home?`,
    ...lines,
    link ? `The full list: ${link}` : '',
  ].filter(Boolean).join('\n');
}

export const whatsAppUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
// "sms:?&body=" opens the text app with the message filled in on both Android and iPhone.
export const smsUrl = (text) => `sms:?&body=${encodeURIComponent(text)}`;
