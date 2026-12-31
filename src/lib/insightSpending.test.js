import { describe, it, expect } from 'vitest';
import { insightSpendingRows, UNALLOCATED_CATEGORY } from './insightSpending.js';
const date = new Date(2026, 11, 30, 12).getTime();
const receipt = (id, total, extra={}) => ({id,total,date,store:'Test store',...extra});
const purchase = (id,total,receiptId=null) => ({id,total,receiptId,name:'Item '+id,category:'Pantry',store:'Test store',qty:1,purchasedAt:date});
const sum = rows => Math.round(rows.reduce((s,r)=>s+(Number(r.total)||0),0)*100)/100;
describe('receipt-backed Insights totals',()=>{
  it('includes total-only manual, imported and photographed receipts without invented products',()=>{
    const rows=insightSpendingRows([], [receipt('a',29.50,{source:'email'}),receipt('b',12.25,{source:'retailer_import',summaryOnly:true}),receipt('c',5,{hasImage:true})]);
    expect(sum(rows)).toBe(46.75);expect(rows.every(r=>r.receiptBalance&&r.qty===null&&r.unitPrice===null&&r.category===UNALLOCATED_CATEGORY)).toBe(true);
  });
  it('adds receipt balance without double-counting linked item entries and preserves real item amount',()=>{
    const p=purchase('p1',28,'a');const rows=insightSpendingRows([p,purchase('standalone',10)],[receipt('a',29.50,{tax:1.5})]);
    expect(sum(rows)).toBe(39.5);expect(rows[0]).toBe(p);expect(rows.filter(r=>r.receiptBalance)).toMatchObject([{total:1.5,source:'receipt_adjustment',purchasedAt:date,store:'Test store'}]);
  });
  it('does not add a redundant receipt row when full item totals agree, including rounded cents',()=>{
    const p=[purchase('p1',.1,'a'),purchase('p2',.2,'a')];expect(insightSpendingRows(p,[receipt('a',.3)])).toEqual(p);
  });
  it('deducts discounts and does not misrepresent an unknown item price',()=>{
    const rows=insightSpendingRows([purchase('p1',30,'a'),purchase('p2',null,'a')],[receipt('a',27.49)]);expect(sum(rows)).toBe(27.49);expect(rows.at(-1)).toMatchObject({total:-2.51,receiptBalance:true,qty:null});
  });
  it('keeps standalone or orphan purchases, never assumes unknown or invalid totals, deduplicates headers',()=>{
    const p=[purchase('x',12,'old'),purchase('y',3)];const rows=insightSpendingRows(p,[receipt('a',4),receipt('a',4),receipt('b',null),receipt('c',''),receipt('d',50,{date:null})]);expect(sum(rows)).toBe(19);expect(rows.length).toBe(3);
  });
  it('respects a genuine zero total including return/discount and supports a real negative receipt',()=>{
    const rows=insightSpendingRows([purchase('p1',15,'a')],[receipt('a',0),receipt('b',-2),receipt('c',0)]);expect(sum(rows)).toBe(-2);expect(rows.filter(r=>r.receiptBalance).map(r=>r.total)).toEqual([-15,-2,0]);
  });
  it('uses exact printed dates, not upload dates, and reconciles delayed live updates',()=>{
    const r=receipt('a',30,{createdAt:date+900000000});expect(insightSpendingRows([], [r])[0].purchasedAt).toBe(date);const p=purchase('p',30,'a');expect(insightSpendingRows([p],[r])).toEqual([p]);
  });
});
