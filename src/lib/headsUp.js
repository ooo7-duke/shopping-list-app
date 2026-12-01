import { fmtQty } from './format.js';
import { priorityRank } from './priority.js';

export const HEADS_UP_MAX_LINES = 15;
export function headsUpText(items, link) {
  const n = items.length;
  const lines = [...items].sort((a, b) => priorityRank(a) - priorityRank(b)).slice(0, HEADS_UP_MAX_LINES).map((it) => {
    const q = fmtQty(it.qty, it.unit);
    const extra = [q, it.store].filter(Boolean).join(', ');
    return `- ${it.urgent ? 'URGENT: ' : ''}${it.name}${extra ? ` (${extra})` : ''}`;
  });
  if (n > HEADS_UP_MAX_LINES) lines.push(`- and ${n - HEADS_UP_MAX_LINES} more`);
  return [
    `Heads-up: we need ${n === 1 ? '1 thing' : `${n} things`} from the store. Could you grab ${n === 1 ? 'it' : 'them'} on your way home?`,
    ...lines,
    link ? `The full list: ${link}` : '',
  ].filter(Boolean).join('\n');
}

// A number typed the way people type it, as the digits WhatsApp and the text app want: country code
// first, no "+". Ten digits with no country code are taken as a US number. International numbers
// start with + (or 00) and the country code, up to the 15-digit international maximum. People often
// keep their local leading 0 after the country code (+234 0802…, +44 (0)7700…); WhatsApp needs it
// dropped, so it is dropped for countries whose numbers never keep it. A number that starts with 0
// and has no country code can't be placed, so it comes back empty and the form asks for one.
const DROP_TRUNK_ZERO = ['234', '233', '254', '27', '44', '353', '49', '33', '31', '32', '41', '91', '61', '64'];
const KNOWN_CC = ['1', ...DROP_TRUNK_ZERO];
const ccOf = (d) => KNOWN_CC.filter((c) => d.startsWith(c)).sort((a, b) => b.length - a.length)[0] || '';
export function phoneDigits(raw) {
  const s = String(raw || '').trim().replace(/\(0\)/g, '');
  let d = s.replace(/\D/g, '');
  if (!d) return '';
  if (s.startsWith('+') || d.startsWith('00')) {
    if (!s.startsWith('+')) d = d.slice(2);
    const cc = ccOf(d);
    if (cc && cc !== '1' && d[cc.length] === '0') d = cc + d.slice(cc.length + 1);
    return d.length >= 8 && d.length <= 15 ? d : '';
  }
  if (d.startsWith('0')) return '';
  if (d.length === 10) d = `1${d}`;
  return d.length >= 8 && d.length <= 15 ? d : '';
}

// "+1 301-555-0123" for US numbers; "+234 802 555 0123" style for others, so a long number is easy
// to check by eye.
export function fmtPhone(digits) {
  const d = String(digits || '');
  if (!d) return '';
  if (d.length === 11 && d.startsWith('1')) return `+1 ${d.slice(1, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
  const cc = ccOf(d) || d.slice(0, Math.min(3, d.length - 6));
  const rest = d.slice(cc.length);
  if (cc === '44' && rest.length === 10) return `+44 ${rest.slice(0, 4)} ${rest.slice(4)}`;
  const parts = [];
  for (let i = 0; i < rest.length;) {
    const left = rest.length - i;
    const n = left === 4 ? 4 : left <= 5 ? left : 3;
    parts.push(rest.slice(i, i + n));
    i += n;
  }
  return `+${cc} ${parts.join(' ')}`;
}

// With no number, WhatsApp and the text app ask who to send to. With one, they open that chat.
export const whatsAppUrl = (text, phone = '') => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
// "sms:NUMBER?&body=" opens the text app with the message filled in on both Android and iPhone.
export const smsUrl = (text, phone = '') => `sms:${phone ? `+${phone}` : ''}?&body=${encodeURIComponent(text)}`;

// Saved people and the last app used live on this phone only, never in the database, and go when
// the person signs out.
const SEND_KEY = 'sla-send-to';
export const MAX_PEOPLE = 8;
export function loadSendPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(SEND_KEY) || 'null');
    if (v && Array.isArray(v.people)) {
      const people = v.people
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && /^\d{8,15}$/.test(p.phone || ''))
        .slice(0, MAX_PEOPLE);
      return { people, app: v.app === 'sms' ? 'sms' : 'wa', last: people.some((p) => p.id === v.last) ? v.last : '' };
    }
  } catch { /* storage blocked or bad data */ }
  return { people: [], app: 'wa', last: '' };
}
export function saveSendPrefs(prefs) {
  try { localStorage.setItem(SEND_KEY, JSON.stringify(prefs)); } catch { /* storage blocked */ }
}
export function forgetSendPrefs() {
  try { localStorage.removeItem(SEND_KEY); } catch { /* storage blocked */ }
}
