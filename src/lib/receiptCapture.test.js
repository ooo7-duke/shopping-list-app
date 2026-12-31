import { describe, expect, it } from 'vitest';
import { receiptCaptureIdentity, assertCaptureTransactionSize, isProtectedCapture } from './receiptCapture.js';
import { saveReceipt, deleteReceipt, deleteReceipts } from '../data/actions.js';

const jpg = n => 'data:image/jpeg;base64,' + btoa(String.fromCharCode(255,216,n,255,217));
const photos = [jpg(1), jpg(2), jpg(3)];
const date = Date.now() - 86_400_000;
const input = { images: photos, store: 'Market', date, total: 12.5, subtotal: 12, tax: 0.5, discount: 0, orderId: 'ABC-42', orderIdVerified: true };
const item = { id: 'p', name: 'Paper towels', qty: 2, status: 'needed', addedAt: date - 1000, category: 'Household' };
const lines = [
  { itemId: 'p', name: 'Paper towels', quantity: 1, lineTotal: 6, rawText: 'Paper towels', sectionNumbers: [1,2] },
  { itemId: 'p', name: 'Paper towels', quantity: 1, lineTotal: 6, rawText: 'Paper towels', sectionNumbers: [3] },
];

// Synthetic authorized datastore: all guards checked before writes, then publish atomically.
// Failure can occur before commit or after commit while the response is in flight.
function fixture(accounts = ['home','other']) {
  const records = new Map();
  const key = (account, coll, id) => JSON.stringify([account, coll, id]);
  const clone = v => v == null ? v : structuredClone(v);
  let sequence = 0;
  for (const id of accounts) records.set(key(id,'items',item.id),clone(item));
  function auth(account) { if (!accounts.includes(account)) throw new Error('Permission denied'); }
  const backend = {
    commits: 0, failBefore: false, failAfter: false,
    newId: (a,c) => { auth(a); return c + '-' + (++sequence); },
    async getDocData(a,c,id) { auth(a); return clone(records.get(key(a,c,id)) ?? null); },
    async commit(a,ops) {
      auth(a); backend.commits++;
      const next = new Map(records);
      for (const op of ops.filter(o=>o.expected !== undefined)) {
        const found = records.get(key(a,op.coll,op.id));
        const matches = op.expected === null ? !found : found && Object.entries(op.expected).every(([k,v])=>(found[k]??null)===(v??null));
        if (!matches) throw new Error('Guard changed');
      }
      if (backend.failBefore) {backend.failBefore=false;throw new Error('Network failed before commit');}
      for (const op of ops) {
        const k=key(a,op.coll,op.id);
        if(op.type==='remove') next.delete(k);
        else if(op.type==='update') next.set(k,{...next.get(k),...clone(op.data)});
        else next.set(k,clone(op.data));
      }
      records.clear();for(const [k,v] of next) records.set(k,v);
      if(backend.failAfter){backend.failAfter=false;throw new Error('Response lost after commit');}
    }
  };
  const ctx = (accountId='home') => ({backend,accountId,user:{uid:'editor',name:'Editor'},items:[clone(item)],account:{categories:['Household']}});
  const all=(a,c)=>[...records].filter(([k])=>{const x=JSON.parse(k);return x[0]===a&&x[1]===c;}).map(([k,v])=>({id:JSON.parse(k)[2],...clone(v)}));
  return {backend,ctx,all};
}

describe('receipt capture fingerprint and bounds',()=>{
  it('uses exact JPEG bytes, order-independent hash and ordered section IDs',async()=>{
    const a=await receiptCaptureIdentity(photos,{store:' Market ',day:'2026-01-01',orderId:' ABC-42 ',orderIdVerified:true});
    const b=await receiptCaptureIdentity([...photos].reverse(),{store:'market',day:'2026-01-01',orderId:'abc-42',orderIdVerified:true});
    expect(a).toEqual(b);
    expect(a.imageIds).toEqual([a.id,a.id+'-p2',a.id+'-p3']);
    expect(a.orderGuardId).toMatch(/^capture-order-[a-f0-9]{64}$/);
    expect((await receiptCaptureIdentity([jpg(9)])).captureHash).not.toBe(a.captureHash);
  });
  it('refuses malformed, duplicate or excessive sections before writing',async()=>{
    for(const bad of [[],Array(7).fill(jpg(1)),[jpg(1),jpg(1)],['https://example.invalid/photo.jpg'],['data:image/jpeg;base64,AAAA']]) await expect(receiptCaptureIdentity(bad)).rejects.toThrow();
    await expect(receiptCaptureIdentity(['data:image/jpeg;base64,'+'A'.repeat(880000)])).rejects.toThrow();
    expect(()=>assertCaptureTransactionSize([{data:{huge:'x'.repeat(8*1024*1024)}}])).toThrow(/too large/);
    expect(()=>assertCaptureTransactionSize(Array(451).fill({}))).toThrow(/too many/);
  });
});

describe('multipart receipt atomic save using existing guarded commit',()=>{
  it('stores sections and every legitimate repeated line as one transaction, then retries without new spending',async()=>{
    const f=fixture(), rid=await saveReceipt(f.ctx(),input,lines);
    const [header]=f.all('home','receipts');
    expect(header.id).toBe(rid);expect(header.sectionCount).toBe(3);expect(header.imageIds).toEqual([rid,rid+'-p2',rid+'-p3']);
    expect(header).toMatchObject({total:12.5,tax:0.5,subtotal:12,discount:0,hasImage:true,orderIdVerified:true});
    expect((await f.backend.getDocData('home','receiptImages',rid)).dataUrl).toBe(photos[0]);
    const imageDocs=f.all('home','receiptImages').filter(x=>x.dataUrl);
    expect(imageDocs.map(x=>x.sectionNumber)).toEqual([1,2,3]);
    expect(imageDocs.map(x=>x.dataUrl)).toEqual(photos);
    expect(f.all('home','purchases')).toHaveLength(2);
    expect(f.all('home','purchases').map(x=>x.sectionNumbers)).toEqual([[1,2],[3]]);
    expect(f.all('home','items')[0].status).toBe('stocked');
    expect(await saveReceipt(f.ctx(),{...input,images:[...photos].reverse()},lines)).toBe(rid);
    expect(f.backend.commits).toBe(1);
    expect(f.all('home','purchases')).toHaveLength(2);
  });
  it('does not partially save a failed transaction and recovers an ambiguous successful response',async()=>{
    const f=fixture();f.backend.failBefore=true;
    await expect(saveReceipt(f.ctx(),input,lines)).rejects.toThrow('Network failed');
    expect(f.all('home','receipts')).toHaveLength(0);expect(f.all('home','receiptImages')).toHaveLength(0);expect(f.all('home','purchases')).toHaveLength(0);
    expect(f.all('home','items')[0].qty).toBe(2);
    f.backend.failAfter=true;const rid=await saveReceipt(f.ctx(),input,lines);
    expect(await saveReceipt(f.ctx(),input,lines)).toBe(rid);
    expect(f.backend.commits).toBe(2);expect(f.all('home','receipts')).toHaveLength(1);expect(f.all('home','purchases')).toHaveLength(2);
  });
  it('serializes competing captures of the same verified receipt number, scoped by account',async()=>{
    const f=fixture(), another={...input,images:[jpg(7),jpg(8)],store:' market ',orderId:' abc-42 '};
    const out=await Promise.allSettled([saveReceipt(f.ctx(),input,lines),saveReceipt(f.ctx(),another,lines)]);
    expect(out.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    expect(out.filter(x=>x.status==='rejected')[0].reason.message).toMatch(/already been saved/);
    expect(f.all('home','receipts')).toHaveLength(1);expect(f.all('home','purchases')).toHaveLength(2);
    await expect(saveReceipt(f.ctx('other'),input,lines)).resolves.toMatch(/^capture-/);
    expect(f.all('other','receipts')).toHaveLength(1);
    await expect(saveReceipt(f.ctx('stranger'),input,lines)).rejects.toThrow('Permission denied');
  });
  it('does not treat an unverified OCR order number as a verified guard',async()=>{
    const f=fixture();
    await saveReceipt(f.ctx(), {...input,orderIdVerified:false},lines);
    expect(f.all('home','receiptImages').every(x=>x.kind!=='capture-order-guard')).toBe(true);
  });
  it('keeps legacy single-image save shape and protects new captures from deletion',async()=>{
    const f=fixture();
    const legacy=await saveReceipt(f.ctx(),{date,store:'Legacy',total:0,image:jpg(8)},[]);
    expect(await f.backend.getDocData('home','receiptImages',legacy)).toEqual({dataUrl:jpg(8)});
    const rid=await saveReceipt(f.ctx(),input,lines);
    const header={id:rid,...await f.backend.getDocData('home','receipts',rid)};
    expect(isProtectedCapture(header)).toBe(true);
    const before=f.backend.commits;
    await expect(deleteReceipt(f.ctx(),header,f.all('home','purchases'))).rejects.toThrow(/retained/);
    await expect(deleteReceipts(f.ctx(),[{id:legacy},header],f.all('home','purchases'))).rejects.toThrow(/retained/);
    expect(f.backend.commits).toBe(before);expect(f.all('home','receipts')).toHaveLength(2);
    expect(f.all('home','receiptImages').filter(x=>x.dataUrl)).toHaveLength(4);
  });
  it('rejects bad amounts before a commit',async()=>{
    const f=fixture();await expect(saveReceipt(f.ctx(),{...input,total:'not a price'},lines)).rejects.toThrow(/receipt total/);
    expect(f.backend.commits).toBe(0);
  });
});
