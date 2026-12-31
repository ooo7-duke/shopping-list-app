// Order-history imports are local, explicitly reviewed, and never modify the shopping list.
import { fromInputDate, toInputDate } from './format.js';
export const RETAILERS = ['Amazon','Walmart'];
export const MAX_HISTORY_ROWS = 50000;
export const MAX_HISTORY_BATCH = 100;
export const MAX_HISTORY_LINES = 250;
export const MAX_HISTORY_HEADERS = 5000;
const norm = s => String(s ?? '').normalize('NFKC').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const str = s => String(s ?? '').trim();
export const retailerFor = value => {
  const v=str(value).toLowerCase();
  return /^(?:www\.)?amazon(?:\b|\.com|_)/.test(v) ? 'Amazon' :
    /^(?:www\.)?wal[ -]?mart(?:\b|\.com|_)/.test(v) ? 'Walmart' : '';
};
export const retailerSender = from => {
  const email = str(from).match(/(?:^|[<\s])([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})(?:>|\s|$)/i)?.[1] || '';
  const d=email.toLowerCase().split('@')[1] || '';
  if(d==='amazon.com'||d.endsWith('.amazon.com'))return 'Amazon';
  if(d==='walmart.com'||d.endsWith('.walmart.com'))return 'Walmart';
  return '';
};
export function normalizedOrderId(id){const plain=str(id).replace(/^(?:order|receipt|transaction)\s*(?:id|number|no\.?|#|:)?\s*/i,'');return norm(plain);}
export function retailerOrderKey(retailer,id){
  if (!RETAILERS.includes(retailer)) return '';
  const raw=str(id);const key=normalizedOrderId(raw);
  if (!raw || raw.length>120 || key.length<4 || key.length>100 || !/\d/.test(key) || ['notavailable','unknown','none','null'].includes(key))return '';
  return retailer.toLowerCase()+':'+key;
}
export const dateDay = raw => {
  const v=str(raw); const iso=v.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ][0-9])/);
  const us=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s+[0-9])/);
  if(!iso&&!us)return '';
  const [y,m,d]=iso?[iso[1],iso[2],iso[3]].map(Number):[us[3],us[1],us[2]].map(Number);
  if(y<1995||y>2100)return '';
  const ms=new Date(y,m-1,d,12).getTime(),day=toInputDate(ms);
  const expected=[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
  return day===expected?day:'';
};
export function checkDateRange(from,to,today=toInputDate()){
  if(dateDay(from)!==from||dateDay(to)!==to||from>to||to>today)throw Error('Choose a valid start and end date, not later than today.');
  return {from,to};
}
const cents = value => {
  // Reject non-USD symbols, parentheses and unsupported thousands separators, never coerce missing to zero.
  const v=str(value).replace(/^USD\s*|^US\$\s*|^\$\s*/i,'');
  if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(v))return null;
  const n=Math.round(Number(v.replace(/,/g,''))*100);return Number.isSafeInteger(n)&&Math.abs(n)<=100000000000?n:null;
};
const quantity = value => {
  const v=str(value);if(!/^\d+(?:\.\d{1,3})?$/.test(v))return null;
  const q=Number(v);return Number.isFinite(q)&&q>0&&q<=100000?q:null;
};
const cleanField = value => str(value).slice(0,500);
const missing = v=>!str(v)||/^(?:not available|n\/a|na|null|none|unknown)$/i.test(str(v));
// RFC4180 quoting, including multiline names. No executable formulas or HTML interpretation.
export function parseHistoryCSV(text,{delimiter}={}){
  if(typeof text!=='string'||text.length>20_000_000)throw Error('Choose a text CSV or TSV under 20 MB.');
  text=text.replace(/^\uFEFF/,'');
  const first=text.split(/\r?\n/,1)[0]||'';
  delimiter ||= first.includes('\t')&&!first.includes(',')?'\t':',';
  let rows=[],row=[],part='',quoted=false,closed=false,atStart=true;
  function pushField(){if(part.length>20000)throw Error('A field in this file is too large.');row.push(part);if(row.length>160)throw Error('Too many columns.');part='';closed=false;atStart=true;}
  function pushRow(){pushField();if(row.some(v=>v.trim()!=='')){rows.push(row);if(rows.length>MAX_HISTORY_ROWS+1)throw Error('This file exceeds 50,000 rows. Export a smaller date range.');}row=[];}
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'){if(text[i+1]==='"'){part+='"';i++;}else{quoted=false;closed=true;}}else part+=ch;continue;}
    if(ch===delimiter){pushField();continue;}
    if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;pushRow();continue;}
    if(ch==='"'&&atStart&&!closed){quoted=true;atStart=false;continue;}
    if(closed){if(ch===' '||ch==='\t')continue;throw Error('An invalid quoted CSV field was found. No data was imported.');}
    if(ch==='"')throw Error('An unescaped quote was found. No data was imported.');
    part+=ch;atStart=false;
  }
  if(quoted)throw Error('A quoted CSV field was not closed.');
  if(row.length||part.length||closed)pushRow();
  if(rows.length<2)throw Error('No purchase records were found in the file.');
  const headers=rows.shift().map(str);
  if(headers.some(x=>!x)||new Set(headers.map(norm)).size!==headers.length)throw Error('Missing or duplicate column headings. Choose the original order file.');
  if(rows.some(r=>r.length!==headers.length))throw Error('Some rows have a different number of columns from the header. No data was imported.');
  return {headers,rows};
}
const FIELDS={
 orderId:['Order ID','Order Number','Order #','Order No','Transaction ID','Transaction Number','Receipt ID','Receipt Number','Purchase ID','Purchase Order Number'],
 date:['Order Date','Purchase Date','Transaction Date','Date','Order Timestamp'],
 product:['Product Name','Item Name','Product Title','Title','Item Description','Description','Item','Product'],
 quantity:['Original Quantity','Quantity','Qty','Item Quantity','Purchased Quantity'],
 total:['Total Owed','Total Amount','Item Total','Line Total','Extended Price','Line Amount','Order Total','Grand Total','Transaction Total','Receipt Total','Shipment Item Subtotal','Total Cost','Total','Amount'],
 unitPrice:['Unit Price','Item Price','Price Per Unit','Sale Price','Price'],
 currency:['Currency','Currency Code','Order Currency'],
 status:['Order Status','Purchase Status','Transaction Status','Status'],
 shipment:['Shipment Status','Fulfillment Status','Delivery Status'],
 refund:['Refund Amount','Returned Amount','Refunded Amount','Return Status','Refund Status'],
 website:['Website','Marketplace','Retailer','Store','Merchant'],
};
export const HISTORY_FIELDS=FIELDS;
export function suggestMapping(headers,retailer){
 const lookup=new Map(headers.map(h=>[norm(h),h]));
 const out={};for(const [field,aliases] of Object.entries(FIELDS)){out[field]=aliases.map(v=>lookup.get(norm(v))).find(Boolean)||'';}
 return out;
}
// Only infer how money is recorded when the file itself supplies the evidence.
// Never require the shopper to interpret retailer-specific headings on a known export.
export function detectHistoryLayout(table, retailer) {
 const mapping=suggestMapping(table.headers,retailer);
 const index=new Map(table.headers.map((h,i)=>[h,i]));
 const get=(row,f)=>row[index.get(mapping[f])]??'';
 const hasItems=!!(mapping.product&&mapping.quantity);
 const totalLabel=norm(mapping.total);
 const wholeOrder=['ordertotal','grandtotal','transactiontotal','receipttotal'].includes(totalLabel);
 const lineAmount=['itemtotal','linetotal','extendedprice','lineamount','shipmentitemsubtotal'].includes(totalLabel);
 const knownAmazon=retailer==='Amazon'&&totalLabel==='totalowed'&&hasItems&&!!mapping.unitPrice&&norm(mapping.orderId)==='orderid'&&norm(mapping.date)==='orderdate';
 let mode='', outcome='automatic';
 const reason=[];
 if(!mapping.orderId||!mapping.date) return {mapping,mode:'',assumeUsd:false,outcome:'not-orders',message:'This file does not contain order IDs and purchase dates. Choose the actual order-history CSV or the original order-history ZIP, not the file index or profile export.'};
 if (wholeOrder) mode='summary';
 else if (hasItems&&(lineAmount||knownAmazon)) mode='line';
 else if (hasItems&&mapping.unitPrice&&!mapping.total) mode='unit';
 else if (hasItems&&mapping.total) {
   const counts=new Map();for(const row of table.rows){const key=retailerOrderKey(retailer,get(row,'orderId'));if(key)counts.set(key,(counts.get(key)||0)+1);}
   const distinctAmounts=table.rows.every(row=>{const q=quantity(get(row,'quantity')),u=cents(get(row,'unitPrice')),t=cents(get(row,'total'));return q!==null&&u!==null&&t!==null&&Math.abs(Math.round(q*u)-t)<=1;});
   if (distinctAmounts||[...counts.values()].every(n=>n===1)) mode='line';
   else reason.push('The amount column does not say whether it is an item total or the entire order.');
 } else reason.push('The file does not identify an order total or priced item lines.');
 if(mode==='unit')reason.push('Only quantity and unit price were found; totals are calculated before any unlisted taxes or fees.');
 let assumeUsd=false;
 if (!mapping.currency&&mode) {
   const field=mode==='unit'?'unitPrice':'total';
   const nonempty=table.rows.map(row=>str(get(row,field))).filter(Boolean);
   assumeUsd=nonempty.length>0&&nonempty.every(v=>/^(USD\s*|US\$\s*)/i.test(v));
   if(!assumeUsd)reason.push('The file does not identify USD currency. Check an original receipt or select a different export; the app will not guess.');
 }
 if(!mode||(!mapping.currency&&!assumeUsd)) outcome='needs-review';
 const description=mode==='summary'?'Whole-order totals (counted once per order)':mode==='unit'?'Unit price × quantity':mode==='line'?'Item-line totals':null;
 return {mapping,mode,assumeUsd,outcome,message:reason.join(' '),description};
}
export function verifyMapping(mapping,headers,mode,assumeUsd=false){
 if(!['line','unit','summary'].includes(mode))throw Error('Choose how the amount column is recorded.');
 const required=['orderId','date',mode==='unit'?'unitPrice':'total',...(mode==='summary'?[]:['product','quantity']),...(assumeUsd?[]:['currency'])];
 if(required.some(k=>!headers.includes(mapping[k])))throw Error('Map the required order, date, amount, item/quantity (if applicable), and currency columns.');
 const active=Object.values(mapping).filter(Boolean);if(new Set(active).size!==active.length)throw Error('A column cannot represent two different fields.');
 if(active.some(h=>!headers.includes(h)))throw Error('The file columns changed. Review the mapping again.');
}
const rejected=/\b(cancelled|canceled|refunded|refund|returned|return(ed|ing)?|failed|declined|pending|processing|in progress|unshipped|not shipped|awaiting|open|pre-?order|unpaid|undelivered)\b/i;
const finalStatus=/\b(closed|completed|complete|delivered|shipped|fulfilled|paid|picked\s*up|purchased|settled)\b/i;
export function fileOrders({table,mapping,retailer,mode,from,to,assumeUsd=false,today=toInputDate()}){
 if(!RETAILERS.includes(retailer))throw Error('Choose Amazon or Walmart.');
 checkDateRange(from,to,today);verifyMapping(mapping,table.headers,mode,assumeUsd);
 const index=new Map(table.headers.map((h,i)=>[h,i]));
 const get=(row,f)=>row[index.get(mapping[f])]??'';
 const grouped=new Map(),problems=[],outOfRange=new Set();
 for(let i=0;i<table.rows.length;i++){
  const row=table.rows[i],orderId=str(get(row,'orderId')),key=retailerOrderKey(retailer,orderId),day=dateDay(get(row,'date'));
  if(!key){problems.push({row:i+2,reason:'Missing valid order or transaction ID'});continue;}
  const o=grouped.get(key)||{key,retailer,orderId,date:day,lines:[],amounts:[],problems:[],warnings:[],rowCount:0,summaryOnly:mode==='summary',source:'file',currency:'USD'};
  grouped.set(key,o);o.rowCount++;
  if(!day||day>today||day!==o.date)o.problems.push('The order date is invalid or inconsistent.');
  if(!day){problems.push({row:i+2,reason:'Invalid purchase date'});outOfRange.add(key);}else if(day<from||day>to)outOfRange.add(key);
  const website=str(get(row,'website'));if(website&&retailerFor(website)&&retailerFor(website)!==retailer)o.problems.push('The row belongs to a different retailer.');
  const currency=str(get(row,'currency')).toUpperCase();
  if(mapping.currency&&currency!=='USD'||!mapping.currency&&!assumeUsd)o.problems.push('Currency is not confirmed as USD.');
  const status=[str(get(row,'status')),str(get(row,'shipment'))].filter(s=>!missing(s)).join(' / ');
  if(rejected.test(status))o.problems.push('Canceled, incomplete, or returned/refunded status. Order excluded.');
  else if(!finalStatus.test(status))o.warnings.push('Completion status is not confirmed by the file.');
  const refund=str(get(row,'refund'));if(!missing(refund)&&!['0','0.00','$0.00','no','false','not returned','not refunded'].includes(refund.toLowerCase()))o.problems.push('A return or refund is indicated; exclude until reconciled.');
  if(mode==='summary'){
    const amount=cents(get(row,'total'));if(amount===null||amount<0)o.problems.push('Missing, negative or invalid order total.');else o.amounts.push(amount);
  }else{
    const name=cleanField(get(row,'product')),q=quantity(get(row,'quantity')),rawUnit=get(row,'unitPrice'),unit=cents(rawUnit);
    let lineTotal=mode==='unit'&&q&&unit!==null?Math.round(q*unit):cents(get(row,'total'));
    if(!name||missing(name)||!q||lineTotal===null||lineTotal<0||(!missing(rawUnit)&&(unit===null||unit<0)))o.problems.push('Missing or invalid product, quantity, or amount.');
    else {
      if(mode==='line'&&unit!==null&&Math.abs(lineTotal-Math.round(q*unit))>1000&&lineTotal>Math.round(q*unit)*1.5)o.warnings.push('A line amount differs substantially from quantity × unit price. Check taxes, fees, and repeated order totals.');
      o.lines.push({name,quantity:q,unitPrice:unit===null?null:unit/100,lineTotal:lineTotal/100});
    }
  }
 }
 const orders=[];
 for(const o of grouped.values()){
  if(outOfRange.has(o.key)){if(o.date&&o.date>=from&&o.date<=to)problems.push({reason:'An order has inconsistent dates and was excluded.'});continue;}
  if(o.summaryOnly){
   if(!o.amounts.length||new Set(o.amounts).size!==1)o.problems.push('Repeated order totals disagree; no total inferred.');
   else o.total=o.amounts[0]/100;
   o.warnings.push('Order-level total only; no item prices or quantities will be invented.');
  } else {
   if(o.lines.length!==o.rowCount||o.lines.length>MAX_HISTORY_LINES)o.problems.push('Incomplete order or more than 250 lines.');
   const fingerprints=o.lines.map(l=>JSON.stringify([l.name.toLowerCase(),l.quantity,l.lineTotal,l.unitPrice]));
   if(new Set(fingerprints).size!==fingerprints.length)o.warnings.push('Identical rows appear more than once. Check whether they are distinct purchases.');
   if(o.lines.length>1&&mapping.total&&new Set(o.lines.map(l=>l.lineTotal)).size===1&&o.lines.some(l=>l.unitPrice===null||Math.abs(l.unitPrice*l.quantity-l.lineTotal)>.01))o.warnings.push('Repeated amounts may be an order total, not a line total. Verify before selecting.');
   if(mode==='unit')o.warnings.push('Calculated unit price × quantity; any tax, shipping or other fees not recorded in these item amounts are excluded.');
   o.total=Math.round(o.lines.reduce((a,l)=>a+l.lineTotal,0)*100)/100;
  }
  o.problems=[...new Set(o.problems)];o.warnings=[...new Set(o.warnings)];delete o.amounts;orders.push(o);
 }
 return {orders:orders.sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),problems,outside:outOfRange.size};
}
export function historyDuplicateIndex(headers=[]){
 const exact=new Map(),emails=new Map(),unidentified=new Map();
 for(const h of headers){
  const retailer=retailerFor(h.store),key=h.retailerOrderKey||retailerOrderKey(retailer,h.orderId);
  if(key&&!exact.has(key))exact.set(key,h);
  if(h.emailId&&!emails.has(h.emailId))emails.set(h.emailId,h);
  if(retailer&&!key&&h.date&&h.total!=null){
   const k=retailer+'|'+(h.orderDate||toInputDate(h.date))+'|'+Math.round(Number(h.total)*100);
   unidentified.set(k,h);
  }
 }
 return {exact,emails,unidentified};
}
export function duplicateHistoryOrder(order,headers){
 const idx=Array.isArray(headers)||!headers?historyDuplicateIndex(headers||[]):headers;
 const same=idx.exact.get(order.key)||(order.emailId&&idx.emails.get(order.emailId));
 if(same)return {kind:'existing',receipt:same};
 const prefix=order.retailer+'|'+order.date+'|',c=Math.round(order.total*100);
 const possible=idx.unidentified.get(prefix+c)||idx.unidentified.get(prefix+(c-1))||idx.unidentified.get(prefix+(c+1));
 return possible?{kind:'possible',receipt:possible}:{kind:'new'};
}
export function emailHistoryOrder({retailer,message,res,from,to,orderId,date,total,today=toInputDate()}){
 checkDateRange(from,to,today);const day=dateDay(date);const key=retailerOrderKey(retailer,orderId);
 if(!day||day<from||day>to)throw Error('The purchase date must be inside the selected date range.');
 if(!key)throw Error('Confirm the exact order or transaction ID on the receipt.');
 if(retailerSender(message.from)!==retailer)throw Error('The sender is not verified as the selected retailer domain.');
 if(!res?.isReceipt||!Array.isArray(res.items)||!res.items.length)throw Error('No itemized receipt was read. Use the original receipt or a structured file.');
 const lines=res.items.map(l=>{
   const name=cleanField(l.name||l.rawText),q=quantity(l.quantity),price=l.unitPrice==null?null:cents(l.unitPrice),
     amount=l.lineTotal==null&&price!==null&&q?Math.round(price*q):cents(l.lineTotal);
   if(!name||missing(name)||!q||amount===null||amount<0||(l.unitPrice!=null&&(price===null||price<0)))throw Error('The receipt contains an incomplete, unpriced or refund line. Use the original statement instead.');
   return {name,quantity:q,unitPrice:price===null?null:price/100,lineTotal:amount/100};
 });
 const header=cents(total);if(header===null||header<0||lines.length>MAX_HISTORY_LINES)throw Error('Verify the receipt total and number of lines.');
 return {key,retailer,orderId:str(orderId),date:day,lines,total:header/100,currency:'USD',summaryOnly:false,source:'email',emailId:message.id,warnings:['Confirm the purchase was completed, in USD, item amounts are accurate, and no cancellation or refund applies.'],problems:[]};
}
export async function historyIdentity(order){
 const key=retailerOrderKey(order.retailer,order.orderId);
 if(!key||key!==order.key||!globalThis.crypto?.subtle)throw Error('Secure order identity could not be verified.');
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
 const hex=[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
 return {receiptId:'retailer-order-'+hex,guardId:'retailer-guard-'+hex};
}
export function validateHistoryOrder(o,today=toInputDate()){
 const key=retailerOrderKey(o?.retailer,o?.orderId);
 if(!key||key!==o.key||!dateDay(o.date)||dateDay(o.date)!==o.date||o.date>today||o.currency!=='USD'||!['file','email'].includes(o.source)||cents(o.total)===null||o.total<0||o.problems?.length||!Array.isArray(o.lines)||o.lines.length>MAX_HISTORY_LINES)throw Error('Review the order: date, USD amount, and exact order ID are required.');
 if(o.summaryOnly){if(o.lines.length)throw Error('An order-level summary cannot have item lines.');}
 else if(!o.lines.length||o.lines.some(l=>!str(l.name)||str(l.name).length>500||!quantity(l.quantity)||cents(l.lineTotal)===null||l.lineTotal<0||l.unitPrice!==null&&(cents(l.unitPrice)===null||l.unitPrice<0)))throw Error('Review all item quantities and amounts.');
 return {...o,dateMs:fromInputDate(o.date)};
}
