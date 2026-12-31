// Unread emailed receipts are user-entered, never inferred from email time or body.
import { toInputDate } from './format.js';
export const canIncludeEmail = status => ['review','error','manual'].includes(status);
export const needsManualEmail = status => ['error','manual'].includes(status);
export const blankEmailLine = () => ({name:'',newName:'',rawText:'',quantity:1,lineTotal:null,itemId:'',skip:false});
const numeric = v => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));
export function validManualEmailReceipt(head,lines,now=Date.now()){
  if(!head || !String(head.store||'').trim() || !Number.isFinite(head.date) || head.date<=0 || toInputDate(head.date)>toInputDate(now) || !numeric(head.total) || Number(head.total)<0) return false;
  if(head.tax!=null && head.tax!=='' && (!numeric(head.tax)||Number(head.tax)<0||Number(head.tax)>Number(head.total)))return false;
  if(!Array.isArray(lines)||lines.length>100)return false;
  return lines.filter(l=>!l.skip&&!l.duplicate).every(l=>(l.itemId||String(l.newName||l.name||'').trim()) && numeric(l.quantity)&&Number(l.quantity)>0 && numeric(l.lineTotal)&&Number(l.lineTotal)>=0);
}
export async function emailReceiptIdentity(emailId){
  if(typeof emailId!=='string'||!emailId.trim()||emailId.length>500||!globalThis.crypto?.subtle)throw Error('The email receipt could not be identified safely.');
  const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(emailId));
  return 'email-'+[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
