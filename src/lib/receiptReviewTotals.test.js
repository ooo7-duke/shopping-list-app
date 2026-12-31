import {describe,it,expect} from 'vitest';
import {receiptReviewTotals,receiptLineAmount} from './receiptReviewTotals.js';
describe('multipart receipt review reconciliation',()=>{
 it('distinguishes all lines from purchases tracked, excludes user-confirmed overlap',()=>{const r=receiptReviewTotals([{lineTotal:10},{lineTotal:2,skip:true},{lineTotal:10,duplicate:true}],{subtotal:12,tax:1,total:13});expect(r).toMatchObject({all:12,tracked:10,headerStatus:'matched',lineStatus:'matched',difference:0});});
 it('recognizes separately printed discount without subtracting an already net subtotal again',()=>{expect(receiptReviewTotals([{lineTotal:8}],{subtotal:10,tax:1,discount:2,total:9})).toMatchObject({headerStatus:'matched',lineStatus:'matched',expectedSubtotal:8});expect(receiptReviewTotals([{lineTotal:8}],{subtotal:8,tax:1,discount:2,total:9})).toMatchObject({headerStatus:'matched',lineStatus:'matched',expectedSubtotal:8});});
 it('keeps missing or unknown amounts unknown instead of treating them as zero',()=>{expect(receiptReviewTotals([{lineTotal:null}],{subtotal:null,tax:null,total:8})).toMatchObject({all:null,tracked:null,missing:1,headerStatus:'unverified',lineStatus:'unverified',difference:null});});
 it('flags mismatched totals and retains actual repeated purchases',()=>{expect(receiptReviewTotals([{lineTotal:4},{lineTotal:4}],{subtotal:7,tax:1,total:10})).toMatchObject({all:8,tracked:8,headerStatus:'mismatch',lineStatus:'mismatch',difference:1});});
 it('calculates fractional item quantity without rounding away units',()=>{expect(receiptLineAmount({unitPrice:10,quantity:.125})).toBe(1.25);});
});
