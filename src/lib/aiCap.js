// Daily limit on AI reads: each signed-in person may have Gemini read up to 30 receipts, PDFs,
// trip receipts, emailed receipts or product photos in any 24 hours. Gemini's free tier is
// shared by everyone using the app, so one busy person (or a shared link) can't use it all up.
// The count lives in Firestore at aiUsage/{uid}, and the Firestore rules refuse any write that
// goes past the limit or restarts the 24 hours early. Sorting item names isn't counted: it sends
// only names, in small batches, and the list must keep working when the limit is reached.
import { DEMO_MODE } from './config.js';
import { verifyAiAppCheck } from './aiAppCheck.js';

export const AI_DAILY_LIMIT = 30;
export const AI_WINDOW_MS = 24 * 60 * 60 * 1000;
const DEMO_KEY = 'sla-ai-reads';

export class AiCapError extends Error {
  constructor(resetAt) {
    super('ai-cap');
    this.code = 'ai-cap';
    this.resetAt = resetAt;
  }
}

/**
 * What the next read does with the person's usage record `{ start, count }` (start in ms):
 * 'reset' starts a new 24 hours at 1, 'add' counts one more, 'full' means the limit is reached.
 */
export function decideAiRead(usage, now = Date.now(), limit = AI_DAILY_LIMIT) {
  const start = Number(usage?.start) || 0;
  if (!start || start + AI_WINDOW_MS <= now) return { action: 'reset' };
  const count = Number(usage?.count) || 0;
  if (count >= limit) return { action: 'full', resetAt: start + AI_WINDOW_MS };
  return { action: 'add', count: count + 1 };
}

// The other choice when Google's clock disagrees with the phone's: a new 24 hours instead of
// one more read, or one more read (if any are left) instead of a new 24 hours.
export function flipped(d, usage, limit = AI_DAILY_LIMIT) {
  if (d.action !== 'reset') return { action: 'reset' };
  const count = Number(usage?.count) || 0;
  if (!usage?.start) return { action: 'reset' };
  if (count >= limit) return { action: 'full', resetAt: usage.start + AI_WINDOW_MS };
  return { action: 'add', count: count + 1 };
}

/** Plain message for a reached limit, with the time more reads open up. */
export function aiCapMessage(resetAt, now = Date.now()) {
  const when = new Date(resetAt);
  const time = when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = new Date(now).toDateString() === when.toDateString();
  return `You've reached today's limit of ${AI_DAILY_LIMIT} AI reads. More are available after ${time}${sameDay ? '' : ' tomorrow'}.`;
}

function demoTake(now) {
  let usage = null;
  try { usage = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch { /* storage blocked */ }
  const d = decideAiRead(usage, now);
  if (d.action === 'full') throw new AiCapError(d.resetAt);
  const next = d.action === 'reset' ? { start: now, count: 1 } : { start: usage.start, count: d.count };
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(next)); emitAiUsage(); } catch { /* storage blocked */ }
}

/**
 * Counts one AI read for the signed-in person, or throws AiCapError when today's limit is
 * reached. Call it once per read, before asking Gemini.
 */
export async function takeAiRead(app) {
  const now = Date.now();
  if (DEMO_MODE || !app) return demoTake(now);
  // Verify genuine app attestation before reserving an AI read. A failed
  // preflight therefore cannot consume the user's daily application allowance.
  await verifyAiAppCheck(app);
  const { getAuth } = await import('firebase/auth');
  const { getFirestore, doc, runTransaction, serverTimestamp } = await import('firebase/firestore');
  const uid = getAuth(app).currentUser?.uid;
  if (!uid) return; // signed out: Gemini refuses the read anyway
  const db = getFirestore(app);
  const ref = doc(db, 'aiUsage', uid);
  const write = (prefer) => runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists() ? snap.data() : null;
    const usage = data ? { start: data.start?.toMillis?.() || 0, count: data.count } : null;
    let d = decideAiRead(usage, Date.now());
    // The phone's clock can disagree with Google's near the end of the 24 hours. When the
    // first try is refused, the other choice is tried once.
    if (prefer === 'flip') d = flipped(d, usage);
    if (d.action === 'full') throw new AiCapError(d.resetAt);
    if (d.action === 'reset') tx.set(ref, { start: serverTimestamp(), count: 1 });
    else tx.update(ref, { count: d.count });
  });
  try {
    await write();
  } catch (e) {
    if (e instanceof AiCapError) throw e;
    if (String(e?.code || '').replace(/^firestore\//, '') !== 'permission-denied') throw e;
    await write('flip');
  }
}

// Display the exact same per-user counter enforced by the app's transaction and rules.
// A window ends 24 hours after its first counted read, not at midnight.
export function describeAiUsage(usage, now=Date.now(), limit=AI_DAILY_LIMIT){
  const start=Number(usage?.start)||0;
  const active=start>0&&start+AI_WINDOW_MS>now;
  const used=active?Math.max(0,Math.min(limit,Number(usage?.count)||0)):0;
  return {limit,used,remaining:limit-used,resetAt:active?start+AI_WINDOW_MS:null};
}
export const AI_USAGE_EVENT='sla-ai-usage-changed';
function emitAiUsage(){if(typeof window!=='undefined')window.dispatchEvent(new Event(AI_USAGE_EVENT));}
export async function watchAiUsage(app,onData,onError){
  if(DEMO_MODE||!app){
    const read=()=>{try{onData({usage:JSON.parse(localStorage.getItem(DEMO_KEY)||'null'),cached:false});}catch(e){onError(e);}};
    read();window.addEventListener(AI_USAGE_EVENT,read);window.addEventListener('storage',read);
    return ()=>{window.removeEventListener(AI_USAGE_EVENT,read);window.removeEventListener('storage',read);};
  }
  const {getAuth}=await import('firebase/auth');
  const {getFirestore,doc,onSnapshot}=await import('firebase/firestore');
  const uid=getAuth(app).currentUser?.uid;
  if(!uid){onError(Error('Sign in to view your AI usage.'));return ()=>{};}
  return onSnapshot(doc(getFirestore(app),'aiUsage',uid),{includeMetadataChanges:true},snap=>{
    const d=snap.exists()?snap.data():null;
    // Do not imply a cached missing record is a verified zero.
    if(!d&&snap.metadata.fromCache){onData({usage:null,cached:true,unknown:true});return;}
    onData({usage:d?{start:d.start?.toMillis?.()||0,count:d.count}:null,cached:snap.metadata.fromCache||snap.metadata.hasPendingWrites});
  },onError);
}
