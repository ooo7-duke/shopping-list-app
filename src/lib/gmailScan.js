// A manual scan of the signed-in person's Gmail. Only a short-lived, read-only token is used.
// GET requests do not change the message's read or unread state.
import backend from '../data/backend.js';
import { DEMO_MODE } from './config.js';
import { fetchInbox } from './emailReceipts.js';
import { isReceiptCandidate, isExpenseCandidate, squish } from './emailCandidates.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const RECEIPT_QUERY = 'newer_than:30d {receipt invoice "order confirmation" "payment confirmation" hotel flight taxi rideshare printing "office supplies"}';
// Trip expenses: Gmail's own Purchases and Reservations sorting, plus the words travel
// companies use when they don't say "receipt" (an airline's "You're going to Las Vegas").
const TRAVEL_QUERY = 'newer_than:1y -category:promotions {category:reservations category:purchases receipt invoice folio itinerary "e-ticket" "boarding pass" reservation booking "confirmation number" "you\'re going" airfare airline flight hotel resort airbnb taxi rideshare uber lyft "ride receipt" from:rideempower.com "car rental" "rental car" parking restaurant registration conference expo printing "office supplies" caesars horseshoe}';
const FILE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif))$/i;
const MAX_FILE = 4_300_000;
const DISMISSED = 'sla-gmail-dismissed';

const dismissedIds = () => { try { return JSON.parse(localStorage.getItem(DISMISSED) || '[]'); } catch { return []; } };
export function dismissGmail(id) {
  try { localStorage.setItem(DISMISSED, JSON.stringify([...new Set([...dismissedIds(), id])].slice(-300))); } catch { /* storage blocked */ }
}
export function restoreGmail(id) {
  try { localStorage.setItem(DISMISSED, JSON.stringify(dismissedIds().filter((x) => x !== id))); } catch { /* storage blocked */ }
}

const base64 = (s) => String(s || '').replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s || '').length / 4) * 4, '=');
export function decodeGmailText(data) {
  if (!data) return '';
  try { return new TextDecoder().decode(Uint8Array.from(atob(base64(data)), (c) => c.charCodeAt(0))); }
  catch { return ''; }
}

const partsOf = (part) => [part, ...(part.parts || []).flatMap(partsOf)];
export function gmailMessage(raw, files = []) {
  const parts = partsOf(raw.payload || {});
  const header = (name) => raw.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value || '';
  const plain = parts.find((p) => p.mimeType === 'text/plain' && p.body?.data);
  const html = parts.find((p) => p.mimeType === 'text/html' && p.body?.data);
  const htmlText = html ? new DOMParser().parseFromString(decodeGmailText(html.body.data)
    .replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, ': ')
    .replace(/<br\s*\/?\s*>|<\/(?:p|div|tr|li|h[1-6])\s*>/gi, '\n$&'), 'text/html').body.textContent : '';
  return {
    id: `gmail:${raw.id}`, gmail: true, from: header('from'), subject: header('subject'),
    date: Number(raw.internalDate) || Date.now(),
    text: squish(plain ? decodeGmailText(plain.body.data) : htmlText || raw.snippet || '').slice(0, 40_000),
    pdfs: files, files: [],
  };
}

async function getJson(url, token) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) {
    if (r.status === 403) throw new Error('Gmail access was denied. The Gmail API may need to be enabled for this app.');
    if (r.status === 401) throw new Error('Gmail permission expired. Tap Scan Email to grant access again.');
    throw new Error(`Couldn't scan Gmail (${r.status}). Try again.`);
  }
  return r.json();
}

async function readMessage(id, token, travel) {
  const raw = await getJson(`${API}/${encodeURIComponent(id)}?format=full`, token);
  const candidate = gmailMessage(raw, partsOf(raw.payload || {}).filter((p) => p.filename).map((p) => ({ name: p.filename })));
  if (!(travel ? isExpenseCandidate(candidate) : isReceiptCandidate(candidate))) return null;
  const attachments = partsOf(raw.payload || {}).filter((p) => FILE_TYPES.test(p.mimeType || '') && p.filename && p.body?.size <= MAX_FILE).slice(0, 2);
  let room = MAX_FILE;
  const files = [];
  for (const p of attachments) {
    if (p.body.size > room) continue;
    const body = p.body.data ? p.body : await getJson(`${API}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(p.body.attachmentId)}`, token);
    if (!body.data) continue;
    room -= p.body.size;
    files.push({ name: p.filename, type: p.mimeType, data: base64(body.data) });
  }
  return gmailMessage(raw, files);
}

// Older saved expenses have an email ID but no saved copy of the message.
// Fetching one message by ID is read-only and does not mark it as read.
export async function getPersonalGmailMessage(emailId) {
  if (!/^gmail:[a-zA-Z0-9_-]+$/.test(emailId || '')) throw new Error('No Gmail message ID is available.');
  const token = await backend.gmailAccessToken();
  const raw = await getJson(`${API}/${encodeURIComponent(emailId.slice(6))}?format=full`, token);
  return gmailMessage(raw);
}

export async function scanPersonalGmail(travel = false) {
  if (DEMO_MODE) return [];
  const token = await backend.gmailAccessToken();
  const search = await getJson(`${API}?q=${encodeURIComponent(travel ? TRAVEL_QUERY : RECEIPT_QUERY)}&maxResults=${travel ? 100 : 30}`, token);
  const dismissed = new Set(dismissedIds());
  const messages = (search.messages || []).filter((m) => !dismissed.has(`gmail:${m.id}`));
  const results = [];
  // Keep the number of simultaneous Gmail requests small, especially on a phone.
  for (let i = 0; i < messages.length; i += 4) {
    results.push(...(await Promise.all(messages.slice(i, i + 4).map((m) => readMessage(m.id, token, travel)))).filter(Boolean));
  }
  return results;
}

// Start Gmail while the button tap can still open Google's permission window.
// The forwarded queue is independent, so one source can succeed if the other fails.
export async function scanBothEmailSources({ travel = false } = {}) {
  const [gmail, forwarded] = await Promise.allSettled([scanPersonalGmail(travel), fetchInbox()]);
  return {
    gmail: gmail.status === 'fulfilled' ? gmail.value : [],
    forwarded: forwarded.status === 'fulfilled' ? forwarded.value : null,
    errors: [
      ...(gmail.status === 'rejected' ? [`Gmail: ${gmail.reason?.message || 'Scan failed.'}`] : []),
      ...(forwarded.status === 'rejected' ? [`Forwarded inbox: ${forwarded.reason?.message || 'Scan failed.'}`] : []),
    ],
  };
}

// User-initiated, paged retailer search; no broad mailbox sweep, no background token.
export async function scanRetailerGmail({retailer,from,to,pageToken}){
  if(DEMO_MODE)return {messages:[],nextPageToken:null};
  const { retailerSender,checkDateRange }=await import('./retailerHistory.js');
  checkDateRange(from,to);
  const domain=retailer==='Amazon'?'amazon.com':retailer==='Walmart'?'walmart.com':null;
  if(!domain)throw Error('Choose Amazon or Walmart.');
  const end=new Date(to+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+2);
  const start=new Date(from+'T12:00:00Z');start.setUTCDate(start.getUTCDate()-1);
  const dateQuery=d=>d.toISOString().slice(0,10).replaceAll('-','/');
  const q=`from:${domain} after:${dateQuery(start)} before:${dateQuery(end)} -category:promotions {receipt invoice "delivered" "order confirmation" "picked up" "order total" "your order"}`;
  const token=await backend.gmailAccessToken();
  const params=new URLSearchParams({q,maxResults:'30',...(pageToken?{pageToken}:{})});
  const search=await getJson(API+'?'+params,token);
  const messages=[];
  const ids=search.messages||[];
  for(let i=0;i<ids.length;i+=4){
    // Metadata only until a specific receipt is selected for reading.
    const records=await Promise.all(ids.slice(i,i+4).map(m=>getJson(API+'/'+encodeURIComponent(m.id)+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject',token)));
    for(const raw of records){
      const m=gmailMessage(raw);
      if(retailerSender(m.from)===retailer&&!/\b(refund(?:ed)?|cancel(?:led|ed|lation)?|return(?:ed)?)\b/i.test(m.subject))messages.push(m);
    }
  }
  return {messages,nextPageToken:search.nextPageToken||null};
}
export async function readRetailerGmailMessage(message,retailer){
  const {retailerSender}=await import('./retailerHistory.js');
  if(!/^gmail:[a-zA-Z0-9_-]+$/.test(message?.id||'')||retailerSender(message.from)!==retailer)throw Error('Choose a verified retailer email.');
  const token=await backend.gmailAccessToken();
  const full=await readMessage(message.id.slice(6),token,false);
  if(!full||retailerSender(full.from)!==retailer)throw Error('No receipt confirmed in that retailer message.');
  return full;
}
