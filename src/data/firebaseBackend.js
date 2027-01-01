// Firestore + Google sign-in backend.
import { initializeApp } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut as fbSignOut, deleteUser, reauthenticateWithPopup,
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, addDoc, updateDoc, deleteDoc, getDoc, onSnapshot, query, where,
  orderBy, limit, writeBatch, runTransaction, deleteField, arrayUnion, getDocs, getDocsFromServer,
} from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseConfig, RECAPTCHA_SITE_KEY } from '../lib/config.js';
import { forgetSendPrefs } from '../lib/headsUp.js';
import { registerAiAppCheck } from '../lib/aiAppCheck.js';

let app;
let auth;
let db;

export function init() {
  if (app) return { app, auth, db };
  app = initializeApp(firebaseConfig);
  if (RECAPTCHA_SITE_KEY) {
    if (location.hostname === 'localhost') self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    const appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
    registerAiAppCheck(app, appCheck);
  }
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  getRedirectResult(auth).catch(() => {});
  return { app, auth, db };
}

export const getApp = () => init().app;

const userFrom = (u) => (u ? { uid: u.uid, name: u.displayName || u.email, email: (u.email || '').toLowerCase(), photo: u.photoURL || '' } : null);

export function onAuth(cb) {
  init();
  return onAuthStateChanged(auth, (u) => cb(userFrom(u)));
}

export async function signIn() {
  init();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' }); // always show the Google account picker
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
    } else if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') {
      throw e;
    }
  }
}

export const signOut = () => { forgetSendPrefs(); gmailGrant = null; return fbSignOut(auth); };
export const idToken = async () => { init(); return auth.currentUser ? auth.currentUser.getIdToken() : null; };

// A short-lived, read-only Gmail token obtained only when the person taps Scan Email.
// It stays in memory and is never stored with the shopping list or sent to our server.
let gmailGrant = null;
export async function gmailAccessToken() {
  init();
  if (!auth.currentUser) throw new Error('Sign in before scanning Gmail.');
  if (gmailGrant?.uid === auth.currentUser.uid && gmailGrant.expires > Date.now()) return gmailGrant.token;
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/gmail.readonly');
  provider.setCustomParameters({ login_hint: auth.currentUser.email, prompt: 'consent' });
  let result;
  try { result = await reauthenticateWithPopup(auth.currentUser, provider); }
  catch (e) {
    if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') throw new Error('Gmail scan canceled.');
    if (e?.code === 'auth/popup-blocked') throw new Error('Allow the Google permission window, then tap Scan Email again.');
    throw e;
  }
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error('Google did not grant read-only Gmail access.');
  gmailGrant = { uid: auth.currentUser.uid, token, expires: Date.now() + 45 * 60_000 };
  return token;
}

const snapList = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

export function subscribeAccounts(user, cb) {
  const q = query(collection(db, 'accounts'), where('memberUids', 'array-contains', user.uid));
  return onSnapshot(q, (s) => cb(snapList(s)), () => cb([]));
}

export async function createAccount({ name, type, categories }, user) {
  const ref = await addDoc(collection(db, 'accounts'), {
    name, type, categories,
    members: { [user.uid]: { role: 'owner', name: user.name, email: user.email, photo: user.photo } },
    memberUids: [user.uid],
    settings: { lookaheadDays: 10 },
    createdAt: Date.now(),
    createdBy: user.uid,
  });
  return ref.id;
}

export const updateAccount = (id, patch) => updateDoc(doc(db, 'accounts', id), patch);

export async function removeMember(account, uid) {
  await updateDoc(doc(db, 'accounts', account.id), {
    [`members.${uid}`]: deleteField(),
    memberUids: account.memberUids.filter((u) => u !== uid),
  });
}

const LIMITS = { purchases: 5000, receipts: 5000 };
const ORDER = { purchases: 'purchasedAt', receipts: 'date' };

// A listener that errors stops for good. Right after a list is created, the server can refuse
// the first read before it sees the new list, which left the screen empty until a reload.
// So retry a few times, waiting longer each time, before reporting the error.
export function subscribe(accountId, coll, cb, onError) {
  let q = collection(db, 'accounts', accountId, coll);
  if (ORDER[coll]) q = query(q, orderBy(ORDER[coll], 'desc'), limit(LIMITS[coll]));
  let unsub = () => {};
  let timer;
  let stopped = false;
  const start = (attempt) => {
    unsub = onSnapshot(q, (s) => cb(snapList(s)), (e) => {
      if (stopped) return;
      if (attempt < 5) { timer = setTimeout(() => start(attempt + 1), 500 * 2 ** attempt); return; }
      cb([]);
      onError?.(e);
    });
  };
  start(0);
  return () => { stopped = true; clearTimeout(timer); unsub(); };
}

export async function add(accountId, coll, data) {
  const ref = await addDoc(collection(db, 'accounts', accountId, coll), data);
  return ref.id;
}

export const update = (accountId, coll, id, patch) => updateDoc(doc(db, 'accounts', accountId, coll, id), patch);
export const remove = (accountId, coll, id) => deleteDoc(doc(db, 'accounts', accountId, coll, id));
export const newId = (accountId, coll) => doc(collection(db, 'accounts', accountId, coll)).id;

// expected is optional. A null expectation means the document must not exist yet.
export async function commit(accountId, ops) {
  const guarded = ops.filter((op) => op.expected !== undefined);
  if (guarded.length) {
    if (ops.length > 450) throw new Error('This receipt has too many lines to save at once.');
    const refFor = (op) => doc(db, 'accounts', accountId, op.coll, op.id);
    return runTransaction(db, async (transaction) => {
      const snapshots = await Promise.all(guarded.map((op) => transaction.get(refFor(op))));
      guarded.forEach((op, i) => {
        const before = snapshots[i].data();
        const matches = op.expected === null ? !before : before && Object.entries(op.expected)
          .every(([key, value]) => (before[key] ?? null) === (value ?? null));
        if (!matches) throw new Error('The list or purchase history changed. Review the receipt and try again.');
      });
      for (const op of ops) {
        if (op.type === 'check') continue;
        if (op.type === 'remove') transaction.delete(refFor(op));
        else if (op.type === 'update') transaction.update(refFor(op), op.data);
        else transaction.set(refFor(op), op.data);
      }
    });
  }
  for (let i = 0; i < ops.length; i += 450) {
    const b = writeBatch(db);
    for (const op of ops.slice(i, i + 450)) {
      const ref = doc(db, 'accounts', accountId, op.coll, op.id || newId(accountId, op.coll));
      if (op.type === 'remove') b.delete(ref);
      else if (op.type === 'update') b.update(ref, op.data);
      else b.set(ref, op.data);
    }
    await b.commit();
  }
}

export async function getDocData(accountId, coll, id) {
  const s = await getDoc(doc(db, 'accounts', accountId, coll, id));
  return s.exists() ? s.data() : null;
}

// Private to one person, not shared with a list: travel expense reports live under
// users/{uid}, which the security rules let only that person read or write.
export const MINE = ['expenseTrips', 'expenses', 'expenseImages'];

export function subscribeMine(uid, coll, cb, onError) {
  return onSnapshot(collection(db, 'users', uid, coll), (s) => cb(snapList(s)), (e) => { cb([]); onError?.(e); });
}
export const newMineId = (uid, coll) => doc(collection(db, 'users', uid, coll)).id;
export async function commitMine(uid, ops) {
  for (let i = 0; i < ops.length; i += 450) {
    const b = writeBatch(db);
    for (const op of ops.slice(i, i + 450)) {
      const ref = doc(db, 'users', uid, op.coll, op.id || newMineId(uid, op.coll));
      if (op.type === 'remove') b.delete(ref);
      else if (op.type === 'update') b.update(ref, op.data);
      else b.set(ref, op.data);
    }
    await b.commit();
  }
}
export async function getMine(uid, coll, id) {
  const s = await getDoc(doc(db, 'users', uid, coll, id));
  return s.exists() ? s.data() : null;
}

// Invites live in a top-level collection keyed by an auto id, holding the invitee's email.
// Each invite is written together with the list's daily count, which the security rules cap.
export const INVITES_PER_DAY = 20;
export async function createInvite(account, email, role, user) {
  const day = Math.floor(Date.now() / 864e5);
  const log = account.inviteLog || {};
  const n = log.day === day ? (Number(log.n) || 0) + 1 : 1;
  if (n > INVITES_PER_DAY) throw new Error(`A list can send ${INVITES_PER_DAY} invites a day. Try again tomorrow.`);
  const ref = doc(collection(db, 'invites'));
  const batch = writeBatch(db);
  batch.set(ref, {
    email: email.toLowerCase().trim(), role, accountId: account.id, accountName: account.name,
    invitedBy: user.name || '', invitedByUid: user.uid, createdAt: Date.now(),
  });
  batch.update(doc(db, 'accounts', account.id), { inviteLog: { day, n, last: ref.id } });
  try {
    await batch.commit();
  } catch (e) {
    if (e?.code === 'permission-denied') throw new Error("Couldn't send the invite. Check that this device's date and time are right, then try again.");
    throw e;
  }
}

export function subscribeMyInvites(user, cb) {
  if (!user.email) return () => {};
  const q = query(collection(db, 'invites'), where('email', '==', user.email));
  return onSnapshot(q, (s) => cb(snapList(s)), () => cb([]));
}

export function subscribeAccountInvites(accountId, cb) {
  // Filtering on invitedByUid lets the security rules approve this query without extra lookups.
  const q = query(collection(db, 'invites'), where('accountId', '==', accountId), where('invitedByUid', '==', auth.currentUser?.uid || ''));
  return onSnapshot(q, (s) => cb(snapList(s)), () => cb([]));
}

export async function acceptInvite(invite, user) {
  // Security rules check that this invite exists, matches the signed-in email,
  // and that the role written matches the invited role.
  // The invitee can't read the account yet, so arrayUnion adds them without knowing the list.
  const ref = doc(db, 'accounts', invite.accountId);
  await updateDoc(ref, {
    [`members.${user.uid}`]: { role: invite.role, name: user.name, email: user.email, photo: user.photo },
    memberUids: arrayUnion(user.uid),
    lastInvite: invite.id,
  });
  await deleteDoc(doc(db, 'invites', invite.id));
}

export const cancelInvite = (inviteId) => deleteDoc(doc(db, 'invites', inviteId));

// Deletes the signed-in person's account, as the app stores require. For each list:
// - if they are its only member, every item, purchase, receipt and photo in it is deleted,
//   then the list itself;
// - otherwise they leave it and the others keep it. If they were its only owner, the next
//   member becomes owner first, so the list is never left with nobody to manage it.
// Then their invites (sent and received) go, and finally their sign-in itself.
const SUBCOLLECTIONS = ['items', 'batches', 'purchases', 'receipts', 'receiptImages'];

async function wipeList(accountId) {
  for (const coll of SUBCOLLECTIONS) {
    const snap = await getDocs(collection(db, 'accounts', accountId, coll));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await deleteDoc(doc(db, 'accounts', accountId));
}

export async function deleteMyAccount(user, accounts) {
  init();
  const me = user.uid;
  for (const a of accounts) {
    const others = a.memberUids.filter((u) => u !== me);
    if (!others.length) { await wipeList(a.id); continue; }
    const otherOwner = others.some((u) => a.members?.[u]?.role === 'owner');
    if (a.members?.[me]?.role === 'owner' && !otherOwner) {
      const next = others[0];
      await updateDoc(doc(db, 'accounts', a.id), { [`members.${next}.role`]: 'owner' });
    }
    await updateDoc(doc(db, 'accounts', a.id), { [`members.${me}`]: deleteField(), memberUids: others });
  }
  for (const coll of MINE) {
    const snap = await getDocs(collection(db, 'users', me, coll)).catch(() => ({ docs: [] }));
    for (const d of snap.docs) await deleteDoc(d.ref);
  }
  const sent = await getDocs(query(collection(db, 'invites'), where('invitedByUid', '==', me)));
  const received = user.email ? await getDocs(query(collection(db, 'invites'), where('email', '==', user.email))) : { docs: [] };
  await Promise.all([...sent.docs, ...received.docs].map((d) => deleteDoc(d.ref)));
  try { localStorage.removeItem('sla-active-account'); } catch { /* storage unavailable */ }
  try {
    await deleteUser(auth.currentUser);
  } catch (e) {
    if (e?.code !== 'auth/requires-recent-login') throw e;
    // Firebase only deletes a sign-in made in the last few minutes, so confirm with Google once more.
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await reauthenticateWithPopup(auth.currentUser, provider);
    await deleteUser(auth.currentUser);
  }
}

// Explicit on-demand history read; do not use the limited receipt listener for deduplication.
export async function listReceiptHeaders(accountId) {
  const rows=snapList(await getDocsFromServer(query(collection(db,'accounts',accountId,'receipts'),limit(5001))));
  if(rows.length>5000)throw Error('More than 5,000 saved receipts. Import paused because duplicate checking would be incomplete.');
  return rows;
}
export async function listReceiptLines(accountId,receiptId) {
  const rows=snapList(await getDocsFromServer(query(collection(db,'accounts',accountId,'purchases'),where('receiptId','==',receiptId),limit(451))));
  if(rows.length>450)throw Error('Too many lines in this order to display safely.');
  return rows;
}

// Exact duplicate search against all account receipts, not only the displayed page.
export async function findReceiptByEmailId(accountId,emailId){
  const rows=snapList(await getDocsFromServer(query(collection(db,'accounts',accountId,'receipts'),where('emailId','==',emailId),limit(1))));
  return rows[0]||null;
}
