import {describe,it,expect} from 'vitest';
import {canIncludeEmail,needsManualEmail,blankEmailLine,validManualEmailReceipt,emailReceiptIdentity} from './manualEmailReceipt.js';
import {AI_WINDOW_MS,describeAiUsage,AI_DAILY_LIMIT} from './aiCap.js';
import {saveReceipt} from '../data/actions.js';

const now=Date.now(), date=now-86400000;
const header={store:"Kohl's",date,total:29.5,tax:1.5,source:'email',emailId:'synthetic-opaque-1',manualEmail:true};
const line={...blankEmailLine(),name:'Towel',newName:'Towel',lineTotal:28};

describe('AI quota usage display uses the enforced window',()=>{
 it('reports current full, partial and empty counts exactly',()=>{
  expect(describeAiUsage({start:now-1000,count:30},now)).toEqual({used:30,remaining:0,limit:30,resetAt:now-1000+AI_WINDOW_MS});
  expect(describeAiUsage({start:now-1000,count:7},now).remaining).toBe(23);
  expect(describeAiUsage(null,now)).toEqual({used:0,remaining:30,limit:AI_DAILY_LIMIT,resetAt:null});
 });
 it('resets at the actual 24-hour boundary, not midnight',()=>{
  expect(describeAiUsage({start:now-AI_WINDOW_MS,count:30},now)).toMatchObject({used:0,remaining:30,resetAt:null});
  expect(describeAiUsage({start:now-AI_WINDOW_MS+1,count:30},now).remaining).toBe(0);
 });
});
describe('manual email receipt',()=>{
 it('accepts unread/error only through manual review and keeps ordinary include',()=>{
  for(const state of ['manual','error'])expect(canIncludeEmail(state)&&needsManualEmail(state)).toBe(true);
  expect(canIncludeEmail('review')).toBe(true);expect(needsManualEmail('review')).toBe(false);
  for(const state of ['reading','saved','dismissed'])expect(canIncludeEmail(state)).toBe(false);
 });
 it('accepts receipt-only or complete itemized purchase; never guesses date or amounts',()=>{
  expect(validManualEmailReceipt(header,[],now)).toBe(true);
  expect(validManualEmailReceipt(header,[line],now)).toBe(true);
  for(const h of [{...header,date:null},{...header,total:null},{...header,total:-1},{...header,store:'  '},{...header,tax:30}])expect(validManualEmailReceipt(h,[],now)).toBe(false);
  for(const l of [blankEmailLine(),{...line,quantity:0},{...line,lineTotal:null},{...line,lineTotal:-1}])expect(validManualEmailReceipt(header,[l],now)).toBe(false);
 });
 it('creates an exact stable email identity without exposing raw email id',async()=>{
  const a=await emailReceiptIdentity(header.emailId);expect(a).toMatch(/^email-[a-f0-9]{64}$/);expect(await emailReceiptIdentity(header.emailId)).toEqual(a);expect(await emailReceiptIdentity(header.emailId+'2')).not.toEqual(a);
 });
 it('saves reviewed header without fabricated line items and blocks duplicate email across normal/manual paths',async()=>{
  let n=0;const rows=new Map(), writes=[];
  const backend={newId:(_,c)=>c+(++n),findReceiptByEmailId:async(_,id)=>[...rows.values()].find(x=>x.emailId===id)||null,getDocData:async(_,c,id)=>rows.get(c+id)||null,commit:async(_,ops)=>{for(const op of ops)if(op.expected===null&&rows.has(op.coll+op.id))throw Error('Duplicate guard');for(const op of ops)rows.set(op.coll+op.id,op.data);writes.push(ops);}};
  const ctx={backend,accountId:'demo',items:[],user:{uid:'u',name:'Demo'}};
  const id=await saveReceipt(ctx,header,[]);
  expect(id).toMatch(/^email-/);expect(writes[0].map(x=>x.coll)).toEqual(['receipts']);
  expect(rows.get('receipts'+id)).toMatchObject({total:29.5,tax:1.5,emailId:header.emailId,lineCount:0});
  await expect(saveReceipt(ctx,{...header,manualEmail:false},[line])).rejects.toThrow(/already saved/);
  await expect(saveReceipt(ctx,{...header,emailId:'other',date:null},[])).rejects.toThrow();
 });
});
