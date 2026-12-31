import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, runTransaction } from 'firebase/firestore';

// Never allow this QA harness to point to a real Firebase project or cloud database.
const projectId = 'demo-multipart-receipt-qa';
const host = process.env.FIRESTORE_EMULATOR_HOST || '';
assert.match(host, /^(localhost|127\.0\.0\.1):\d+$/, 'This test requires a local Firestore emulator.');
const env = await initializeTestEnvironment({
  projectId,
  firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
const ref = (db, account, coll, id) => doc(db, 'accounts', account, coll, id);
const seed = (db, account, members) => setDoc(doc(db, 'accounts', account), { memberUids: Object.keys(members), members, name: account });
const photo = { receiptId: 'capture-example', sectionNumber: 1, dataUrl: 'data:image/jpeg;base64,/9j/2Q==' };
const guard = { receiptId: 'capture-example', kind: 'capture-order-guard', captureHash: 'synthetic' };
let count = 0;
const pass = label => { count++; console.log('FIRESTORE QA PASS:', label); };
try {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await seed(db, 'house-a', { owner: { role: 'owner' }, member: { role: 'editor' }, legacy: { role: 'requester' } });
    await seed(db, 'house-b', { other: { role: 'owner' } });
    await setDoc(ref(db, 'house-a', 'items', 'x'), { qty: 2, status: 'needed' });
  });
  const owner = env.authenticatedContext('owner').firestore(), member = env.authenticatedContext('member').firestore(), legacy = env.authenticatedContext('legacy').firestore();
  const outsider = env.authenticatedContext('outside').firestore(), other = env.authenticatedContext('other').firestore(), anon = env.unauthenticatedContext().firestore();

  await assertSucceeds(setDoc(ref(owner,'house-a','receiptImages','capture-example'),photo));
  await assertSucceeds(getDoc(ref(member,'house-a','receiptImages','capture-example')));
  assert.deepEqual((await getDoc(ref(member,'house-a','receiptImages','capture-example'))).data(),photo);
  pass('owner creates and member reads same-household first section');
  await assertSucceeds(setDoc(ref(member,'house-a','receiptImages','capture-example-p2'),{...photo,sectionNumber:2}));
  await assertSucceeds(getDoc(ref(owner,'house-a','receiptImages','capture-example-p2')));
  await assertSucceeds(setDoc(ref(legacy,'house-a','receiptImages','capture-order-example'),guard));
  await assertSucceeds(getDoc(ref(member,'house-a','receiptImages','capture-order-example')));
  pass('editor and legacy member may write/read same-household sections and order guard');

  for (const [name,db] of [['signed-out',anon],['outsider',outsider],['other-household owner',other]]) {
    for (const id of ['capture-example','capture-example-p2','capture-order-example']) await assertFails(getDoc(ref(db,'house-a','receiptImages',id)));
    await assertFails(setDoc(ref(db,'house-a','receiptImages','unauthorized-'+name),photo));
    await assertFails(updateDoc(ref(db,'house-a','receiptImages','capture-order-example'),{captureHash:'changed'}));
    pass(name+' cannot read/write same-household sections or marker');
  }
  await assertSucceeds(setDoc(ref(other,'house-b','receiptImages','capture-example'),{...photo,sectionNumber:3}));
  assert.equal((await getDoc(ref(other,'house-b','receiptImages','capture-example'))).data().sectionNumber,3);
  await assertFails(getDoc(ref(owner,'house-b','receiptImages','capture-example')));
  await assertFails(setDoc(ref(owner,'house-b','receiptImages','capture-order-example'),guard));
  assert.equal((await getDoc(ref(owner,'house-a','receiptImages','capture-example'))).data().sectionNumber,1);
  pass('same IDs in separate accounts are isolated and authorized only in their own account');

  const atomicSave = (db, rid, guardId) => runTransaction(db,async tx=>{
    const receipt=ref(db,'house-a','receipts',rid), marker=ref(db,'house-a','receiptImages',guardId);
    const section1=ref(db,'house-a','receiptImages',rid), section2=ref(db,'house-a','receiptImages',rid+'-p2');
    const [existing, guarded, p1, p2] = await Promise.all([receipt,marker,section1,section2].map(r=>tx.get(r)));
    if(existing.exists()||guarded.exists()||p1.exists()||p2.exists()) throw new Error('Guard changed');
    tx.set(receipt,{captureHash:rid,imageIds:[rid,rid+'-p2'],sectionCount:2,hasImage:true,total:5});
    tx.set(section1,{...photo,receiptId:rid,sectionNumber:1});
    tx.set(section2,{...photo,receiptId:rid,sectionNumber:2});
    tx.set(marker,{...guard,receiptId:rid,captureHash:rid});
    tx.set(ref(db,'house-a','purchases','purchase-'+rid),{receiptId:rid,total:5});
  });
  await assertSucceeds(atomicSave(owner,'capture-atomic','capture-order-atomic'));
  assert.equal((await getDoc(ref(owner,'house-a','receipts','capture-atomic'))).data().sectionCount,2);
  assert.equal((await getDoc(ref(owner,'house-a','receiptImages','capture-atomic-p2'))).data().sectionNumber,2);
  assert.equal((await getDoc(ref(owner,'house-a','purchases','purchase-capture-atomic'))).data().total,5);
  pass('authorized guarded transaction atomically commits header, sections, order guard, purchase');

  const race=await Promise.allSettled([atomicSave(owner,'capture-race-1','capture-order-race'),atomicSave(member,'capture-race-2','capture-order-race')]);
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  const winner=race[0].status==='fulfilled'?'capture-race-1':'capture-race-2';
  const loser=winner==='capture-race-1'?'capture-race-2':'capture-race-1';
  assert.equal((await getDoc(ref(owner,'house-a','receiptImages','capture-order-race'))).data().receiptId,winner);
  for(const [coll,id] of [['receipts',loser],['receiptImages',loser],['receiptImages',loser+'-p2'],['purchases','purchase-'+loser]]) assert.equal((await getDoc(ref(owner,'house-a',coll,id))).exists(),false);
  pass('simultaneous order guard transactions choose one winner, no losing partial archive or spending');

  await assertFails(runTransaction(owner,async tx=>{
    tx.set(ref(owner,'house-a','receipts','partial-forbidden'),{sectionCount:2});
    tx.set(ref(owner,'house-a','receiptImages','partial-forbidden'),photo);
    tx.set(ref(owner,'house-a','purchases','partial-forbidden'),{total:1});
    tx.set(ref(owner,'house-b','receiptImages','partial-forbidden'),photo);
  }));
  for(const coll of ['receipts','receiptImages','purchases']) assert.equal((await getDoc(ref(owner,'house-a',coll,'partial-forbidden'))).exists(),false);
  pass('cross-household write denial aborts entire transaction, no partial same-household records');

  console.log('FIRESTORE QA COMPLETE:',count,'checks; local demo project only');
} finally { await env.cleanup(); }
