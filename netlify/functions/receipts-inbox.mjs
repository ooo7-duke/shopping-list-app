// Holds receipts forwarded to the app's Gmail inbox until the right person's app picks them up.
//
// POST (from the Google Apps Script in docs/apps-script/receipts-forwarder.gs, which runs in
//   loye10shopping@gmail.com): { household, messages: [{ id, sender, auth, from, subject, date, text, pdfs, tooBig }] }
//   household lists the Gmail addresses whose receipts the inbox takes. Only a fingerprint of
//   each (SHA-256) is kept here, so the list itself is stored nowhere but the script.
//   A message is kept only when the script proved, from Gmail's own authentication results,
//   that a household member sent it (auth "pass", sender = that member). Everything else is
//   dropped without being stored. The server can't check Gmail's results itself: it trusts
//   the script, which is the only caller that knows the secret.
//   where pdfs holds the PDF and photo attachments as { name, type, data } (data in base64).
//   with the header x-inbox-secret. The secret lives only in the script's properties and in the
//   Netlify setting RECEIPTS_INBOX_SECRET. Each message is filed under its forwarder's address.
// GET (from the app, signed in): the waiting receipts for the signed-in Google address only,
//   without attachment data (a few phone photos would pass the size limit for one answer);
//   GET ?id= returns one waiting receipt with its attachments.
// PATCH ?id= (signed in): route a non-travel receipt to Receipts, or dismiss a duplicate
// or other receipt with a reason. Restore reverses a dismissal while the archived copy exists.
// DELETE ?id= (from the app, signed in): the app saved or dismissed that receipt. A marker is
//   kept so the same email is never handed over twice.
//
// Mail from an address that never signs in is never shown to anyone and is removed after
// KEEP_DAYS. The server can't write to the household's list; the app does that itself.
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { signedIn } from '../lib/auth.mjs';
import { canonicalEmail, isForwardingConfirmation, keyPart, looksLikeReceipt } from '../../src/lib/inbox.js';
import { isReceiptCandidate } from '../../src/lib/emailCandidates.js';

const KEEP_DAYS = 30;
const MAX_TEXT = 60_000;
const MAX_FILE = 5_800_000; // base64 characters, about 4.3 MB: a phone photo, under the 6 MB request limit
const FILE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif))$/i;
const MAX_PER_PERSON = 100;

const fingerprint = (email) => createHash('sha256').update(`receipts-inbox:${canonicalEmail(email)}`).digest('hex');
async function household(store) {
  return new Set((await store.get('config/household', { type: 'json' }).catch(() => null))?.members || []);
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function secretOk(req) {
  const want = process.env.RECEIPTS_INBOX_SECRET || '';
  const got = req.headers.get('x-inbox-secret') || '';
  if (want.length < 16 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

async function prune(store) {
  const cutoff = Date.now() - KEEP_DAYS * 864e5;
  for (const prefix of ['pending/', 'dismissed/']) {
    const { blobs } = await store.list({ prefix });
    for (const b of blobs) {
      const m = await store.get(b.key, { type: 'json' }).catch(() => null);
      if (!m || (m.dismissedAt || m.receivedAt || 0) < cutoff) await store.delete(b.key);
    }
  }
}

// PDFs and receipt photos, at most two per email, within the size limit.
function cleanFiles(list) {
  let total = 0;
  return (Array.isArray(list) ? list : [])
    .map((p) => ({ name: String(p?.name || 'receipt').slice(0, 120), type: String(p?.type || 'application/pdf').toLowerCase(), data: p?.data }))
    .filter((p) => typeof p.data === 'string' && p.data.length <= MAX_FILE && FILE_TYPES.test(p.type) && (total += p.data.length) <= MAX_FILE)
    .slice(0, 2);
}

// The list answer leaves out attachment data and says which attachments wait.
const listed = (m) => {
  const { pdfs, ...rest } = m;
  return { ...rest, files: (pdfs || []).map((p) => ({ name: p.name, type: p.type || 'application/pdf' })) };
};

export default async (req) => {
  const store = getStore({ name: 'receipts-inbox', consistency: 'strong' });

  if (req.method === 'POST') {
    if (!secretOk(req)) return json({ error: 'Not allowed' }, 403);
    const body = await req.json().catch(() => ({}));
    if (Array.isArray(body.household)) {
      const members = [...new Set(body.household.map(canonicalEmail).filter(Boolean))].slice(0, 10).map(fingerprint);
      await store.setJSON('config/household', { members, at: Date.now() });
    }
    const members = await household(store);
    const msgs = Array.isArray(body.messages) ? body.messages.slice(0, 50) : [];
    let filed = 0;
    let notHousehold = 0;
    let skipped = 0;
    let notReceipts = 0;
    let full = 0;
    for (const m of msgs) {
      const id = keyPart(m.id);
      const who = canonicalEmail(m.sender);
      if (!id || isForwardingConfirmation(m.from)) { skipped++; continue; }
      // Only mail Gmail proved came from someone in the household. Nothing else is stored.
      if (m.auth !== 'pass' || !who || !members.has(fingerprint(who))) { notHousehold++; continue; }
      // Mail that can't be a receipt (when all mail is forwarded, most of it) is never stored.
      if (!looksLikeReceipt(m) || !isReceiptCandidate(m)) { notReceipts++; continue; }
      if (await store.get(`done/${id}`) || await store.get(`pending/${keyPart(who)}/${id}`)) { skipped++; continue; }
      const { blobs } = await store.list({ prefix: `pending/${keyPart(who)}/` });
      if (blobs.length >= MAX_PER_PERSON) { full++; continue; }
      const pdfs = cleanFiles(m.pdfs);
      const tooBig = (Array.isArray(m.tooBig) ? m.tooBig : []).slice(0, 5).map((n) => String(n || '').slice(0, 120));
      await store.setJSON(`pending/${keyPart(who)}/${id}`, {
        id, forwarder: who, from: String(m.from || '').slice(0, 200), subject: String(m.subject || '').slice(0, 300),
        date: Number(m.date) || null, text: String(m.text || '').slice(0, MAX_TEXT), pdfs, tooBig, receivedAt: Date.now(),
      });
      filed++;
    }
    await prune(store).catch(() => {});
    // Too many waiting: answer with an error so the script doesn't label the email as sent and
    // tries it again on a later run, instead of dropping it without a word.
    if (full) return json({ error: 'Too many emails waiting', filed, skipped, notReceipts, notHousehold, full }, 429);
    return json({ ok: true, filed, skipped, notReceipts, notHousehold });
  }

  const user = await signedIn(req).catch(() => null);
  if (!user?.email || !user.emailVerified) return json({ error: 'Sign in first' }, 401);
  const mine = `pending/${keyPart(canonicalEmail(user.email))}/`;

  if (req.method === 'GET') {
    const one = keyPart(new URL(req.url).searchParams.get('id'));
    if (one) {
      const m = await store.get(`done/${one}`) ? null : await store.get(`${mine}${one}`, { type: 'json' }).catch(() => null);
      return m ? json({ item: m }) : json({ error: 'That email is no longer waiting.' }, 404);
    }
    const { blobs } = await store.list({ prefix: mine });
    const items = (await Promise.all(blobs.map(async (b) => {
      const id = b.key.slice(mine.length);
      if (await store.get(`done/${id}`)) return null;
      return store.get(b.key, { type: 'json' }).catch(() => null);
    }))).filter(Boolean)
      .sort((a, b) => (a.date || a.receivedAt) - (b.date || b.receivedAt));
    // eligible: this person is in the household the inbox serves. The app shows the
    // forwarding steps only to them; everyone else adds receipts by photo or file.
    const eligible = (await household(store)).has(fingerprint(user.email));
    return json({ configured: !!process.env.RECEIPTS_INBOX_SECRET, eligible, email: user.email, items: items.map(listed) });
  }

  if (req.method === 'PATCH') {
    const id = keyPart(new URL(req.url).searchParams.get('id'));
    const { action, reason } = await req.json().catch(() => ({}));
    if (!id || !['dismiss', 'restore'].includes(action)) return json({ error: 'Invalid receipt action' }, 400);
    const key = mine + id;
    const archive = `dismissed/${keyPart(canonicalEmail(user.email))}/${id}`;
    const done = `done/${id}`;
    const owner = fingerprint(user.email);
    if (action === 'restore') {
      const marker = await store.get(done, { type: 'json' });
      const saved = await store.get(archive, { type: 'json' });
      if (marker?.owner === owner && saved && ['duplicate', 'other'].includes(marker.reason)) {
        const { dismissedAt, dismissedReason, ...original } = saved;
        await store.setJSON(key, original);
        await store.delete(done);
        await store.delete(archive);
        return json({ ok: true });
      }
      const pending = await store.get(key, { type: 'json' });
      if (!marker && pending?.routing === 'not-travel') {
        const { routing, routedAt, ...original } = pending;
        await store.setJSON(key, original);
        return json({ ok: true });
      }
      return json({ error: 'This receipt is no longer available to restore.' }, 409);
    }
    if (!['duplicate', 'not-travel', 'other'].includes(reason)) return json({ error: 'Choose a dismissal reason.' }, 400);
    const pending = await store.get(key, { type: 'json' });
    if (!pending || await store.get(done)) return json({ error: 'This receipt is no longer waiting.' }, 409);
    if (reason === 'not-travel') {
      await store.setJSON(key, { ...pending, routing: reason, routedAt: Date.now() });
    } else {
      const at = Date.now();
      await store.setJSON(archive, { ...pending, dismissedAt: at, dismissedReason: reason });
      await store.setJSON(done, { at, owner, reason });
      await store.delete(key);
    }
    return json({ ok: true });
  }

  if (req.method === 'DELETE') {
    // ?all=1: the person is deleting their account, so every email waiting for them goes too.
    if (new URL(req.url).searchParams.get('all') === '1') {
      const { blobs } = await store.list({ prefix: mine });
      for (const b of blobs) await store.delete(b.key);
      const { blobs: archived } = await store.list({ prefix: `dismissed/${keyPart(canonicalEmail(user.email))}/` });
      for (const b of archived) await store.delete(b.key);
      return json({ ok: true, removed: blobs.length + archived.length });
    }
    const id = keyPart(new URL(req.url).searchParams.get('id'));
    if (!id) return json({ error: 'Which receipt?' }, 400);
    // Only this person's own waiting receipts can be marked done.
    if (!(await store.get(`${mine}${id}`))) return json({ ok: true });
    await store.setJSON(`done/${id}`, { at: Date.now() });
    await store.delete(`${mine}${id}`);
    return json({ ok: true });
  }

  return json({ error: 'Not allowed' }, 405);
};
