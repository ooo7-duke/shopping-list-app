import { fmtQty } from './format.js';

export const HEADS_UP_MAX_LINES = 15;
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
