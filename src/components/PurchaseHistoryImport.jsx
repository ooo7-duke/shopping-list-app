import {useEffect,useMemo,useRef,useState} from 'react';
import {useApp} from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import {fmtMoney,fmtDate,toInputDate} from '../lib/format.js';
import {DEMO_MODE} from '../lib/config.js';
import {RETAILERS,HISTORY_FIELDS,MAX_HISTORY_BATCH,detectHistoryLayout,fileOrders,duplicateHistoryOrder,historyDuplicateIndex,checkDateRange,retailerFor,emailHistoryOrder} from '../lib/retailerHistory.js';
import {readRetailerFiles,ORDER_FILE_HINT} from '../lib/retailerImportFiles.js';
import {saveRetailerOrders} from '../data/actions.js';
import {scanRetailerGmail,readRetailerGmailMessage} from '../lib/gmailScan.js';
import {extractReceiptText} from '../lib/receipts.js';
import {withAttachments} from '../lib/emailReceipts.js';

const HELP={
 Amazon:{url:'https://www.amazon.com/hz/privacy-central/data-requests/preview.html',label:'Request your Amazon order data',text:'Request order history and choose the original ZIP (recommended). You can also select all numbered Retail.OrderHistory CSVs together; index files are ignored. The app finds order fields automatically.'},
 Walmart:{url:'https://www.walmart.com/help/article/view-purchase-history/f56a1afbf3b5428bb69f0124daa49108',label:'Open Walmart purchase history instructions',text:'Use a compatible purchase CSV/TSV if available, or scan your Walmart receipt emails. Personal account export format and availability may vary.'}
};
const labels={orderId:'Order / transaction ID',date:'Purchase date',product:'Product name',quantity:'Quantity',total:'Amount',unitPrice:'Unit price',currency:'Currency',status:'Order status',shipment:'Delivery status',refund:'Refund / return status',website:'Store / website'};
const startDay=()=>{const d=new Date();d.setFullYear(d.getFullYear()-1);return toInputDate(d.getTime());};
function Lines({lines,total,summaryOnly}){
 return <div className="history-lines">{summaryOnly?<p className="muted">Order total only. No item-level prices were supplied.</p>:lines.map((l,i)=><div className="history-line" key={i}><span>{l.name}<span className="muted"> · ×{l.quantity??l.qty}</span></span><strong>{fmtMoney(l.lineTotal??l.total)}</strong></div>)}<div className="history-line history-total"><strong>Order total</strong><strong>{fmtMoney(total)}</strong></div></div>;
}
export default function PurchaseHistoryImport({onClose}){
 const {ctx,account,backend}=useApp();
 const root=useRef(null);
 const [tab,setTab]=useState('file'),[retailer,setRetailer]=useState('Amazon'),[from,setFrom]=useState(startDay),[to,setTo]=useState(toInputDate);
 const [headers,setHeaders]=useState(null),[files,setFiles]=useState([]),[fileIndex,setFileIndex]=useState(0),[mapping,setMapping]=useState({}),[mode,setMode]=useState(''),[usd,setUsd]=useState(false),[detection,setDetection]=useState(null);
 const [preview,setPreview]=useState(null),[selected,setSelected]=useState({}),[confirmed,setConfirmed]=useState(false),[possible,setPossible]=useState({}),[limit,setLimit]=useState(30);
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[messages,setMessages]=useState([]),[next,setNext]=useState(null),[emailDraft,setEmailDraft]=useState(null);
 const [savedLines,setSavedLines]=useState({});
 const today=toInputDate();
 const table=files[fileIndex]?.table;
 const help=HELP[retailer];
 useEffect(()=>{root.current?.closest('.sheet')?.scrollTo({top:0,behavior:'auto'});},[tab]);
 const resetReview=()=>{setPreview(null);setSelected({});setPossible({});setConfirmed(false);setLimit(30);};
 function reset(){resetReview();setFiles([]);setMapping({});setFileIndex(0);setUsd(false);setMode('');setDetection(null);setMessages([]);setNext(null);setEmailDraft(null);setSavedLines({});setError('');setNotice('');}
 async function loadHeaders(){const result=await backend.listReceiptHeaders(ctx.accountId);setHeaders(result);return result;}
 useEffect(()=>{let live=true;backend.listReceiptHeaders(ctx.accountId).then(r=>{if(live)setHeaders(r);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[ctx.accountId]);
 async function chooseFile(selection){
   if(!selection?.length)return;resetReview();setFiles([]);setDetection(null);setError('');setNotice('');setBusy('Reading the order file…');
   try{const result=await readRetailerFiles(selection,retailer);const detected=detectHistoryLayout(result[0].table,retailer);if(detected.outcome==='not-orders')throw Error(detected.message+(retailer==='Amazon'?' '+ORDER_FILE_HINT:''));setFiles(result);setFileIndex(0);setMapping(detected.mapping);setUsd(detected.assumeUsd);setMode(detected.mode);setDetection(detected);}
   catch(e){setError(e.message);}finally{setBusy('');}
 }
 function selectFile(i){resetReview();setFileIndex(i);const detected=detectHistoryLayout(files[i].table,retailer);setMapping(detected.mapping);setUsd(detected.assumeUsd);setMode(detected.mode);setDetection(detected);}
 async function makePreview(){
   setError('');setNotice('');resetReview();setBusy('Checking orders against saved receipts…');
   try{const result=fileOrders({table,mapping,retailer,mode,from,to,assumeUsd:usd});await loadHeaders();setPreview(result);}
   catch(e){setError(e.message);}finally{setBusy('');}
 }
 const rows=useMemo(()=>{if(!headers||!preview)return [];const index=historyDuplicateIndex(headers);return preview.orders.map(o=>({...o,duplicate:duplicateHistoryOrder(o,index)}));},[preview,headers]);
 const ready=rows.filter(o=>!o.problems.length&&o.duplicate.kind==='new'&&!o.warnings.length);
 const selectedRows=rows.filter(o=>selected[o.key]&&!o.problems.length&&o.duplicate.kind!=='existing'&&(o.duplicate.kind!=='possible'||possible[o.key]));
 const saved=useMemo(()=> (headers||[]).filter(h=>retailerFor(h.store)===retailer&&(h.orderDate||toInputDate(h.date))>=from&&(h.orderDate||toInputDate(h.date))<=to).sort((a,b)=>b.date-a.date),[headers,retailer,from,to]);
 function toggle(o){setConfirmed(false);setSelected(old=>{const copy={...old};if(copy[o.key])delete copy[o.key];else if(Object.keys(copy).length<MAX_HISTORY_BATCH)copy[o.key]=true;return copy;});}
 async function save(){
   if(!confirmed||!selectedRows.length||busy)return;
   setBusy('Saving reviewed orders…');setError('');setNotice('');
   try{const result=await saveRetailerOrders(ctx,selectedRows.map(order=>({order,possibleConfirmed:!!possible[order.key]})),confirmed);
      const count=result.filter(r=>r.status==='saved').length,duplicates=result.filter(r=>r.status==='duplicate').length,fail=result.filter(r=>r.status==='error');
      setNotice(`${count} order${count===1?'':'s'} saved. ${duplicates} already saved or skipped as duplicates.`);
      const nextSelected={};fail.forEach(r=>{nextSelected[r.key]=true;});setSelected(nextSelected);setConfirmed(false);
      if(fail.length)setError(`${fail.length} not saved: ${[...new Set(fail.map(r=>r.message))].join(' ')}`);
      await loadHeaders();
   }catch(e){setError(e.message);}finally{setBusy('');}
 }
 async function scan(more=false){
   setBusy('Finding retailer receipt emails…');setError('');
   try{checkDateRange(from,to);const r=await scanRetailerGmail({retailer,from,to,pageToken:more?next:null});setMessages(old=>[...new Map([...(more?old:[]),...r.messages].map(m=>[m.id,m])).values()]);setNext(r.nextPageToken);if(!r.messages.length)setNotice('No matching receipt emails on this page.');}
   catch(e){setError(e.message);}finally{setBusy('');}
 }
 async function read(m){
   setBusy('Reading selected receipt…');setError('');setEmailDraft(null);
   try{const full=await readRetailerGmailMessage(m,retailer);const r=await extractReceiptText(await withAttachments(full),[],backend.getApp(),account?.categories);setEmailDraft({message:full,res:r,orderId:r.orderId||'',date:r.date?toInputDate(r.date):'',total:r.total??'',usd:false});}
   catch(e){setError(e.message);}finally{setBusy('');}
 }
 async function addEmail(){
   setError('');setBusy('Checking the order…');
   try{if(!emailDraft.usd)throw Error('Confirm USD before proceeding.');const o=emailHistoryOrder({...emailDraft,retailer,from,to});await loadHeaders();setPreview(old=>({orders:[...new Map([...(old?.orders||[]),o].map(x=>[x.key,x])).values()],problems:[],outside:0}));setConfirmed(false);setEmailDraft(null);}
   catch(e){setError(e.message);}finally{setBusy('');}
 }
 async function viewLines(id){
   if(savedLines[id]){setSavedLines(old=>{const copy={...old};delete copy[id];return copy;});return;}
   setBusy('Loading saved items…');setError('');
   try{const lines=await backend.listReceiptLines(ctx.accountId,id);setSavedLines(old=>({...old,[id]:lines}));}catch(e){setError(e.message);}finally{setBusy('');}
 }
 function changeTab(t){reset();setTab(t);}
 const mappingKeys=Object.keys(HISTORY_FIELDS);
 const advancedChanged=()=>{resetReview();setUsd(false);setDetection(old=>old?{...old,outcome:'needs-review',assumeUsd:false,message:'Advanced file settings were changed. Verify the selected fields against the original export.'}:null);};
 const readyToPreview=Boolean(mode&&mapping.orderId&&mapping.date&&(mode==='unit'?mapping.unitPrice:mapping.total)&&(mode==='summary'||mapping.product&&mapping.quantity)&&(mapping.currency||usd));
 return <Sheet title="Purchase history" wide onClose={()=>{if(!busy)onClose();}}>
  <div className="history-import" ref={root}>
   <p className="muted">Import completed orders without changing lists or receipt photos. Saved orders are visible to members of <strong>{account?.name||'this list'}</strong>.</p>
   <div className="history-tabs" role="group" aria-label="Purchase history view">{[['file','Import file'],['email','Receipt email'],['saved','Saved orders']].map(([id,label])=><button key={id} className={'btn'+(tab===id?' primary':'')} aria-pressed={tab===id} disabled={!!busy} onClick={()=>changeTab(id)}>{label}</button>)}</div>
   <div className="history-fields">
    <label className="field"><span>Retailer</span><select className="input" value={retailer} disabled={!!busy} onChange={e=>{reset();setRetailer(e.target.value);}}>{RETAILERS.map(x=><option key={x}>{x}</option>)}</select></label>
    <label className="field"><span>From</span><input className="input" type="date" value={from} max={to||today} disabled={!!busy} onChange={e=>{resetReview();setMessages([]);setNext(null);setEmailDraft(null);setFrom(e.target.value);}}/></label>
    <label className="field"><span>Through</span><input className="input" type="date" value={to} max={today} disabled={!!busy} onChange={e=>{resetReview();setMessages([]);setNext(null);setEmailDraft(null);setTo(e.target.value);}}/></label>
   </div>
   {tab==='file'&&<>
    <div className="card history-help"><strong>1. Get your order history</strong><p>{help.text}</p><a href={help.url} target="_blank" rel="noopener noreferrer">{help.label} ↗</a></div>
    <div className="card history-help"><strong>2. Choose a file</strong><p className="muted">CSV or TSV{retailer==='Amazon'?' or Amazon order ZIP':''}, up to 20 MB. The file is parsed on your device, not uploaded. Check whether amounts include taxes, discounts and fees.</p>
    <label className={'btn block'+(busy?' is-disabled':'')}>Choose order file<input aria-label="Choose order file" className="sr-only" type="file" multiple={retailer==='Amazon'} accept={retailer==='Amazon'?'.csv,.tsv,.zip':'.csv,.tsv'} disabled={!!busy} onChange={e=>{chooseFile(Array.from(e.target.files||[]));e.target.value='';}}/></label>
    {table&&<>{files.length>1?<label className="field"><span>Order file</span><select className="input" value={fileIndex} onChange={e=>selectFile(Number(e.target.value))} disabled={!!busy}>{files.map((f,i)=><option key={i} value={i}>{f.name}</option>)}</select></label>:<p><strong>{files[fileIndex].name}</strong></p>}
    <p>{table.rows.length.toLocaleString()} rows found.</p>
    {detection?.outcome==='automatic'?<p role="status"><strong>Order fields detected automatically.</strong> {detection.description}. {mapping.currency?'Currency read from the file.':'USD identified in the amounts.'}</p>:<p className="history-warning">{detection?.message}</p>}
    {detection?.outcome==='automatic'&&detection?.message&&<p className="muted">{detection.message}</p>}
    <details><summary>Advanced file settings (optional)</summary><label className="field"><span>How are prices recorded?</span><select className="input" value={mode} disabled={!!busy} onChange={e=>{advancedChanged();setMode(e.target.value);}}><option value="">Not identified</option><option value="line">Total for each item line</option><option value="unit">Price per unit × quantity</option><option value="summary">Total for the whole order (no items)</option></select></label><div className="history-mapping">{mappingKeys.map(k=><label className="field" key={k}><span>{labels[k]}</span><select className="input" value={mapping[k]||''} disabled={!!busy} onChange={e=>{advancedChanged();setMapping(old=>({...old,[k]:e.target.value}));}}><option value="">Not mapped</option>{table.headers.map(h=><option key={h}>{h}</option>)}</select></label>)}</div>
    {!mapping.currency&&!detection?.assumeUsd&&<label className="history-check"><input type="checkbox" checked={usd} disabled={!!busy} onChange={e=>{resetReview();setUsd(e.target.checked);}}/> I checked the original receipt and confirmed that this file is in US dollars (USD).</label>}</details>
    {!readyToPreview&&<p className="muted">If you don't know these details, choose the original retailer order export instead. Nothing will be saved from this file.</p>}
    <button className="btn primary block" disabled={!!busy||!readyToPreview} onClick={makePreview}>Preview orders</button></>}
    </div>
   </>}
   {tab==='email'&&<div className="card history-help"><strong>Find retailer receipt emails</strong><p>Search your signed-in Gmail for the selected retailer and dates, 30 messages at a time. Reading a receipt uses your existing AI receipt reader. Nothing is saved until reviewed.</p>
   {DEMO_MODE?<p className="muted">Gmail is unavailable in demo mode. Try the file importer instead.</p>:<button className="btn primary block" disabled={!!busy} onClick={()=>scan(false)}>Scan retailer email</button>}
   {messages.map(m=><div className="history-email" key={m.id}><div><strong>{m.subject||'Receipt email'}</strong><p className="muted">{fmtDate(m.date,{withYear:true})}</p></div><button className="btn" disabled={!!busy} onClick={()=>read(m)}>Read</button></div>)}
   {next&&<button className="btn block" disabled={!!busy} onClick={()=>scan(true)}>Load next 30 emails</button>}
   {emailDraft&&<div className="history-help"><strong>Review this receipt</strong><p>{emailDraft.message.subject}</p>
    {['orderId','date','total'].map(k=><label className="field" key={k}><span>{({orderId:'Exact order ID',date:'Purchase date',total:'Order total'})[k]}</span><input className="input" type={k==='date'?'date':k==='total'?'number':'text'} step={k==='total'?'0.01':undefined} value={emailDraft[k]} onChange={e=>setEmailDraft(old=>({...old,[k]:e.target.value}))}/></label>)}
    <Lines lines={emailDraft.res?.items||[]} total={emailDraft.total}/><details><summary>Original email text</summary><p className="history-email-text">{emailDraft.message.text}</p></details>
    <label className="history-check"><input type="checkbox" checked={emailDraft.usd} onChange={e=>setEmailDraft(old=>({...old,usd:e.target.checked}))}/> This is a completed USD purchase, not canceled or refunded.</label><button className="btn primary block" disabled={!emailDraft.usd||!!busy} onClick={addEmail}>Add to import review</button>
   </div>}</div>}
   {tab!=='saved'&&preview&&<div className="card history-help">
    <strong>3. Review and save</strong><div className="history-stats"><div><strong>{rows.length}</strong><span>Orders</span></div><div><strong>{rows.filter(o=>o.duplicate.kind==='existing').length}</strong><span>Already saved</span></div><div><strong>{rows.filter(o=>o.problems.length).length}</strong><span>Excluded</span></div></div>
    <p>{preview.outside||0} outside dates; {preview.problems?.length||0} invalid rows or orders. {selectedRows.length} selected · {fmtMoney(selectedRows.reduce((a,b)=>a+b.total,0))}.</p>
    {!!preview.problems?.length&&<details><summary>Skipped records</summary>{preview.problems.slice(0,30).map((p,i)=><p key={i}>{p.row?`Row ${p.row}: `:''}{p.reason}</p>)}</details>}
    <button className="btn block" disabled={!!busy||!ready.length} onClick={()=>{setSelected(Object.fromEntries(ready.slice(0,MAX_HISTORY_BATCH).map(o=>[o.key,true])));setConfirmed(false);}}>Select ready orders (up to 100)</button>
    {rows.slice(0,limit).map(o=><article className="history-order" key={o.key}>
      <label className="history-check"><input type="checkbox" checked={!!selected[o.key]} disabled={!!busy||!!o.problems.length||o.duplicate.kind==='existing'||o.duplicate.kind==='possible'&&!possible[o.key]} onChange={()=>toggle(o)}/><span><strong>{o.date} · {fmtMoney(o.total)}</strong><span className="history-id">Order {o.orderId}</span></span></label>
      {o.duplicate.kind==='existing'&&<p className="muted">Already saved, skipped.</p>}
      {o.duplicate.kind==='possible'&&<label className="history-check"><input type="checkbox" checked={!!possible[o.key]} onChange={e=>{setConfirmed(false);setPossible(old=>({...old,[o.key]:e.target.checked}));if(!e.target.checked)setSelected(old=>{const n={...old};delete n[o.key];return n;});}}/> Same retailer, date and total as a receipt without an order ID. I verified this is a separate order.</label>}
      {o.problems.map(x=><p className="history-warning" key={x}>{x}</p>)}{o.warnings.map(x=><p className="history-warning" key={x}>{x}</p>)}
      <details><summary>{o.summaryOnly?'Order summary':`${o.lines.length} item lines`}</summary><Lines lines={o.lines} total={o.total} summaryOnly={o.summaryOnly}/></details>
    </article>)}
    {rows.length>limit&&<button className="btn block" onClick={()=>setLimit(x=>x+30)}>Show 30 more</button>}
    <label className="history-check"><input type="checkbox" disabled={!selectedRows.length||!!busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified selected order IDs, totals, item amounts, USD currency and completion; no known returns or refunds.</label>
    <button className="btn primary block" disabled={!confirmed||!selectedRows.length||!!busy} onClick={save}>Save {selectedRows.length} selected order{selectedRows.length===1?'':'s'}</button>
   </div>}
   {tab==='saved'&&<div className="card history-help"><strong>Saved {retailer} orders</strong><p className="muted">Order totals as recorded, not net of later refunds. Older history is loaded separately from the recent receipts list. Insights includes receipt totals and itemized orders within the selected dates and available history.</p>
   <div className="history-stats"><div><strong>{headers?saved.length:'…'}</strong><span>Orders</span></div><div><strong>{fmtMoney(saved.reduce((s,h)=>s+(Number(h.total)||0),0))}</strong><span>Recorded totals</span></div></div>
   {!saved.length&&headers&&<p>No orders in this date range.</p>}
   {saved.slice(0,limit).map(h=><article className="history-order" key={h.id}><div className="history-line"><strong>{fmtDate(h.date,{withYear:true})}</strong><strong>{fmtMoney(h.total)}</strong></div><p className="history-id">{h.orderId||'Receipt without order ID'} · {h.source==='retailer_import'?'Imported':'Saved receipt'}</p><button className="btn block" disabled={!!busy} onClick={()=>viewLines(h.id)}>{savedLines[h.id]?'Hide items':'View purchased items'}</button>{savedLines[h.id]&&<Lines lines={savedLines[h.id]} total={h.total} summaryOnly={h.summaryOnly}/>}</article>)}
   {saved.length>limit&&<button className="btn block" onClick={()=>setLimit(x=>x+30)}>Show 30 more</button>}</div>}
   {busy&&<p role="status" className="history-status">{busy}</p>}
   {notice&&<p role="status" className="history-status">{notice}</p>}
   {error&&<p role="alert" className="history-warning">{error}</p>}
  </div>
 </Sheet>;
}
