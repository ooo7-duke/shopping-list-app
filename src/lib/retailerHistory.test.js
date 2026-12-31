import {describe,it,expect} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {parseHistoryCSV,suggestMapping,fileOrders,duplicateHistoryOrder,retailerSender,historyIdentity,validateHistoryOrder,emailHistoryOrder} from './retailerHistory.js';
import {readRetailerFileBytes} from './retailerImportFiles.js';
import {saveRetailerOrders,saveReceipt,deleteReceipt} from '../data/actions.js';
const range={from:'2025-01-01',to:'2026-12-30',today:'2026-12-31'};
const sample='Order ID,Order Date,Product Name,Original Quantity,Unit Price,Total Owed,Currency,Order Status\n123-456,2026-12-11,"Olive oil, large",2,8.50,17.00,USD,Delivered\n123-456,2026-12-11,"Paper towels",1,5.00,5.00,USD,Delivered\n123-789,2026-12-12,Tea,1,6,6,USD,Cancelled';
const parse=(text=sample,opts={})=>{const table=parseHistoryCSV(text);return fileOrders({table,mapping:suggestMapping(table.headers),retailer:'Amazon',mode:'line',...range,...opts});};
const order=()=>parse().orders.find(x=>x.orderId==='123-456');
describe('conservative retailer import',()=>{
 it('groups real order IDs and preserves item totals; excludes cancellation',()=>{
  const out=parse();expect(out.orders).toHaveLength(2);expect(order()).toMatchObject({total:22,currency:'USD',lines:[{name:'Olive oil, large',quantity:2,unitPrice:8.5,lineTotal:17},{name:'Paper towels',quantity:1,lineTotal:5}]});expect(out.orders[0].problems.length).toBeGreaterThan(0);
 });
 it('handles BOM, escaped quotes and multiline products, rejects malformed rows',()=>{
  expect(parseHistoryCSV('\uFEFFa,b\r\n"hi, ""there""","line\n2"').rows).toEqual([['hi, "there"','line\n2']]);expect(()=>parseHistoryCSV('a,b\n1')).toThrow();expect(()=>parseHistoryCSV('a,b\n"unfinished')).toThrow();
 });
 it('flags missing currency, invalid dates, refund or inconsistent status',()=>{
  expect(parse(sample.replace('USD,Delivered','EUR,Delivered')).orders.find(x=>x.orderId==='123-456').problems).not.toHaveLength(0);
  expect(parse(sample.replaceAll('2026-12-11','2026-02-31')).problems.length).toBeGreaterThan(0);
  expect(parse(sample.replace('USD,Delivered','USD,Refunded')).orders.find(x=>x.orderId==='123-456').problems.length).toBeGreaterThan(0);
  expect(()=>parse(sample.replace(',Currency','').replaceAll(',USD',''))).toThrow(/currency/);
 });
 it('does not sum repeated whole-order totals',()=>{
   const o=parse('Order Number,Date,Order Total,Currency,Status\n1245,2026-12-01,45.11,USD,Complete\n1245,2026-12-01,45.11,USD,Complete',{mode:'summary',retailer:'Walmart'}).orders[0];expect(o.total).toBe(45.11);expect(o.summaryOnly).toBe(true);expect(o.lines).toEqual([]);
 });
 it('flags repeated exact rows and uncertain quantity prices',()=>{
  const o=parse('Order ID,Date,Item,Quantity,Total,Currency\n1234,2026-12-02,Towels,1,20,USD\n1234,2026-12-02,Towels,1,20,USD').orders[0];expect(o.warnings.join(' ')).toMatch(/Identical rows/);expect(o.warnings.join(' ')).toMatch(/Repeated amounts/);
 });
 it('normalizes retailer IDs, flags likely duplicate without ID, ignores other retailer',async()=>{
  const o=order();expect(duplicateHistoryOrder(o,[{id:'old',store:'Amazon.com',orderId:'Order # 123456'}]).kind).toBe('existing');
  expect(duplicateHistoryOrder(o,[{id:'old',store:'Amazon',date:new Date(2026,11,11,12).getTime(),total:22}]).kind).toBe('possible');
  expect(duplicateHistoryOrder(o,[{store:'Walmart',orderId:'123-456'}]).kind).toBe('new');
  expect((await historyIdentity(o)).receiptId).toBe((await historyIdentity({...o,orderId:'123456'})).receiptId);
 });
 it('ignores unrelated archive files and rejects an archive without orders',()=>{
  const zip=zipSync({'Retail.OrderHistory.1.csv':strToU8(sample),'Personal.Profile.csv':strToU8('secret,secret\n1,2')});
  expect(readRetailerFileBytes('archive.zip',zip,'Amazon')).toHaveLength(1);
  const parts=zipSync({'Retail.OrderHistory.1.csv':strToU8(sample),'Retail.OrderHistory.2.csv':strToU8(sample)});expect(readRetailerFileBytes('archive.zip',parts,'Amazon')[0].table.rows.length).toBe(6);
  expect(()=>readRetailerFileBytes('archive.zip',zip,'Walmart')).toThrow();
  expect(()=>readRetailerFileBytes('archive.zip',zipSync({'Personal.Profile.csv':strToU8(sample)}),'Amazon')).toThrow(/No recognized/);
 });
 it('requires exact retailer domain and review for itemized email',()=>{
  expect(retailerSender('Amazon <order@shipment.amazon.com>')).toBe('Amazon');
  expect(retailerSender('Amazon <order@amazon.com.evil.example>')).toBe('');
  const input={retailer:'Amazon',message:{id:'gmail:123',from:'orders@amazon.com'},res:{isReceipt:true,items:[{name:'Tea',quantity:1,lineTotal:6,unitPrice:6}]},orderId:'4567',date:'2026-12-10',total:'6',...range};
  expect(emailHistoryOrder(input).total).toBe(6);
  expect(()=>emailHistoryOrder({...input,message:{from:'fake@example.com'}})).toThrow();
  expect(()=>validateHistoryOrder({...order(),total:-10})).toThrow();
 });
});
function fixture(){
 const map=new Map(),opsLog=[];
 const backend={newId:()=>crypto.randomUUID(),getDocData:async(a,c,id)=>map.get(a+'/'+c+'/'+id)||null,
  listReceiptHeaders:async a=>[...map].filter(([k])=>k.startsWith(a+'/receipts/')).map(([k,v])=>({...v,id:k.split('/').at(-1)})),
  commit:async(a,ops)=>{opsLog.push(ops);for(const o of ops)if(o.expected===null&&map.has(a+'/'+o.coll+'/'+o.id))throw Error('guard');for(const o of ops)map.set(a+'/'+o.coll+'/'+o.id,o.data);}
 };
 return {map,opsLog,backend,ctx:{backend,accountId:'house',role:'editor',user:{uid:'u',name:'User'},items:[],account:{}}};
}
describe('atomic non-destructive order saving',()=>{
 it('writes receipt, order guard, and original purchase lines only; exact repeat skips',async()=>{
  const f=fixture(),selected=[{order:order()}];await expect(saveRetailerOrders(f.ctx,selected,false)).rejects.toThrow(/Confirm/);expect((await saveRetailerOrders(f.ctx,selected,true))[0].status).toBe('saved');
  expect(f.opsLog[0].map(x=>x.coll)).toEqual(['receipts','receiptImages','purchases','purchases']);
  expect((await saveRetailerOrders(f.ctx,selected,true))[0].status).toBe('duplicate');expect(f.opsLog).toHaveLength(1);
  const [h]=await f.backend.listReceiptHeaders('house');expect(h.total).toBe(22);await expect(deleteReceipt(f.ctx,h,[])).rejects.toThrow(/retained/);
 });
 it('fails closed for unreviewed possible duplicates and checked receipt collisions',async()=>{
  const f=fixture();f.map.set('house/receipts/old',{store:'Amazon',date:new Date(2026,11,11,12).getTime(),total:22});
  expect((await saveRetailerOrders(f.ctx,[{order:order()}],true))[0].status).toBe('error');
  expect((await saveRetailerOrders(f.ctx,[{order:order(),possibleConfirmed:true}],true))[0].status).toBe('saved');
  await expect(saveReceipt(f.ctx,{store:'Amazon',orderId:'123-456',source:'email',date:new Date(2026,11,11,12).getTime()},[])).rejects.toThrow(/already saved/);
 });
 it('guards concurrent import and preserves all other account records',async()=>{
  const f=fixture(),s=[{order:order()}];const r=await Promise.all([saveRetailerOrders(f.ctx,s,true),saveRetailerOrders(f.ctx,s,true)]);expect(r.flat().map(x=>x.status).sort()).toEqual(['duplicate','saved']);
  expect((await saveRetailerOrders({...f.ctx,accountId:'other'},s,true))[0].status).toBe('saved');
 });
 it('summary only creates no invented line',async()=>{
  const f=fixture(),o=parse('Order Number,Date,Order Total,Currency,Status\n1245,2026-12-01,45.11,USD,Complete',{mode:'summary',retailer:'Walmart'}).orders[0];expect((await saveRetailerOrders(f.ctx,[{order:o}],true))[0].status).toBe('saved');expect(f.opsLog[0].map(o=>o.coll)).toEqual(['receipts','receiptImages']);
 });
});
