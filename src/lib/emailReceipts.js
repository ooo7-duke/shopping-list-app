// Fetches receipts forwarded to the app's inbox (netlify/functions/receipts-inbox.mjs) for the
// signed-in person, and tells the server once each one is saved or dismissed.
// The demo has no inbox, so it shows no emails.
import backend from '../data/backend.js';
import { DEMO_MODE } from './config.js';

const URL_ = '/.netlify/functions/receipts-inbox';
export async function fetchInbox() {
  // The demo has no real inbox. The layout check page may leave sample emails on this device.
  if (DEMO_MODE) return { configured: true, eligible: true, email: 'demo@example.com', items: demoInbox().filter((m) => !m.dismissedReason) };
  const token = await backend.idToken?.();
  if (!token) return { configured: false, items: [] };
  const r = await fetch(URL_, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) return { configured: false, missing: true, items: [] }; // function not deployed here yet
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Couldn't check for emailed receipts (${r.status}).`);
  return data;
}

// One waiting email with its PDF and photo attachments. The list leaves the attachments out,
// since a few phone photos would be too large for one answer.
export async function fetchInboxItem(id) {
  if (DEMO_MODE) return demoInbox().find((m) => m.id === id) || null;
  const token = await backend.idToken?.();
  const r = await fetch(`${URL_}?id=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${token}` } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Couldn't open that emailed receipt (${r.status}).`);
  return data.item || null;
}

// Gets an email ready for the AI reader: fetches its attachments when the list left them out,
// and shrinks a phone photo to the size the reader takes. Each attachment comes back as
// { name, type, data } in base64.
export async function withAttachments(m) {
  let full = m;
  if ((m.files || []).length && !(m.pdfs || []).length) full = { ...m, ...((await fetchInboxItem(m.id)) || {}) };
  const { compressImage, toReadableImage } = await import('./receipts.js');
  const pdfs = [];
  for (const p of full.pdfs || []) {
    const type = p.type || 'application/pdf';
    if (!type.startsWith('image/')) { pdfs.push({ ...p, type }); continue; }
    try {
      const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
      const file = await toReadableImage(new File([bytes], p.name || 'receipt.jpg', { type }));
      const dataUrl = await compressImage(file);
      pdfs.push({ name: p.name, type: 'image/jpeg', data: dataUrl.split(',')[1] });
    } catch (e) { console.error(e); }
  }
  return { ...full, pdfs };
}

const DEMO_INBOX = 'sla-demo-inbox';
function demoInbox() {
  try { return JSON.parse(localStorage.getItem(DEMO_INBOX) || '[]'); } catch { return []; }
}

// Only changes the app's forwarded-receipt queue, never the original Gmail message.
export async function reviewInbox(id, action, reason) {
  if (DEMO_MODE) {
    localStorage.setItem(DEMO_INBOX, JSON.stringify(demoInbox().map((m) => m.id !== id ? m
      : action === 'restore' ? { ...m, dismissedReason: '', routing: '' }
      : reason === 'not-travel' ? { ...m, routing: 'not-travel' }
      : { ...m, dismissedReason: reason })));
    return;
  }
  const token = await backend.idToken?.();
  const r = await fetch(`${URL_}?id=${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action, reason }),
  });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error || 'Could not update the emailed receipt. Try again.');
  }
}

export async function ackInbox(id) {
  if (DEMO_MODE) {
    try { localStorage.setItem(DEMO_INBOX, JSON.stringify(demoInbox().filter((m) => m.id !== id))); } catch { /* blocked */ }
    return;
  }
  const token = await backend.idToken?.();
  await fetch(`${URL_}?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
}

// Deleting an account: every emailed receipt still waiting for this person is removed.
export async function clearInbox() {
  if (DEMO_MODE) return;
  const token = await backend.idToken?.();
  if (!token) return;
  const r = await fetch(`${URL_}?all=1`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  // 404: the inbox isn't set up on this site, so nothing is waiting.
  if (!r.ok && r.status !== 404) throw new Error(`Couldn't remove your waiting emailed receipts (${r.status}).`);
}

// What each email was read as, kept on this device so an email waiting for a check isn't
// sent to the AI again every time the page opens.
const CACHE = 'sla-email-reads-2'; // -2: reads now include photo attachments
export function cachedRead(id) {
  try { return JSON.parse(localStorage.getItem(CACHE) || '{}')[id] || null; } catch { return null; }
}
export function cacheRead(id, res) {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE) || '{}');
    all[id] = res;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 150))) delete all[k];
    localStorage.setItem(CACHE, JSON.stringify(all));
  } catch { /* storage full or blocked */ }
}
export function dropRead(id) {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE) || '{}');
    delete all[id];
    localStorage.setItem(CACHE, JSON.stringify(all));
  } catch { /* storage blocked */ }
}

// Emails the person pulled back from the skipped list. They stay in the list to include or
// exclude even when the word check or the AI reader says they aren't receipts.
const KEPT = 'sla-email-kept';
export function keptIds() {
  try { return JSON.parse(localStorage.getItem(KEPT) || '[]'); } catch { return []; }
}
export function keepId(id) {
  try { localStorage.setItem(KEPT, JSON.stringify([...new Set([...keptIds(), id])].slice(-100))); } catch { /* storage blocked */ }
}
export function dropKept(id) {
  try { localStorage.setItem(KEPT, JSON.stringify(keptIds().filter((x) => x !== id))); } catch { /* storage blocked */ }
}
