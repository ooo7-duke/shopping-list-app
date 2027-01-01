import { toInputDate } from './format.js';

export const isRefundReceipt = r => r?.kind === 'refund';
export const refundLedgerId = originalId => 'refund-ledger-' + originalId;
const cents = (v, name) => {
  if (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1e7) throw Error('Enter a valid non-negative ' + name + '.');
  return Math.round(Number(v) * 100);
};
const num = (v, name) => { const n=Number(v); if(v===''||v==null||!Number.isFinite(n)||n<=0)throw Error('Enter a positive '+name+'.');return n; };
const usd = n => n / 100;
const normalizedRef = v=>String(v??'').normalize('NFKC').trim().toLowerCase();
const positiveAmount = v=>v==null||v===''||!Number.isFinite(Number(v))?null:Math.max(0,Math.round(Number(v)*100));
export function linkedRefunds(receipts, originalId){return receipts.filter(r=>isRefundReceipt(r)&&r.originalReceiptId===originalId);}
export function receiptRefundSummary(receipt,receipts){const refunds=linkedRefunds(receipts,receipt.id),refunded=refunds.reduce((sum,r)=>sum+Math.max(0,-Math.round((Number(r.total)||0)*100)),0);return {refunds,refunded:usd(refunded),net:receipt.total==null?null:usd(Math.round(Number(receipt.total)*100)-refunded)};}
export function refundableLines(purchases,originalId){return purchases.filter(p=>p.receiptId===originalId&&Number(p.qty)>0&&positiveAmount(p.total)!==null&&Number(p.total)>=0);}

/** Client transaction validation. All monetary arithmetic is in cents; previous refunds
 * are from the versioned private ledger, never inferred from the visible history window. */
export function prepareLinkedRefund(original, purchases, ledger, input, now=Date.now()) {
  if(!original?.id||isRefundReceipt(original)||!original.store||!Number.isFinite(original.date)||original.date<=0)throw Error('Select the original purchase receipt.');
  const originalTotal=positiveAmount(original.total);
  if(originalTotal===null||originalTotal<=0)throw Error('The original receipt needs its verified purchase total before a refund can be linked.');
  if(!Number.isFinite(input.date)||input.date<=0||toInputDate(input.date)<toInputDate(original.date)||toInputDate(input.date)>toInputDate(now))throw Error('Enter a refund date on or after the purchase and no later than today.');
  const tax=cents(input.tax,'refund tax'),total=cents(input.total,'refund total');
  if(total<=0||tax>total)throw Error('The refund total must be positive and include any returned tax.');
  const previous=Array.isArray(ledger?.refunds)?ledger.refunds:[];
  if(ledger&&(ledger.kind!=='linked-refund-ledger'||ledger.originalReceiptId!==original.id||!Number.isInteger(ledger.version)))throw Error('Refund history is inconsistent. Do not record a duplicate refund.');
  const priorTotal=previous.reduce((s,r)=>s+r.totalCents,0),priorTax=previous.reduce((s,r)=>s+r.taxCents,0);
  if(!Number.isSafeInteger(priorTotal)||priorTotal+total>originalTotal)throw Error('Total refunds cannot exceed the amount originally paid.');
  const originalTax=positiveAmount(original.tax);
  if(originalTax!==null&&priorTax+tax>originalTax)throw Error('Refunded tax cannot exceed the original receipt tax.');
  const reference=String(input.reference??'').trim(),ref=normalizedRef(reference);
  if(reference.length>120)throw Error('Keep the refund reference within 120 characters.');
  if(ref&&previous.some(r=>r.referenceKey===ref))throw Error('That refund transaction reference has already been recorded.');
  const available=refundableLines(purchases,original.id), byId=new Map(available.map(p=>[p.id,p]));
  const used=new Map();let priorUnitemized=0;
  for(const r of previous)for(const l of r.lines||[]){if(!l.purchaseId){priorUnitemized+=l.amountCents;continue;}const u=used.get(l.purchaseId)||{quantity:0,amount:0};u.quantity+=l.quantity;u.amount+=l.amountCents;used.set(l.purchaseId,u);}
  const seen=new Set(),lines=[];let sum=0;
  for(const l of input.lines||[]){
    const id=l.purchaseId||null,amount=cents(l.amount,'returned item amount'),quantity=num(l.quantity,'returned quantity');
    if(seen.has(id))throw Error('Select each returned purchase line only once.');seen.add(id);
    if(id){const p=byId.get(id);if(!p)throw Error('The returned item must belong to the original purchase receipt.');const u=used.get(id)||{quantity:0,amount:0};if(quantity+u.quantity>Number(p.qty)+1e-6||amount+u.amount>positiveAmount(p.total))throw Error('Refunded quantity or amount exceeds the remaining purchase for '+p.name+'.');lines.push({purchaseId:id,name:p.name||'Returned item',category:p.category||'Other',unit:p.unit||'',quantity,amountCents:amount});}
    else{const name=String(l.name||'').trim();if(!name||name.length>160)throw Error('Name the unitemized returned item.');const unallocated=Math.max(0,originalTotal-(originalTax??0)-available.reduce((s,p)=>s+positiveAmount(p.total),0));if(amount+priorUnitemized>unallocated)throw Error('This refund exceeds the unitemized purchase amount. Select a purchased item instead.');lines.push({purchaseId:null,name,category:'Unallocated receipt spending',unit:'',quantity,amountCents:amount});}
    sum+=amount;
  }
  if(!lines.length)throw Error('Select at least one returned item.');
  if(sum+tax!==total)throw Error('Returned item amounts plus refunded tax must exactly match the refund total.');
  // Rephotographing the same receipt must not silently duplicate a refund. A distinct
  // identical return needs its own unique printed transaction number or explicit review.
  const signature=JSON.stringify(lines.map(l=>[l.purchaseId,l.quantity,l.amountCents]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  const day=toInputDate(input.date);
  if(previous.some(r=>r.day===day&&r.totalCents===total&&r.signature===signature&&(!ref||!r.referenceKey)))throw Error('A matching refund is already recorded. Check the prior refund before entering this same amount and items again.');
  return {date:input.date,day,totalCents:total,taxCents:tax,subtotalCents:sum,reference,referenceKey:ref,signature,lines};
}
