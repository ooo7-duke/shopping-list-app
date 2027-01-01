// One validation result drives both the button and its explanation. A review
// checkbox never silently overrides unresolved purchase reconciliation.
import { toInputDate } from './format.js';

const numeric = v => v != null && String(v).trim() !== '' && Number.isFinite(Number(v));

export function receiptSaveIssues({
  head, lines, reconciliation, capture=false, manual=false, confirmed=false,
  sameAmountCount=0, duplicateChecked=false, source, qr, now=Date.now(),
}) {
  const careful=capture||manual, issues=[];
  const add=(target,message)=>issues.push({target,message});
  const kept=lines.filter(l=>!l.skip&&!l.duplicate);
  const dateValid=Number.isFinite(head.date)&&head.date>0&&toInputDate(head.date)<=toInputDate(now);
  if(!dateValid) add('date','Enter the actual receipt date (today or earlier).');
  if(careful){
    if(!String(head.store||'').trim())add('store','Enter the store name.');
    if(!numeric(head.total)||Number(head.total)<0)add('total','Enter a valid nonnegative receipt total.');
    for(const k of capture?['subtotal','tax','discount']:['tax']){
      if(head[k]==null||head[k]==='')continue;
      if(!numeric(head[k])||(manual&&k==='tax'&&(Number(head[k])<0||(numeric(head.total)&&Number(head[k])>Number(head.total))))){
        add(k,k==='tax'&&manual?'Enter valid tax between $0 and the receipt total.':`Check the printed ${k} amount.`);
      }
    }
    if(manual&&kept.length>100)add('lines','Keep at most 100 tracked item lines.');
  }
  const linked=new Map();
  lines.forEach((line,i)=>{
    if(line.skip||line.duplicate)return;
    const label=`Line ${i+1}: ${String(line.newName||line.name||line.rawText||'Unnamed item').trim()||'Unnamed item'}`;
    const choice=reconciliation[i]?.choice;
    if(!choice)add(`choice-${i}`,`${label}. Choose an existing purchase or Record as a separate purchase.`);
    if(choice&&choice!=='new'){
      if(!linked.has(choice))linked.set(choice,[]);
      linked.get(choice).push({i,label});
    }
    if(careful){
      const name=manual?line.newName||line.name:line.newName;
      if(!line.itemId&&!String(name||'').trim())add(`name-${i}`,`${label}. Enter the item name or choose a matching item.`);
      if(!numeric(line.quantity)||(manual?Number(line.quantity)<=0:Number(line.quantity)===0))
        add(`qty-${i}`,`${label}. Enter a valid ${manual?'positive':'nonzero'} quantity.`);
      if((manual&&(!numeric(line.lineTotal)||Number(line.lineTotal)<0))||
         (capture&&[line.lineTotal,line.unitPrice].some(v=>v!=null&&v!==''&&!numeric(v))))
        add(`price-${i}`,`${label}. Enter a valid ${manual?'nonnegative ':''}line total.`);
    }
  });
  for(const entries of linked.values())if(entries.length>1){
    for(const {i,label} of entries)add(`choice-${i}`,`${label}. The same existing purchase was selected on multiple lines. Each purchase can be linked once.`);
  }
  if(careful&&sameAmountCount>0&&!duplicateChecked)
    add('duplicate','A saved receipt has the same store, date and total. Check Past receipts and confirm this is a different transaction.');
  if(careful&&!confirmed)add('confirmed','Confirm that you reviewed the receipt and its totals.');
  if(!careful&&!kept.length&&!qr&&!(source==='email'&&head.total!=null))
    add('lines','Track at least one purchase before saving this receipt.');
  return issues;
}

// Preserve specific safe business-rule errors, but never print transport internals
// or authentication details in a receipt UI.
export function receiptSaveFailure(error) {
  const code=String(error?.code||'').split('/').at(-1);
  const message=String(error?.message||'');
  const safe=/^(Enter the date printed on the receipt\.|Check the store, receipt date, total and entered item lines\.|This email receipt is already saved\. Open Past receipts instead\.|A different receipt is already associated with this capture\. Open Past receipts before continuing\.|This store, date and verified receipt number have already been saved\. Open Past receipts instead\.|This retailer order is already saved in purchase history\.|A purchase match changed\. Review the receipt and try again\.|Check the (receipt total|tax|subtotal|discount|unit price|line total) before saving this receipt\.|Check the quantity for each tracked receipt line\.|Name each tracked receipt line before saving\.|This receipt has too many lines to save together\. Review the receipt and try again\.|This receipt is too large to save together\. Retake smaller sections or review the receipt lines\.|The same photo is included more than once\. Remove its duplicate from the unsaved draft\.|Receipt sections are too large\. Retake smaller sections\.|A receipt section is not a valid JPEG photo\.|Verify the store and date printed on the receipt\.|Secure receipt fingerprinting is unavailable on this device\.|Add 1 to 6 receipt sections to this receipt\.)$/;
  if(safe.test(message))return message;
  if(code==='permission-denied'||code==='unauthenticated')return 'Saving was refused by the account permissions. Check your sign-in and household access before trying again.';
  if(['unavailable','deadline-exceeded','cancelled','aborted','resource-exhausted'].includes(code)||/network|offline|failed to fetch/i.test(message))
    return 'The connection or database interrupted saving. Check Past receipts first in case the save reached the server, then retry this draft.';
  if(code==='failed-precondition'||code==='already-exists')return 'A purchase or receipt changed while you reviewed it. Check Past receipts and review the purchase matches again.';
  return 'The app could not confirm the save. Check Past receipts before retrying. Your review is still open.';
}
