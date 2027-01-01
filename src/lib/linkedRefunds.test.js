import {describe,test,expect} from 'vitest';
import {prepareLinkedRefund,receiptRefundSummary,refundLedgerId} from './linkedRefunds.js';
import {insightSpendingRows} from './insightSpending.js';
import {saveLinkedRefund,deleteReceipt} from '../data/actions.js';
const date=Date.now()-864e5*2;
const original={id:'original',store:'Demo',date,total:100,tax:10};
const purchases=[{id:'p1',receiptId:'original',name:'Olive oil',category:'Pantry',qty:2,total:45,purchasedAt:date,store:'Demo'},{id:'p2',receiptId:'original',name:'Rice',category:'Pantry',qty:1,total:45,purchasedAt:date,store:'Demo'}];
const jpg=n=>'data:image/jpeg;base64,'+btoa(String.fromCharCode(255,216,n,255,217));
const input={date:date+864e5,total:25,tax:2.5,reference:'R001',lines:[{purchaseId:'p1',quantity:1,amount:22.5}],images:[jpg(1)]};
const ledger=(...refunds)=>({kind:'linked-refund-ledger',originalReceiptId:original.id,version:refunds.length,refunds});
const validate=(x=input,l=null)=>prepareLinkedRefund(original,purchases,l,x);
function fixture(){
 const db={a:{receipts:{original:structuredClone(original)},purchases:Object.fromEntries(purchases.map(p=>[p.id,structuredClone(p)])),receiptImages:{}},b:{receipts:{},purchases:{},receiptImages:{}}};
 let lose=false;
 const backend={getDocData:async(a,c,i)=>structuredClone(db[a][c][i]??null),listReceiptLines:async(a,i)=>Object.values(db[a].purchases).filter(p=>p.receiptId===i).map(p=>structuredClone(p)),
 commit:async(a,ops)=>{for(const o of ops){if(o.expected===undefined)continue;const before=db[a][o.coll][o.id];if(o.expected===null?!!before:!before||Object.entries(o.expected).some(([k,v])=>(before[k]??null)!==(v??null)))throw Error('conflict');}for(const o of ops){if(o.type==='check')continue;if(o.type==='remove')delete db[a][o.coll][o.id];else db[a][o.coll][o.id]=structuredClone(o.data);}if(lose){lose=false;throw Error('response lost');}}};
 return {db,ctx:{backend,accountId:'a',user:{uid:'USER',name:'Demo'}},lose:()=>lose=true};
}
describe('linked refund ledger',()=>{
 test('refund $25 with tax, preserves source and images and reconciles net to $75',async()=>{
  const {db,ctx}=fixture(),before=structuredClone(db.a);
  const id=await saveLinkedRefund(ctx,original.id,input);
  const r=db.a.receipts[id];
  expect(r).toMatchObject({kind:'refund',originalReceiptId:'original',total:-25,tax:-2.5,subtotal:-22.5});
  expect(db.a.receipts.original).toEqual(before.receipts.original);expect(db.a.purchases).toEqual(before.purchases);
  expect(db.a.receiptImages[r.imageIds[0]].dataUrl).toBe(input.images[0]);
  expect(db.a.receiptImages[refundLedgerId('original')].version).toBe(1);
  const records=Object.entries(db.a.receipts).map(([id,r])=>({...r,id}));
  expect(receiptRefundSummary(original,records)).toMatchObject({refunded:25,net:75});
  const rows=insightSpendingRows(purchases,records);
  expect(rows.reduce((s,p)=>s+p.total,0)).toBe(75);
  expect(rows.filter(p=>p.refund).map(p=>p.total)).toEqual([-22.5,-2.5]);
  expect(db.b).toEqual({receipts:{},purchases:{},receiptImages:{}});
  await expect(deleteReceipt(ctx,original,purchases)).rejects.toThrow(/linked refunds/);
 });
 test('second partial return works, duplicate images and transaction references rejected',async()=>{
  const {ctx,db}=fixture();await saveLinkedRefund(ctx,'original',input);
  await expect(saveLinkedRefund(ctx,'original',input)).rejects.toThrow(/already/);
  await expect(saveLinkedRefund(ctx,'original',{...input,images:[jpg(2)]})).rejects.toThrow(/reference/);
  await saveLinkedRefund(ctx,'original',{...input,reference:'R002',images:[jpg(3)]});
  expect(db.a.receiptImages[refundLedgerId('original')].version).toBe(2);
  await expect(saveLinkedRefund(ctx,'original',{...input,reference:'R003',images:[jpg(4)]})).rejects.toThrow(/quantity or amount/);
 });
 test('concurrent competing refunds serialize; response lost does not duplicate',async()=>{
  const {ctx,db,lose}=fixture();lose();await saveLinkedRefund(ctx,'original',input);
  const results=await Promise.allSettled([saveLinkedRefund(ctx,'original',{...input,reference:'R002',images:[jpg(2)]}),saveLinkedRefund(ctx,'original',{...input,reference:'R003',images:[jpg(3)]})]);
  expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(db.a.receiptImages[refundLedgerId('original')].version).toBe(2);
 });
 test('rejects mismatch, invalid dates, nonoriginal item, excessive tax/amount, missing evidence',()=>{
  for(const x of [{...input,tax:3},{...input,date:date-864e5},{...input,date:Date.now()+864e5},{...input,lines:[{purchaseId:'other',quantity:1,amount:22.5}]},{...input,tax:11,total:33.5},{...input,total:110},{...input,lines:[]},{...input,lines:[{purchaseId:'p1',quantity:3,amount:22.5}]}])expect(()=>validate(x)).toThrow();
  const l=ledger(validate({...input,reference:''}));
  expect(()=>validate({...input,reference:''},l)).toThrow(/matching refund/);
 });
 test('unitemized original only permits remaining unallocated amount',()=>{
  const x={...input,lines:[{name:'Unitemized',quantity:1,amount:22.5}]};
  expect(()=>validate(x)).toThrow(/unitemized purchase amount/);
  expect(prepareLinkedRefund(original,[],null,x).lines[0].purchaseId).toBeNull();
 });
});
