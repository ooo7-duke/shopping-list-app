const money=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Math.round(Number(v)*100)/100:null;
const near=(a,b)=>Math.abs(a-b)<=.05;
export function receiptLineAmount(line){const total=money(line.lineTotal);if(total!==null)return total;const unit=money(line.unitPrice),qty=line.quantity!==null&&line.quantity!==undefined&&line.quantity!==''&&Number.isFinite(Number(line.quantity))?Number(line.quantity):null;return unit!==null&&qty!==null?money(unit*qty):null;}
export function receiptReviewTotals(lines,head){
 const real=lines.filter(l=>!l.duplicate),kept=real.filter(l=>!l.skip),sum=ls=>ls.some(l=>receiptLineAmount(l)!==null)?money(ls.reduce((s,l)=>s+(receiptLineAmount(l)??0),0)):null;
 const all=sum(real),tracked=kept.length?sum(kept):0,missing=real.filter(l=>receiptLineAmount(l)===null).length;
 const subtotal=money(head.subtotal),tax=money(head.tax),discount=money(head.discount),total=money(head.total);
 let headerStatus='unverified',lineStatus='unverified',expectedSubtotal=subtotal;
 if(subtotal!==null&&tax!==null&&total!==null){
   if(near(subtotal+tax,total))headerStatus='matched'; // printed subtotal may already include discounts
   else if(discount!==null&&discount>=0&&near(subtotal+tax-discount,total)){headerStatus='matched';expectedSubtotal=money(subtotal-discount);}
   else headerStatus='mismatch';
 }
 if(all!==null&&!missing&&expectedSubtotal!==null){lineStatus=near(all,expectedSubtotal)?'matched':'mismatch';}
 return {all,tracked,missing,subtotal,tax,discount,total,headerStatus,lineStatus,expectedSubtotal,difference:expectedSubtotal===null||all===null?null:money(all-expectedSubtotal)};
}
