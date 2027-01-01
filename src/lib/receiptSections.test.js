import { describe, test, expect, vi, beforeEach } from 'vitest';
import { MAX_RECEIPT_SECTION_CHARS, validateReceiptSections, mergeReceiptSections, demoReceiptSections } from './receiptSections.js';
const jpeg = (payload = 'YWJj') => 'data:image/jpeg;base64,' + payload;
const row = (rawText, lineTotal = 2, quantity = 1) => ({rawText,name:rawText,quantity,lineTotal,unitPrice:lineTotal/quantity});
const section = (sectionNumber, items, overlapWithPrevious, extra = {}) => ({
  sectionNumber, items, complete:true, ...(overlapWithPrevious ? {overlapWithPrevious} : {}), ...extra,
});
const claim = count => ({count,visuallyVerified:true,evidence:'Printed physical rows confirmed across both photos'});
const merge = (sections, count = sections.length) => mergeReceiptSections({sections},count);

describe('multipart receipt input bounds', () => {
  test('accepts one through six distinct ordered JPEGs', () => {
    for (let count=1;count<=6;count++) expect(validateReceiptSections(Array.from({length:count},(_,i)=>jpeg('Y'+i+'Jj')))).toBe(true);
  });
  test('rejects empty, too many, wrong type, invalid data, duplicates and oversize before AI read', () => {
    for (const input of [[],Array(7).fill(jpeg()),['data:image/png;base64,AAAA'],[jpeg('')],[jpeg('AA%?')],[jpeg(),jpeg()],[jpeg('A'.repeat(MAX_RECEIPT_SECTION_CHARS))]]) {
      expect(() => validateReceiptSections(input)).toThrow();
    }
  });
});
describe('receipt overlap reconciliation', () => {
  test('three sections remove only verified ordered overlap; legitimate duplicate bread stays', () => {
    const r=mergeReceiptSections(demoReceiptSections(3),3);
    expect(r.overlapRemoved).toBe(4); expect(r.items).toHaveLength(8);
    expect(r.items.filter(x=>x.name==='White bread')).toHaveLength(2);
    expect(r.items.find(x=>x.name==='Eggs').sectionNumbers).toEqual([1,2]);
    expect(r.items.find(x=>x.name==='Cereal').sectionNumbers).toEqual([2,3]);
    expect(r.items.reduce((s,x)=>s+x.lineTotal,0)).toBeCloseTo(32.29);
    expect(r.total).toBe(32.71); expect(r.tax).toBe(0.42); expect(r.discount).toBe(0);
    expect(r.issues).toEqual([]);
  });
  test('one section never removes duplicate printed rows', () => {
    const r=mergeReceiptSections(demoReceiptSections(1),1);
    expect(r.overlapRemoved).toBe(0);expect(r.items).toHaveLength(8);
    expect(r.items.filter(x=>x.name==='White bread')).toHaveLength(2);
  });
  test('identical single item across adjacent photos is ambiguous even with asserted match', () => {
    const r=merge([section(1,[row('A'),row('B')]),section(2,[row('B'),row('C')],claim(1),{total:8})]);
    expect(r.overlapRemoved).toBe(0);expect(r.items).toHaveLength(4);
    expect(r.items.filter(x=>x.overlapUncertain)).toHaveLength(2);
    expect(r.issues.join(' ')).toContain('Possible overlap');
  });
  test('repeated identical sequence is not safe to collapse', () => {
    const a=row('A'),b=row('B');
    const r=merge([section(1,[a,b,a,b]),section(2,[a,b,row('C')],claim(2),{total:14})]);
    expect(r.overlapRemoved).toBe(0);expect(r.items).toHaveLength(7);
  });
  test('exact matching text and amounts without visual confirmation is insufficient', () => {
    const r=merge([section(1,[row('A'),row('B')]),section(2,[row('A'),row('B')],{count:2,visuallyVerified:false,evidence:''},{total:8})]);
    expect(r.overlapRemoved).toBe(0);expect(r.items).toHaveLength(4);
  });
  test('amount or quantity mismatch retained and flagged', () => {
    const r=merge([section(1,[row('A'),row('B',2,1)]),section(2,[row('A'),row('B',2,2)],claim(2),{total:8})]);
    expect(r.overlapRemoved).toBe(0);expect(r.items).toHaveLength(4);
    expect(r.items.filter(x=>x.overlapUncertain)).toHaveLength(4);
  });
  test('missing or incomplete page, conflicting totals and unsupported continuity surfaced; no guessing', () => {
    const r=merge([section(1,[row('A')],null,{total:2,store:'Store A'}),section(3,[row('C')],null,{total:4,store:'Store B',complete:false})],3);
    expect(r.total).toBeNull(); expect(r.store).toBe('');
    const issues=r.issues.join(' ');
    expect(issues).toContain('Section 2 could not be read'); expect(issues).toContain('Section 3 may contain');
    expect(issues).toContain('Conflicting total');expect(issues).toContain('Conflicting store');
    expect(r.items.map(x=>x.sectionNumbers)).toEqual([[1],[3]]);
    expect(merge([section(1,[row('A')]),section(2,[row('C')])]).issues.join(' ')).toContain('Continuity between sections');
  });
  test('overlaps spanning three pages preserve all provenance', () => {
    const a=row('A'),b=row('B'),c=row('C'),d=row('D');
    const r=merge([section(1,[a,b,c]),section(2,[b,c,d],claim(2)),section(3,[c,d,row('E')],claim(2),{total:10})]);
    expect(r.overlapRemoved).toBe(4);
    expect(r.items.find(x=>x.rawText==='C').sectionNumbers).toEqual([1,2,3]);
  });
});

vi.mock('./config.js', () => ({ DEMO_MODE: false }));
vi.mock('./aiCap.js', () => ({ takeAiRead: vi.fn(async () => {}) }));
vi.mock('./ai.js', () => ({ generateJSON: vi.fn(async () => ({sections:[]})) }));
vi.mock('firebase/ai', () => ({
  Schema: { object: x => x, array: x => x, string: () => 'string', number: () => 'number', boolean: () => 'boolean' },
}));
import { extractReceiptSections } from './receipts.js';
import { takeAiRead } from './aiCap.js';
import { generateJSON } from './ai.js';

describe('multipart AI read boundary (mocked; no external API)', () => {
  beforeEach(() => vi.clearAllMocks());
  test('invalid image inputs do not debit quota or trigger extraction', async () => {
    await expect(extractReceiptSections([jpeg(),jpeg()],[],{})).rejects.toThrow();
    expect(takeAiRead).not.toHaveBeenCalled();
    expect(generateJSON).not.toHaveBeenCalled();
  });
  test('ordered images are submitted in one request with one quota debit', async () => {
    const fixture=demoReceiptSections(3);
    generateJSON.mockResolvedValueOnce(fixture);
    const photos=[jpeg('AAAA'),jpeg('BBBB'),jpeg('CCCC')];
    const r=await extractReceiptSections(photos,[],{});
    expect(takeAiRead).toHaveBeenCalledTimes(1);
    expect(generateJSON).toHaveBeenCalledTimes(1);
    const [, , parts]=generateJSON.mock.calls[0];
    expect(parts.slice(1).filter(x=>typeof x==='string')).toEqual([
      'Receipt section 1 of 3','Receipt section 2 of 3','Receipt section 3 of 3',
    ]);
    expect(parts.filter(x=>x?.inlineData).map(x=>x.inlineData.data)).toEqual(['AAAA','BBBB','CCCC']);
    expect(r.items).toHaveLength(8);
    expect(r.overlapRemoved).toBe(4);
    expect(Number.isFinite(r.date)).toBe(true);
  });
  test('impossible dates stay blank and require correction', async () => {
    generateJSON.mockResolvedValueOnce({sections:[section(1,[row('A')],null,{date:'2025-02-31',store:'A',total:2})]});
    const r=await extractReceiptSections([jpeg()],[],{});
    expect(r.date).toBeNull();
    expect(r.issues.join(' ')).toContain('date is ambiguous or invalid');
  });
});

describe('purchase and refund separation',()=>{
  test('mixed purchase/refund is blocked after one logical AI read',async()=>{
    vi.clearAllMocks();
    generateJSON.mockResolvedValueOnce({sections:[{...section(1,[row('A')],null,{total:2}),transactionType:'purchase'},{...section(2,[row('B')],null,{total:2}),transactionType:'refund'}]});
    await expect(extractReceiptSections([jpeg('AAAA'),jpeg('BBBB')],[],{})).rejects.toThrow(/refund receipt was detected/);
    expect(takeAiRead).toHaveBeenCalledTimes(1);
  });
  test('refund mode accepts separate refund, rejects original purchase',async()=>{
    const {extractRefundSections}=await import('./receipts.js');
    generateJSON.mockResolvedValueOnce({sections:[{...section(1,[row('A')],null,{total:2}),transactionType:'refund'}]});
    expect((await extractRefundSections([jpeg()],[],{})).total).toBe(2);
    generateJSON.mockResolvedValueOnce({sections:[{...section(1,[row('A')],null,{total:2}),transactionType:'purchase'}]});
    await expect(extractRefundSections([jpeg()],[],{})).rejects.toThrow(/purchase receipt was detected/);
  });
});
