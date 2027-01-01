import { Fragment,useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import PurchaseHistoryImport from './PurchaseHistoryImport.jsx';
import { compressImage, extractReceiptSections, validateReceiptSections, isImageFile, toReadableImage } from '../lib/receipts.js';
import ReceiptCaptureDraft from './ReceiptCaptureDraft.jsx';
import ReceiptEvidenceGallery from './ReceiptEvidenceGallery.jsx';
import LinkedRefundSheet from './LinkedRefundSheet.jsx';
import {isRefundReceipt,linkedRefunds,receiptRefundSummary} from '../lib/linkedRefunds.js';
import {receiptReviewTotals} from '../lib/receiptReviewTotals.js';
import {receiptSaveIssues,receiptSaveFailure} from '../lib/receiptSaveIssues.js';
import {isProtectedCapture,receiptCaptureIdentity} from '../lib/receiptCapture.js';
import {receiptPhotoIds,verifiedReceiptPhoto,loadReceiptPhotos,receiptPdfName,buildReceiptPdf,saveReceiptPdf} from '../lib/receiptDownload.js';
import { decodeQr, parseQr, qrHost } from '../lib/qr.js';
import { bestMatch } from '../lib/match.js';
import { saveReceipt, deleteReceipt, deleteReceipts, isOnList, receiptCheckCandidates, assignReceiptToList } from '../data/actions.js';
import { shoppingTrips, tripKey } from '../lib/shoppingLists.js';
import { usePick, ConfirmDelete, plural } from './Pick.jsx';
import { fmtMoney, fmtDate, toInputDate, fromInputDate, fmtQty } from '../lib/format.js';
import { normalizeName } from '../lib/parse.js';
import { DEMO_MODE, can } from '../lib/config.js';
import { aiErrorMessage } from '../lib/errors.js';
import { CameraIcon } from './Icons.jsx';
import { extractReceiptText } from '../lib/receipts.js';
import { fetchInbox, fetchInboxItem, withAttachments, ackInbox, cachedRead, cacheRead, dropRead, keptIds, keepId, dropKept } from '../lib/emailReceipts.js';
import { planLines, alreadySaved, looksLikeReceipt, INBOX_ADDRESS } from '../lib/inbox.js';
import { HOUSEHOLD_CATEGORIES, householdCategories, isHouseholdList, foldCategory } from '../lib/categories.js';
import { emailTrip, notTravelIds } from '../lib/expenses.js';
import FitText from './FitText.jsx';
import AiNote from './AiNote.jsx';
import AiUsageCard from './AiUsageCard.jsx';
import { canIncludeEmail, needsManualEmail, blankEmailLine } from '../lib/manualEmailReceipt.js';
import { isPdfFile } from '../lib/pdfPages.js';
import { takeSharedFile } from '../lib/shareTarget.js';
import { scanBothEmailSources, dismissGmail } from '../lib/gmailScan.js';
import { isReceiptCandidate } from '../lib/emailCandidates.js';

// Android phones with the app installed list it in their Share menu.
const CAN_SHARE_IN = typeof window !== 'undefined' && /Android/i.test(navigator.userAgent || '') && window.matchMedia?.('(display-mode: standalone)').matches;

export default function ReceiptsView(){const {account}=useApp();return <ReceiptWorkspace key={account?.id||'no-account'} />;}
function ReceiptWorkspace() {
  const { ctx, account, items, receipts, purchases, backend, showToast } = useApp();
  // Any receipt may be selected; retention still prohibits deletion of saved evidence.
  const retained=r=>isProtectedCapture(r)||r.source==='retailer_import'||isRefundReceipt(r)||linkedRefunds(receipts,r.id).length>0;
  const rPick = usePick(receipts.map(r=>r.id));
  const pickedReceipts=receipts.filter(r=>rPick.has(r.id));
  const canDeletePicked=pickedReceipts.length>0&&pickedReceipts.every(r=>!retained(r));
  const canDownloadPicked=pickedReceipts.length>0&&pickedReceipts.every(r=>receiptPhotoIds(r).length>0);
  const [downloading,setDownloading]=useState(false);
  const downloadLock=useRef(false);
  async function downloadReceipts(list){
    if(downloadLock.current||!list.length)return;
    downloadLock.current=true;setDownloading(true);
    try{
      const images=[];
      for(const receipt of list)images.push(...await loadReceiptPhotos(receipt,id=>backend.getDocData(ctx.accountId,'receiptImages',id)));
      const pdf=await buildReceiptPdf(images);
      saveReceiptPdf(pdf,list.length===1?receiptPdfName(list[0]):'shopping-receipts.pdf');
      showToast('Receipt PDF sent to your device downloads.');
    }catch(e){showToast(e?.message||"Could not download the receipt. Try again.");}
    finally{downloadLock.current=false;setDownloading(false);}
  }
  const [historyOpen,setHistoryOpen]=useState(false);
  const [delAsk, setDelAsk] = useState(false);
  async function deletePicked() {
    const list = receipts.filter((r) => rPick.has(r.id));
    setDelAsk(false);
    if (!list.length) return;
    if(list.some(retained)){showToast('Saved capture sections and their receipts are retained. Select legacy receipts separately.');return;}
    try {
      const undo = await deleteReceipts(ctx, list, purchases);
      rPick.stop();
      showToast(`Deleted ${plural(list.length, 'receipt')} and ${list.length === 1 ? 'its' : 'their'} purchases`, undo, 12000);
    } catch (e) {
      showToast("Couldn't delete those receipts. Check your connection and try again.");
    }
  }
  const [over,setOver]=useState(false),[busy,setBusy]=useState(''),[review,setReview]=useState(null),[viewing,setViewing]=useState(null);
  const [sections,setSections]=useState([]),[readError,setReadError]=useState('');
  const cameraRef=useRef(),pickRef=useRef(),working=useRef(false),live=useRef(true),cache=useRef(null),draftRef=useRef([]);
  useEffect(()=>()=>{live.current=false;cache.current=null;},[]);
  const key=sections.map(s=>s.hash||s.id).join('|');
  const hasRead=cache.current?.key===key;
  function changeSections(next){draftRef.current=next;if(!next.length)cache.current=null;setReadError('');setSections(next);}
  function clearInputs(){if(cameraRef.current)cameraRef.current.value='';if(pickRef.current)pickRef.current.value='';}
  function discardDraft(){changeSections([]);setReview(null);}
  useEffect(()=>{const onPaste=e=>{if(review||viewing||working.current)return;const files=[...(e.clipboardData?.files||[])].filter(isImageFile);if(files.length){e.preventDefault();handleFiles(files);}};window.addEventListener('paste',onPaste);return()=>window.removeEventListener('paste',onPaste);});
  useEffect(()=>{let mounted=true;takeSharedFile().then(f=>{if(mounted&&f)handleFiles([f]);});return()=>{mounted=false;};},[]);
  async function handleFiles(input,replace=null){
    const files=Array.from(input||[]),present=draftRef.current;if(!files.length||working.current||review)return;
    const pdf=files.filter(isPdfFile);
    if(pdf.length&&(files.length!==1||replace!==null||present.length)){showToast('Choose one PDF for a new receipt, or add photos to the current draft.');clearInputs();return;}
    if(!pdf.length&&(files.some(f=>!isImageFile(f))||present.length+files.length-(replace!==null?1:0)>6)){showToast('Use up to six photos of the same receipt. No sections were added.');clearInputs();return;}
    working.current=true;setBusy('Preparing receipt sections…');
    try {
      let added=[];
      if(pdf.length){const {readPdf}=await import('../lib/pdfPages.js');const document=await readPdf(pdf[0],{maxPages:6,maxSide:1800});
        if(document.skipped)throw new Error('This PDF has '+document.pageCount+' pages. Export up to six pages of this one receipt; no pages were saved.');
        added=document.images.map((src,i)=>({id:crypto.randomUUID(),src,qr:null,name:'PDF page '+(i+1)}));
      }else{
        for(let file of files){file=await toReadableImage(file);const qr=parseQr(await decodeQr(file)),src=await compressImage(file);added.push({id:crypto.randomUUID(),src,qr,name:file.name||'Receipt photo'});}
      }
      added=await Promise.all(added.map(async p=>({...p,hash:(await receiptCaptureIdentity([p.src])).captureHash})));
      const next=replace===null?[...present,...added]:present.map((p,i)=>i===replace?added[0]:p);
      validateReceiptSections(next.map(s=>s.src));await receiptCaptureIdentity(next.map(s=>s.src));if(live.current)changeSections(next);
    }catch(err){if(live.current)showToast(err?.message||"Couldn't prepare that receipt. No sections were added.");}
    finally{working.current=false;if(live.current){setBusy('');clearInputs();}}
  }
  function reorder(i,delta){if(working.current)return;const next=[...sections],j=i+delta;if(j<0||j>=next.length)return;[next[i],next[j]]=[next[j],next[i]];changeSections(next);}
  function prepareReview(result,identity){
    const qrs=[...new Map(sections.filter(s=>s.qr).map(s=>[s.qr.raw,s.qr])).values()],qr=qrs.length===1?qrs[0]:null;
    const issues=[...(result?.issues||[])];if(qrs.length>1)issues.push('Different QR codes were found. Verify these sections belong to one receipt.');
    const lines=(result?.items||[]).map(ln=>{const m=bestMatch(ln,items);return {...ln,itemId:m.item?.id||'',newName:ln.name||ln.rawText||'',skip:false};});
    return {store:result?.store||qr?.store||'',date:result?.date||qr?.date||null,total:result?.total??qr?.total??null,tax:result?.tax??null,subtotal:result?.subtotal??null,discount:result?.discount??null,orderId:result?.orderId||'',images:sections.map(s=>s.src),image:sections[0]?.src||'',captureId:identity?.id||null,lines,qr,issues,overlapRemoved:result?.overlapRemoved??null,capture:true};
  }
  async function readReceipt(){
    if(working.current||!sections.length)return;if(cache.current?.key===key){setReview(cache.current.data);return;}
    working.current=true;setBusy('Reading all sections together…');setReadError('');
    try{const images=sections.map(s=>s.src);validateReceiptSections(images);const identity=await receiptCaptureIdentity(images);const existing=receipts.find(r=>r.id===identity.id);if(existing){if(live.current){showToast('This exact receipt capture is already saved.');setViewing(existing);}return;}
      const cats=isHouseholdList(account)?householdCategories(account?.categories):account?.categories||HOUSEHOLD_CATEGORIES;
      const result=await extractReceiptSections(images,items.map(i=>i.name),backend.getApp(),cats);
      if(live.current){const data=prepareReview(result,identity);cache.current={key,data};setReview(data);}
    }catch(err){if(live.current)setReadError(aiErrorMessage(err,'Receipt reading'));}
    finally{working.current=false;if(live.current)setBusy('');}
  }
  async function manualReview(){if(working.current||!sections.length)return;try{const identity=await receiptCaptureIdentity(sections.map(s=>s.src));if(!live.current)return;const data=prepareReview({issues:['AI reading was unavailable. Check the receipt sections and enter missing details manually.']},identity);cache.current={key,data};setReview(data);}catch(e){if(live.current)showToast(e.message);}}

  return (
    <>
      <div className="section-h" style={{ marginTop: 4 }}>
        <div>
          <h1>Receipts</h1>
          <p className="small muted">Prices from receipts show next to items on your list and feed the spending charts.</p>
        </div>
      </div>

      <AiUsageCard />
      <button className="btn block history-entry" onClick={()=>setHistoryOpen(true)}>Import / view purchase history</button>
      {historyOpen&&<PurchaseHistoryImport onClose={()=>setHistoryOpen(false)}/>}
      <div
        className={`drop receipt-capture-drop${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); handleFiles(e.dataTransfer.files); }}
        aria-busy={!!busy}
      >
        <CameraIcon />
        <strong style={{ color: 'var(--bb)', fontSize: '1.1rem' }}>{busy || 'Add a receipt'}</strong>
        <span className="small muted">{busy ? 'This takes a few seconds.' : `Take a photo of each receipt section, or choose up to six photos or one PDF.${CAN_SHARE_IN ? ' In Gmail or Files, you can also tap Share and pick Shopping List.' : ''} All sections are read together as one receipt.`}</span>
        <div className="drop-actions">
          {/* Two inputs: "capture" opens the camera straight away on phones but hides the photo library, so choosing a saved photo needs its own input without it. */}
          <label className={`btn primary${busy ? ' is-disabled' : ''}`}>
            {sections.length ? 'Take another photo' : 'Take photo'}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => handleFiles(e.target.files)} disabled={!!busy} />
          </label>
          <label className={`btn${busy ? ' is-disabled' : ''}`}>
            Choose photos / PDF
            <input ref={pickRef} type="file" multiple accept="image/*,.heic,.heif,application/pdf,.pdf" className="sr-only" onChange={(e) => handleFiles(e.target.files)} disabled={!!busy} />
          </label>
        </div>
        <AiNote what="receipt sections" />
      </div>
      <ReceiptCaptureDraft sections={sections} busy={busy} onReorder={reorder} onRetake={(i,f)=>handleFiles([f],i)} onRemove={i=>changeSections(sections.filter((_,j)=>i!==j))} onDiscard={discardDraft} onRead={readReceipt} onManual={readError.includes('A refund receipt was detected')?null:manualReview} readError={readError} hasRead={hasRead} />
      {DEMO_MODE && <p className="tiny muted" style={{ marginTop: 6 }}>Demo mode returns synthetic receipt lines for testing.</p>}

      <EmailedReceipts />

      <div className="section-h past-receipts-header">
        <h2>Past receipts <span className="receipt-history-count">({receipts.length})</span></h2>
        {!rPick.on&&receipts.length>0&&<button type="button" className="btn receipt-select-btn" aria-label="Select receipts" aria-pressed={false} onClick={()=>rPick.start()}>Select</button>}
      </div>
      {receipts.length>0&&<div className="receipt-selection-info">
        {rPick.on&&<div className="receipt-selection-toolbar" aria-label="Receipt selection">
          <strong aria-live="polite">{rPick.count} selected</strong>
          <button type="button" className="btn" onClick={rPick.all}>{rPick.allOn?'Select none':'Select all'}</button>
          <button type="button" className="btn" onClick={rPick.stop}>Cancel</button>
        </div>}
        <p>{rPick.on?'Choose receipts to download or delete. Protected receipts cannot be deleted.':'Tap a receipt to open it. Use Select to choose multiple receipts.'}</p>
        {rPick.on&&<div className="receipt-selection-toolbar">
          <button type="button" className="btn primary" disabled={!canDownloadPicked||downloading} onClick={()=>downloadReceipts(pickedReceipts)}>{downloading?'Preparing PDF…':'Download selected (PDF)'}</button>
          <button type="button" className="btn danger" disabled={!canDeletePicked||downloading} onClick={()=>setDelAsk(true)}>Delete selected</button>
          {rPick.count>0&&!canDownloadPicked&&<p>Select only receipts with saved photos to download.</p>}
        </div>}
      </div>}
      {receipts.length === 0 ? (
        <div className="card empty"><p>No receipts yet. Older receipts work too: the purchase date comes from the receipt.</p></div>
      ) : (
        <div className="receipt-card-list" aria-label="Past receipt cards">
          {receipts.map((r) => (
            <ReceiptRow key={r.id} r={r} picking={rPick.on} picked={rPick.has(r.id)}
              retained={retained(r)} onOpen={()=>rPick.on?rPick.toggle(r.id):setViewing(r)} onToggle={()=>rPick.toggle(r.id)} onDownload={receiptPhotoIds(r).length?()=>downloadReceipts([r]):null} downloading={downloading} />
          ))}
        </div>
      )}
      {delAsk && rPick.count > 0 && (
        <ConfirmDelete title={`Delete ${plural(rPick.count, 'receipt')}?`} count={rPick.count} onCancel={() => setDelAsk(false)} onConfirm={deletePicked}>
          <p>This deletes {rPick.count === 1 ? 'the receipt' : `these ${rPick.count} receipts`}, their photos, and purchases added from them for everyone who shares the list. Purchases you logged before scanning stay in history.</p>
          <p className="small muted">Items stay on or off your list as they are now. You can tap Undo for a few seconds after.</p>
        </ConfirmDelete>
      )}

      <Inventory purchases={purchases} />

      {review && <ReceiptReview data={review} onClose={() => setReview(null)} onDraftChanged={data=>{cache.current={key,data};}} onSaved={(n) => { discardDraft(); showToast(n ? `Saved receipt with ${plural(n, 'purchase')}.` : 'Receipt saved.'); }} />}
      {viewing && <ReceiptDetail key={viewing.id} receipt={viewing} onViewReceipt={setViewing} onClose={() => setViewing(null)} onDelete={async () => { await deleteReceipt(ctx, viewing, purchases); setViewing(null); showToast('Receipt deleted.'); }} />}
    </>
  );
}

function ReceiptReview({ data, onClose, onSaved, onDraftChanged }) {
  const { ctx, items, purchases, receipts=[] } = useApp();
  const capture=data.capture===true,manual=!!data.manualEmail;
  const careful=capture||manual;
  const [showOriginal,setShowOriginal]=useState(false);
  const ReviewBody=careful?'div':Fragment;
  const [head, setHeadState] = useState({ store: data.store, date: data.date, total: data.total, subtotal:data.subtotal??null, tax:data.tax??null, discount:data.discount??null, orderId:data.orderId||'',orderIdVerified:!!data.orderIdVerified });
  const [confirmed,setConfirmed]=useState(false),[duplicateChecked,setDuplicateChecked]=useState(false);
  function setHead(next){setConfirmed(false);setDuplicateChecked(false);setHeadState(next);}
  const [lines, setLines] = useState(data.lines);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reviewId=useId();
  const fieldId=target=>reviewId+'-'+target;
  const savingRef = useRef(false);
  const receiptId = useRef(null);
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const set = (i, patch) => {setConfirmed(false);setLines(ls=>ls.map((l,j)=>j===i?{...l,...patch}:l));};
  const effective=lines.map(l=>l.duplicate?{...l,skip:true}:l);
  const kept = effective.filter(l=>!l.skip);
  const totals=receiptReviewTotals(lines,head);
  const sameAmount= careful&&head.store&&head.date&&head.total!=null ? receipts.filter(r=>r.id!==data.captureId&&normalizeName(r.store||'')===normalizeName(head.store)&&toInputDate(r.date)===toInputDate(head.date)&&r.total!=null&&Math.abs(Number(r.total)-Number(head.total))<=.01):[];
  useEffect(()=>{onDraftChanged?.({...data,...head,lines});},[head,lines]);
  const sum = kept.reduce((s, l) => s + (Number(l.lineTotal) || (Number(l.unitPrice) || 0) * (Number(l.quantity) || 1)), 0);
  const checks = receiptCheckCandidates(purchases, head.date);
  const reconciliation = effective.map((line) => {
    const candidates = !line.skip && line.itemId ? checks.filter((p) => p.itemId === line.itemId) : [];
    if (!candidates.length) return { candidates, choice: 'new' };
    if (line.purchaseChoice === 'new' || candidates.some((p) => p.id === line.purchaseChoice)) {
      return { candidates, choice: line.purchaseChoice };
    }
    const only = candidates.length === 1 ? candidates[0] : null;
    const sameStore = only && (!only.store || !head.store || normalizeName(only.store) === normalizeName(head.store));
    const uniqueLine = kept.filter((l) => l.itemId === line.itemId).length === 1;
    const choice = uniqueLine && sameStore && Number(only.qty) === (Number(line.quantity) || 1) ? only.id : '';
    return { candidates, choice };
  });
  const blockers=receiptSaveIssues({head,lines,reconciliation,capture,manual,confirmed,sameAmountCount:sameAmount.length,duplicateChecked,source:data.source,qr:data.qr});
  const blocked=target=>blockers.some(b=>b.target===target);
  function goTo(target){
    const el=document.getElementById(fieldId(target));
    if(!el)return;
    el.scrollIntoView({block:'center',behavior:'auto'});
    el.focus({preventScroll:true});
  }

  async function save() {
    if (savingRef.current || blockers.length) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      receiptId.current ||= ctx.backend.newId(ctx.accountId, 'receipts');
      const reviewedLines = effective.map((line, i) => ({ ...line, purchaseId: reconciliation[i].choice === 'new' ? null : reconciliation[i].choice }));
      await saveReceipt(ctx, { ...head, id: receiptId.current, tax: careful?head.tax:(data.tax??null), image: data.image, qrText: data.qr?.raw || '', qrUrl: data.qr?.url || '', source: data.source, emailId: data.emailId, orderId: careful?head.orderId:data.orderId, ...(manual?{manualEmail:true}:{}), ...(capture?{images:data.images,orderIdVerified:head.orderIdVerified===true}: {}) }, reviewedLines, purchases);
      onSaved(kept.length);
    } catch (err) {
      setError(receiptSaveFailure(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if(manual&&showOriginal)return <EmailDetail m={data.manualEmail} read={{status:"manual"}} onClose={()=>setShowOriginal(false)} onReturn={()=>setShowOriginal(false)} />;
  return (
    <Sheet title={manual?"Include receipt manually":"Check the receipt"} onClose={()=>{if(!saving)onClose();}} wide>
      <ReviewBody {...(careful?{className:'receipt-capture-review'}:{})}>
      <p className="small muted" style={{ marginBottom: 12 }}>{manual?'Enter the store, purchase date and receipt total exactly as shown in the original email. You can save just the total or add the purchased items below. No AI read is used.':data.source === 'email'
        ? 'From an emailed receipt. Lines marked "Best guess" need your OK before they count as bought. Fix any wrong matches, skip lines you don\'t want tracked, then save.'
        : "Each line is matched to an item on your list. Fix any wrong matches, skip lines you don't want tracked, then save."}</p>
      {manual&&<button type="button" className="btn block" style={{marginBottom:12}} onClick={()=>setShowOriginal(true)}>See original email and attachments</button>}
      <div className="grid2">
        <label className="field"><span>Store</span><input id={fieldId('store')} aria-invalid={blocked('store')} className="input" value={head.store} onChange={(e) => setHead({ ...head, store: e.target.value,orderIdVerified:false })} /></label>
        <label className="field"><span>Date on receipt</span><input id={fieldId('date')} aria-invalid={blocked('date')} type="date" className="input" value={head.date ? toInputDate(head.date) : ''} max={toInputDate()} onChange={(e) => setHead({ ...head, date: fromInputDate(e.target.value),orderIdVerified:false })} /></label>
        <label className="field"><span>Receipt total</span><input id={fieldId('total')} aria-invalid={blocked('total')} className="input" inputMode="decimal" value={head.total ?? ''} onChange={(e) => setHead({ ...head, total: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      </div>

      {manual&&<div className="grid2 receipt-review-extra">
        <label className="field"><span>Tax (optional)</span><input id={fieldId('tax')} aria-invalid={blocked('tax')} className="input" inputMode="decimal" value={head.tax??''} onChange={e=>setHead({...head,tax:e.target.value===''?null:Number(e.target.value)})}/></label>
        <label className="field"><span>Receipt or order number (optional)</span><input className="input" value={head.orderId} onChange={e=>setHead({...head,orderId:e.target.value})}/></label>
      </div>}
      {data.qr && <QrNote qr={data.qr} />}
      {capture&&<>
        <div className="grid2 receipt-review-extra">
          {['subtotal','tax','discount'].map(k=><label key={k} className="field"><span>{k==='subtotal'?'Printed subtotal':k==='tax'?'Tax':'Discounts (if printed)'}</span><input id={fieldId(k)} aria-invalid={blocked(k)} className="input" inputMode="decimal" value={head[k]??''} onChange={e=>setHead({...head,[k]:e.target.value===''?null:Number(e.target.value)})}/></label>)}
          <label className="field"><span>Receipt number (if printed)</span><input className="input" value={head.orderId} onChange={e=>setHead({...head,orderId:e.target.value,orderIdVerified:false})}/></label>
        </div>
        {head.orderId.trim()&&<label className="row receipt-review-check"><input type="checkbox" checked={head.orderIdVerified} onChange={e=>setHead({...head,orderIdVerified:e.target.checked})}/>I checked the printed receipt number.</label>}
        <ReceiptEvidenceGallery images={data.images.map((src,i)=>({id:i,src}))} name="Unsaved receipt" />
        <div className="receipt-review-coverage">
          <strong>{data.overlapRemoved==null?'Overlap not verified. Compare sections manually.':data.overlapRemoved+' overlapping photo lines matched once'}</strong><p>Mark a duplicate line only if it is the same printed line shown in two sections. Keep separate purchases.</p>
          {(data.issues||[]).length>0&&<ul>{data.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
        </div>
      </>}

      <div id={fieldId('lines')} tabIndex={-1} className="receipt-lines-anchor" /><div className="rhead" aria-hidden="true"><span>Matches list item</span><span>Qty</span><span>Line total $</span></div>
      <div>
        {lines.map((ln, i) => (
          <div key={i} className={`rline${ln.skip||ln.duplicate ? ' skip' : ''}${blockers.some(b=>b.target.endsWith('-'+i))?' receipt-line-blocked':''}`}>
            <div className="grow">
              <div className="raw">{ln.rawText}</div>
              {capture&&<>{ln.sectionNumbers?.length>0&&<p className="receipt-line-source">Section {ln.sectionNumbers.join(', ')}</p>}{ln.overlapUncertain&&<p className="guess-note">Possible overlap. Compare the sections before counting this line.</p>}</>}
              <div style={{ fontWeight: 600 }}>{ln.itemId ? items.find((x) => x.id === ln.itemId)?.name : ln.newName}</div>
              {ln.weak && <div className="guess-note">Best guess. Is this {items.find((x) => x.id === ln.itemId)?.name || 'the right item'}?</div>}
            </div>
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={!ln.skip&&!ln.duplicate} disabled={!!ln.duplicate} onChange={(e) => set(i, { skip: !e.target.checked })} style={{ width: 22, height: 22 }} />
              Track
            </label>
            {capture&&<label className="row receipt-review-check"><input type="checkbox" aria-label="Duplicate photo line (already counted)" checked={!!ln.duplicate} onChange={e=>set(i,{duplicate:e.target.checked,purchaseChoice:undefined})}/>Duplicate line</label>}
            {!ln.skip&&!ln.duplicate && (
              <div className="controls">
                <select className="input" value={ln.itemId} onChange={(e) => set(i, { itemId: e.target.value, purchaseChoice: undefined })} aria-label={`Match for ${ln.rawText}`}>
                  <option value="">Add as a new item</option>
                  {sorted.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                </select>
                {careful&&!ln.itemId&&<label className="field receipt-manual-name"><span>Item name</span><input id={fieldId('name-'+i)} aria-invalid={blocked('name-'+i)} className="input" value={ln.newName||''} onChange={e=>set(i,{newName:e.target.value,name:e.target.value,rawText:ln.sectionNumbers?.length?ln.rawText:e.target.value})}/></label>}
                <label className="ctl"><span className="ctl-label">Qty</span><input id={fieldId('qty-'+i)} aria-invalid={blocked('qty-'+i)} className="input" inputMode="decimal" aria-label="Quantity" value={ln.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></label>
                <label className="ctl"><span className="ctl-label">Line total $</span><input id={fieldId('price-'+i)} aria-invalid={blocked('price-'+i)} className="input" inputMode="decimal" aria-label="Line total" value={ln.lineTotal ?? ''} onChange={(e) => set(i, { lineTotal: e.target.value === '' ? null : Number(e.target.value), unitPrice: null })} /></label>
              </div>
            )}
            {!!reconciliation[i].candidates.length && (
              <label className="field receipt-purchase-choice"><span>Already marked bought?{blocked('choice-'+i)?' (Needs your selection)':''}</span>
                <select id={fieldId('choice-'+i)} aria-invalid={blocked('choice-'+i)} className="input" value={reconciliation[i].choice} onChange={(e) => set(i, { purchaseChoice: e.target.value })} aria-label={`Purchase record for ${ln.rawText}`}>
                  <option value="" disabled>Choose how to record this purchase</option>
                  {reconciliation[i].candidates.map((p) => <option key={p.id} value={p.id}>
                    {`Attach to purchase · ${fmtQty(p.qty, p.unit) || '1'} · ${p.store || 'Store not recorded'}${p.total == null ? '' : ` · ${fmtMoney(p.total)}`} · ${new Date(p.purchasedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`}
                  </option>)}
                  <option value="new">Record as a separate purchase</option>
                </select>
              </label>
            )}
          </div>
        ))}
      </div>

      {manual&&<button type="button" className="btn block" style={{marginTop:12}} disabled={lines.length>=100} onClick={()=>{setConfirmed(false);setLines(ls=>[...ls,blankEmailLine()]);}}>Add purchased item</button>}
      {manual&&!kept.length&&<p className="small muted">Receipt total only. No item prices or quantities will be added to spending reports.</p>}
      {capture&&<button type="button" className="btn block" style={{marginTop:12}} onClick={()=>{setConfirmed(false);setLines(ls=>[...ls,{name:'',newName:'',rawText:'Manually entered line',quantity:1,lineTotal:null,itemId:'',sectionNumbers:[],skip:false}]);}}>Add missed line</button>}
      {capture&&<section className="card receipt-reconcile" aria-label="Receipt reconciliation"><h3>Check the totals</h3><div className="receipt-reconcile-grid">{[[totals.missing?'Known line amounts':'All receipt lines',totals.all],['Tracked purchases',totals.tracked],['Receipt total',totals.total]].map(([label,n])=><div key={label}><strong>{n==null?'—':fmtMoney(n)}</strong><span>{label}</span></div>)}</div><p>{totals.headerStatus==='matched'?'Printed subtotal, tax and total reconcile.':totals.headerStatus==='mismatch'?'Printed amounts do not reconcile. Check discounts, tax and the total.':'Printed subtotal, tax or total is unknown.'}</p><p>{totals.lineStatus==='matched'?'All counted receipt lines match the subtotal.':totals.lineStatus==='mismatch'?'Counted receipt lines differ from the subtotal by '+fmtMoney(Math.abs(totals.difference))+'. Check omitted or duplicate lines.':'Line totals cannot be fully reconciled yet.'}{totals.missing? ' '+totals.missing+' line amount(s) missing.':''}</p></section>}
      <div className="row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
        {!capture&&<span className="small">Tracked lines: <strong>{fmtMoney(sum)}</strong>{head.total != null && Math.abs(sum - head.total) > 0.05 ? <span className="muted"> (receipt says {fmtMoney(head.total)}, tax and skipped lines account for the gap)</span> : null}</span>}
      </div>
      {careful&&sameAmount.length>0&&<label className="row receipt-review-check"><input type="checkbox" id={fieldId('duplicate')} checked={duplicateChecked} onChange={e=>{setDuplicateChecked(e.target.checked);setConfirmed(false);}}/>A saved receipt has the same store, date and total. I checked Past receipts and confirmed this is a different transaction.</label>}
      {careful&&<label className="row receipt-review-check"><input type="checkbox" id={fieldId('confirmed')} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{manual?'I checked the original email and confirmed this is a real, separate purchase with the amounts entered.':'I checked all sections, totals and possible omissions or duplicates. Save as one receipt.'}</label>}
      {blockers.length>0&&<section id={fieldId('save-issues')} className="receipt-save-issues" aria-label="Why Save is unavailable">
        <h3 role="status" aria-live="polite">Can't save yet · {blockers.length} {blockers.length===1?'issue':'issues'} to resolve</h3>
        <p>Tap an issue to go straight to the field. Your receipt remains in review.</p>
        <ul>{blockers.map((b,i)=><li key={b.target+'-'+i}><button type="button" className="btn receipt-issue-link" onClick={()=>goTo(b.target)}>{b.message}<span aria-hidden="true">↑</span></button></li>)}</ul>
      </section>}
      {error && <div className="receipt-save-issues" role="alert"><h3>Receipt not confirmed saved</h3><p>{error}</p><p>Your review and original receipt are still here.</p></div>}
      <button type="button" className="btn primary block" style={{ marginTop: 12 }} onClick={save} aria-describedby={blockers.length?fieldId('save-issues'):undefined} disabled={saving || blockers.length>0}>{saving ? 'Saving…' : capture? `Save 1 receipt · ${kept.length} purchase${kept.length===1?'':'s'}` : kept.length ? `Save ${kept.length} purchase${kept.length === 1 ? '' : 's'}` : 'Save receipt'}</button>
      </ReviewBody>
    </Sheet>
  );
}

export function ReceiptDetail({ receipt, onClose, onDelete, onViewReceipt }) {
  const { backend, ctx, purchases, items, receipts = [], role, showToast } = useApp();
  const [images,setImages]=useState([]);
  const [confirm, setConfirm] = useState(false);
  const [downloading,setDownloading]=useState(false);
  const [shareFile,setShareFile]=useState(null),[sharing,setSharing]=useState(false);
  const [shareNote,setShareNote]=useState('');
  async function shareOriginal(){
    if(sharing||!images.length||images.some(p=>!p.src))return;
    setSharing(true);setShareNote('');
    try{
      const file=shareFile||new File([await buildReceiptPdf(images.map(p=>p.src))],receiptPdfName(receipt),{type:'application/pdf'});
      setShareFile(file);
      if(!navigator.share||!navigator.canShare?.({files:[file]})){
        setShareNote('File sharing is unavailable in this browser. Download the PDF and attach it in WhatsApp, email or Messages.');
        return;
      }
      if(navigator.userActivation&&!navigator.userActivation.isActive){
        setShareNote('Your PDF is ready. Tap Share receipt PDF to choose an app.');
        return;
      }
      await navigator.share({files:[file],title:receipt.store||'Receipt'});
    }catch(e){
      if(e.name!=='AbortError')setShareNote(e.name==='NotAllowedError'?'Your PDF is ready. Tap Share receipt PDF again to choose an app.':'Unable to share the PDF. Use Download receipt to save and attach it.');
    }finally{setSharing(false);}
  }
  async function shareDetails(){
    const detailLines=refund?(live.refundLines||[]).map(p=>`${p.name} × ${p.quantity}: ${fmtMoney(-p.amount)}`):lines.map(p=>`${p.name} × ${p.qty}: ${fmtMoney(p.total)}`);
    const text=[`${refund?'Refund · ':''}${receipt.store||'Receipt'}`,fmtDate(receipt.date,{withYear:true}),...detailLines,...(live.tax==null?[]:[`Tax: ${fmtMoney(live.tax)}`]),`Total: ${fmtMoney(receipt.total)}`].join('\n');
    setShareNote('');
    try{
      if(navigator.share){await navigator.share({title:receipt.store||'Receipt',text});return;}
      if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);setShareNote('Receipt details copied. Paste into WhatsApp, Gmail or Messages.');return;}
      setShareNote('Sharing is unavailable in this browser. Copy the receipt details below.');
    }catch(e){if(e.name!=='AbortError')setShareNote('Sharing is unavailable here. Open the app in your phone browser and try again.');}
  }
  async function downloadOriginal(){
    if(downloading||!images.length||images.some(p=>!p.src))return;
    setDownloading(true);
    try{saveReceiptPdf(await buildReceiptPdf(images.map(p=>p.src)),receiptPdfName(receipt));showToast('Receipt PDF sent to your device downloads.');}
    catch(e){showToast(e?.message||'Could not download the receipt. Try again.');}
    finally{setDownloading(false);}
  }
  const [recordingRefund,setRecordingRefund]=useState(false);
  const lines = purchases.filter((p) => p.receiptId === receipt.id);
  // The receipt can count toward one shopping list, such as Christmas 2026. Read it live, so the
  // choice shows as soon as it's saved.
  const live = receipts.find((r) => r.id === receipt.id) || receipt;
  const refund=isRefundReceipt(live), refundSummary=receiptRefundSummary(live,receipts), original=refund?receipts.find(r=>r.id===live.originalReceiptId):null;
  const listNames = [...new Map([...shoppingTrips(items), ...receipts.map((r) => r.shoppingTrip).filter(Boolean)].map((n) => [tripKey(n), n])).values()].sort((a, b) => a.localeCompare(b));
  const [assigning, setAssigning] = useState(false);
  const canEdit = can(role, 'spend');
  async function pickList(name) {
    setAssigning(true);
    try {
      const { checked: n, undo } = await assignReceiptToList(ctx, live, name, purchases);
      // Close the receipt once it is on a list; the toast says what happened and offers Undo.
      onClose();
      showToast(name ? `Added to ${name}.${n ? ` Checked off ${n} item${n === 1 ? '' : 's'}.` : ''}` : 'Taken off the shopping list.', undo);
    } catch (e) { console.error(e); showToast("Couldn't change the shopping list. Try again."); } finally { setAssigning(false); }
  }
  const fileName = `${receipt.store || 'receipt'}-${toInputDate(receipt.date || Date.now())}`;
  useEffect(()=>{
    let active=true;
    const ids=receiptPhotoIds(receipt);
    setImages(ids.map(id=>({id})));
    ids.forEach((id,i)=>backend.getDocData(ctx.accountId,'receiptImages',id).then(d=>{
      const valid=verifiedReceiptPhoto(receipt,d,i);
      if(active)setImages(old=>old.map((p,j)=>j===i?{id,src:valid?d.dataUrl:null,error:!valid}:p));
    }).catch(()=>{if(active)setImages(old=>old.map((p,j)=>j===i?{id,error:true}:p));}));
    return()=>{active=false;};
  },[ctx.accountId,receipt.id]);
  if(recordingRefund)return <LinkedRefundSheet original={live} onClose={()=>setRecordingRefund(false)} onSaved={()=>setRecordingRefund(false)} />;
  // The lines come first and use the full width, so names and prices are never covered.
  // The photo sits below as a small picture that opens full screen.
  return (
    <Sheet title={`${refund?'Refund · ':''}${receipt.store || 'Receipt'} · ${fmtDate(receipt.date, { withYear: true })}`} onClose={onClose} wide>
      <div className="receipt-download-top">
        {receiptPhotoIds(receipt).length>0&&<>
          <div className="receipt-export-actions">
            <button type="button" className="btn primary" disabled={downloading||!images.length||images.some(p=>!p.src)} onClick={downloadOriginal}>{downloading?'Preparing PDF…':'Download receipt (PDF)'}</button>
            <button type="button" className="btn" disabled={sharing||!images.length||images.some(p=>!p.src)} onClick={shareOriginal}>{sharing?'Preparing PDF…':'Share receipt PDF'}</button>
          </div>
          <p className="muted">{images.some(p=>p.error)?'A saved photo is unavailable. Reopen the receipt to retry.':!images.length||images.some(p=>!p.src)?'Loading saved receipt photos…':'PDF includes every saved photo section, in order.'}</p>
        </>}
        <button type="button" className="btn block" onClick={shareDetails}>Share receipt details</button>
        {shareNote&&<p role="status">{shareNote}</p>}
      </div>
      <table className="data receipt-lines">
        <tbody>
          {refund?(live.refundLines||[]).map((p,i)=><tr key={p.purchaseId||i}><td>{p.name}</td><td className="num">{p.quantity}</td><td className="num">{fmtMoney(-p.amount)}</td></tr>):lines.map((p) => <tr key={p.id}><td>{p.name}</td><td className="num">{p.qty}</td><td className="num">{fmtMoney(p.total)}</td></tr>)}
          {refund&&live.tax!==null&&<tr><td>Refunded tax</td><td/><td className="num">{fmtMoney(live.tax)}</td></tr>}
          <tr><td><strong>{refund?'Total refund':'Total'}</strong></td><td /><td className="num"><strong>{fmtMoney(receipt.total)}</strong></td></tr>
        </tbody>
      </table>
      {refund?<div className="card" style={{margin:'10px 0'}}><p>Linked to the purchase on {fmtDate(live.originalReceiptDate,{withYear:true})}.</p>{live.refundReference&&<p>Return reference: {live.refundReference}</p>}{original&&onViewReceipt&&<button type="button" className="btn block" onClick={()=>onViewReceipt(original)}>View original receipt</button>}</div>:<div className="card" style={{margin:'10px 0'}}>{refundSummary.refunds.length>0&&<><p>Refunded: {fmtMoney(refundSummary.refunded)} · <strong>Net paid: {fmtMoney(refundSummary.net)}</strong></p>{refundSummary.refunds.map(r=>onViewReceipt?<button key={r.id} className="btn block" type="button" onClick={()=>onViewReceipt(r)}>Refund {fmtDate(r.date,{withYear:true})} · {fmtMoney(-r.total)}</button>:<p key={r.id}>Refund {fmtDate(r.date,{withYear:true})} · {fmtMoney(-r.total)}</p>)}</>}{canEdit&&refundSummary.net>0&&<button type="button" className="btn block" onClick={()=>setRecordingRefund(true)}>Record refund</button>}</div>}
      {receipt.qrUrl && <p className="small" style={{ marginTop: 10 }}>QR code on the receipt: <a href={receipt.qrUrl} target="_blank" rel="noopener noreferrer">open on {qrHost(receipt.qrUrl)} ↗</a></p>}
      <ReceiptEvidenceGallery images={images} name={receipt.store||'Receipt'} fileName={fileName} download showToast={showToast} />
      {!refund&&receipt.source!=='retailer_import'&&<label className="field" style={{ marginTop: 14 }}>
        <span>Counts toward a shopping list</span>
        <select className="input" value={live.shoppingTrip || ''} disabled={assigning || !canEdit} onChange={(e) => pickList(e.target.value)}>
          <option value="">No list</option>
          {listNames.map((n) => <option key={tripKey(n)} value={n}>{n}</option>)}
        </select>
      </label>}
      {!refund&&receipt.source!=='retailer_import'&&!listNames.length && <p className="tiny muted">Make a trip list on the List page first, such as Christmas 2026.</p>}
      {!refund&&!refundSummary.refunds.length&&!isProtectedCapture(receipt)&&receipt.source!=='retailer_import'&&<button type="button" className="btn danger block" style={{ marginTop: 14 }} onClick={() => (confirm ? onDelete() : setConfirm(true))}>{confirm ? 'Tap again to delete the receipt' : 'Delete receipt'}</button>}
      {receipt.source==='retailer_import'&&<p className="muted">Imported order. Open Purchase history to see all saved items, including older orders.</p>}
      {isProtectedCapture(receipt)&&<p className="muted" style={{marginTop:12}}>Saved receipt sections are retained.</p>}
    </Sheet>
  );
}

function QrNote({ qr }) {
  const found = [qr.store && 'store', qr.date && 'date', qr.total != null && 'total'].filter(Boolean);
  return (
    <div className="card" style={{ margin: '10px 0', padding: 10 }}>
      <div className="small"><strong>QR code found.</strong>{' '}
        {found.length ? `It gave the ${found.join(', ')} above.` : 'It holds no store, date or total, so those come from the printed receipt.'}
      </div>
      {qr.url ? (
        <div className="small" style={{ marginTop: 4 }}>It links to <a href={qr.url} target="_blank" rel="noopener noreferrer">{qrHost(qr.url)} ↗</a>. The link is saved with the receipt.</div>
      ) : (
        <div className="tiny muted ellipsis" style={{ marginTop: 4 }}>{qr.raw}</div>
      )}
    </div>
  );
}

// Receipts forwarded to the app's Gmail inbox. Strong matches are saved and checked off on
// their own; an email with a weaker guess waits here for a person to confirm it.
function EmailedReceipts() {
  const { ctx, items, receipts, backend, showToast, expenseTrips, expenses } = useApp();
  const latest = useRef({});
  latest.current = { ctx, items, receipts, expenseTrips, expenses };
  const [inbox, setInbox] = useState({ loading: false, items: [] });
  const [state, setState] = useState({});
  const [done, setDone] = useState(null);
  const [skipped, setSkipped] = useState([]);
  const [review, setReview] = useState(null);
  const [opened, setOpened] = useState(null);
  const scanning = useRef(false);
  const gmailReads = useRef(new Map());
  const [gmailBusy, setGmailBusy] = useState(false);
  const account = ctx?.account;
  const cats = isHouseholdList(account) ? householdCategories(account?.categories) : account?.categories || HOUSEHOLD_CATEGORIES;
  const setOne = (id, v) => setState((s) => ({ ...s, [id]: v }));

  async function run(manual = false) {
    if (scanning.current) return;
    scanning.current = true;
    if (manual) {
      setGmailBusy(true);
      setState({});
      setSkipped([]);
      setDone(null);
      gmailReads.current.clear();
    }
    else setInbox((old) => ({ ...old, loading: true, error: '' }));
    let data;
    try { data = manual ? await scanBothEmailSources() : await fetchInbox(); } catch (e) {
      setInbox((old) => ({ ...old, loading: false, error: e.message }));
      setGmailBusy(false);
      scanning.current = false;
      return;
    }
    if (manual) {
      const forwarded = data.forwarded;
      const errors = data.errors;
      data = { items: [...(forwarded?.items || []), ...data.gmail].filter(isReceiptCandidate), errors };
      setInbox((old) => ({ ...old, ...(forwarded || {}), loading: false, error: errors.join(' ') }));
    } else setInbox({ ...data, loading: true });
    try {
      setDone(null);
      const out = { found: 0, travel: 0, manual: 0 };
      let capReached=false;
      const notTravel = notTravelIds();
      const kept = keptIds();
      const aside = [];
      for (const m of data.items || []) {
        if (latest.current.receipts.some((r) => r.emailId === m.id) || latest.current.expenses.some((e) => e.emailId === m.id)) continue;
        const keep = kept.includes(m.id);
        // Mail that isn't a receipt waits in a skipped list, out of the way, where the person can
        // pull one back. Words alone rule most of it out without an AI read.
        if (!keep && !looksLikeReceipt(m)) { aside.push({ m, by: 'words' }); continue; }
        if (!keep && m.routing !== 'not-travel' && !notTravel.includes(m.id) && emailTrip(m, latest.current.expenseTrips, latest.current.expenses)) { out.travel++; continue; }
        if(capReached && !(m.gmail?gmailReads.current.get(m.id):cachedRead(m.id))){
          setOne(m.id,{status:'manual',m,error:'AI reads are exhausted. Include manually or scan again after the reset.'});out.manual++;continue;
        }
        const r = await readOne(m, keep);
        if (r === 'cap'){capReached=true;out.manual++;continue;}
        if (r === 'error')out.manual++;
        if (r === 'other') aside.push({ m, by: 'ai' });
        else if (r === 'found') out.found++;
      }
      setSkipped((old) => manual && data.errors?.length ? [...old.filter((x) => data.errors.some((e) => e.startsWith(x.m.gmail ? 'Gmail:' : 'Forwarded inbox:'))), ...aside] : manual ? aside : [...old.filter((x) => x.m.gmail), ...aside]);
      if (out.found || out.travel || out.manual || aside.length) setDone(out);
      if (manual) showToast(data.errors?.length ? 'One email source could not be scanned. See the message below.' : out.found || out.manual ? 'Email scan finished. Review the receipts below.' : out.travel ? 'Travel receipts found. Scan for travel receipts in Expense Report to review them.' : 'No new receipts found in either email source.', null, 7000);
    } finally {
      scanning.current = false;
      if (manual) setGmailBusy(false);
      else setInbox((old) => ({ ...old, loading: false }));
    }
  }

  // Reads one email and puts it in the list to include or exclude. A pulled-back email stays in
  // the list even when the AI reader says it isn't a receipt.
  async function readOne(m, keep) {
    setOne(m.id, { status: 'reading', m });
    try {
      let res = m.gmail ? gmailReads.current.get(m.id) : cachedRead(m.id);
      if (!res) {
        res = await extractReceiptText(await withAttachments(m), latest.current.items.map((i) => i.name), backend.getApp(), cats);
        if (m.gmail) gmailReads.current.set(m.id, res);
        else cacheRead(m.id, res);
      }
      if (!keep && !res.isReceipt) { setOne(m.id, { status: 'skipped', m }); return 'other'; }
      const plan = planLines(res, latest.current.items, cats);
      // Nothing from email is saved on its own. Every receipt waits here for the person to
      // include or exclude it, with a note when it looks already saved.
      const dup = res.isReceipt && alreadySaved(latest.current.receipts, { emailId: m.id, orderId: res.orderId, store: res.store });
      setOne(m.id, { status: 'review', why: dup ? 'dup' : '', pulled: keep, m, res, plan });
      return 'found';
    } catch (e) {
      console.error(e);
      setOne(m.id, { status: 'error', m, error: aiErrorMessage(e, 'Receipt reading') });
      return e?.code === 'ai-cap' ? 'cap' : 'error';
    }
  }

  async function pullBack(m) {
    keepId(m.id);
    setSkipped((list) => list.filter((x) => x.m.id !== m.id));
    await readOne(m, true);
  }
  async function clearSkipped() {
    const list = skipped;
    setSkipped([]);
    for (const { m } of list) { if (m.gmail) { gmailReads.current.delete(m.id); dismissGmail(m.id); } else { dropRead(m.id); await ackInbox(m.id).catch(() => {}); } }
  }
  function clearMatches() {
    setState({});
    setSkipped([]);
    setDone(null);
    setOpened(null);
    setReview(null);
    gmailReads.current.clear();
    showToast('Email matches cleared. Saved receipts are unchanged.');
  }

  function openReview(id) {
    const row=state[id];if(!row||!canIncludeEmail(row.status))return;
    const {m,res,plan}=row;
    if(needsManualEmail(row.status)){
      setReview({id,data:{...receiptOf({},m),manualEmail:m,image:null,qr:null,lines:[]}});
    }else setReview({ id, data: { ...receiptOf(res, m), image: null, qr: null, lines: plan.lines } });
  }
  async function finish(id, saved) {
    if (state[id]?.m?.gmail) { gmailReads.current.delete(id); if (!saved) dismissGmail(id); }
    else { await ackInbox(id); dropRead(id); }
    dropKept(id);
    setOne(id, { status: saved ? 'saved' : 'dismissed', m: state[id]?.m });
    setReview(null);
  }

  const waiting = Object.entries(state).filter(([, v]) => ['review', 'reading', 'error','manual'].includes(v.status));
  const nothingYet = !inbox.loading && !waiting.length && !done?.found && !done?.travel;
  const sender = (from) => String(from || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim() || String(from || '');

  return (
    <>
      <div className="section-h"><h2>Emailed receipts</h2><button type="button" className="btn" onClick={() => run(true)} disabled={gmailBusy || inbox.loading} aria-busy={gmailBusy}>{gmailBusy ? 'Scanning…' : 'Scan Email'}</button></div>
      <div className="card email-card">
        <p className="tiny muted" style={{ marginBottom: 8 }}>{DEMO_MODE ? 'Demo mode: scan only synthetic forwarded receipts. No Gmail connection is made.' : 'Scan Email checks forwarded receipts and up to 30 recent receipt-related Gmail messages. Google will ask for read-only access. Your unread emails stay unread.'}</p>
        {!DEMO_MODE && <AiNote what="likely receipt emails found by the scan" style={{ marginTop: 0, marginBottom: 8 }} />}
        {inbox.loading && <p className="small">Checking for emailed receipts…</p>}
        {inbox.error && <p role="alert" className="small">{inbox.error}</p>}
        {done && (done.found || done.travel || done.manual) ? (
          <p className="small" style={{ marginBottom: waiting.length ? 10 : 0 }}>
            {[
              done.found ? `Found ${plural(done.found, 'email')}. Include the ones you want on the record and exclude the rest.` : '',
              done.manual ? `${done.manual} email${done.manual===1?'':'s'} available for manual inclusion without an AI read.` : '',
              done.travel ? `${done.travel} look${done.travel === 1 ? 's' : ''} like travel. Use Scan for travel receipts in Expense Report to review them.` : '',
            ].filter(Boolean).join(' ')}
          </p>
        ) : null}
        {waiting.map(([id, v]) => (
          <div key={id} className="email-row">
            <button type="button" className="grow email-open" style={{ minWidth: 0 }} onClick={() => setOpened({ id, m: v.m, kind: 'waiting' })}
              aria-label={`See the email and what was read from it: ${v.res?.store || storeFromSubject(v.m?.subject) || v.m?.subject || 'emailed receipt'}`}>
              <FitText className="name" lines={2}>{v.res?.store || storeFromSubject(v.m?.subject) || v.m?.subject || 'Emailed receipt'}</FitText>
              <div className="meta">
                {v.status === 'reading' ? 'Reading…'
                  : v.status === 'error' ? `Couldn't read it. ${v.error}`
                  : v.status === 'manual' ? v.error
                  : v.why === 'dup' ? 'Looks already saved'
                  : v.pulled && !v.res?.isReceipt ? `Pulled back${v.plan.lines.length ? ` · ${plural(v.plan.lines.length, 'item')}` : ' · no items found'}`
                  : `${plural(v.plan.lines.length, 'item')}${v.plan.weak ? ` · ${v.plan.weak} best guess${v.plan.weak === 1 ? '' : 'es'} to check` : ''}`}
                {v.m?.date ? ` · emailed\u00a0${fmtDate(v.m.date).replace(/ /g, '\u00a0')}` : ''}
              </div>
              <div className="email-see">See the email <ChevronSmall /></div>
            </button>
            {canIncludeEmail(v.status) && (
              <div className="email-acts">
                <button type="button" className={`btn${v.why ? '' : ' primary'}`} onClick={() => openReview(id)}>{needsManualEmail(v.status)?'Include manually':'Include'}</button>
                <button type="button" className="btn" onClick={() => finish(id, false)}>Exclude</button>
              </div>
            )}
          </div>
        ))}
        {nothingYet && <p className="small">No emailed receipts waiting.</p>}
        {skipped.length > 0 && (
          <details className="email-how email-skipped">
            <summary>Skipped {plural(skipped.length, 'email')} that {skipped.length === 1 ? "isn't a receipt" : "aren't receipts"}</summary>
            <p className="tiny muted">Tap Pull back on any that is a receipt.</p>
            {skipped.map(({ m, by }) => (
              <div key={m.id} className="email-row">
                <button type="button" className="grow email-open" style={{ minWidth: 0 }} onClick={() => setOpened({ id: m.id, m, kind: 'skipped', by })}
                  aria-label={`See the email: ${m.subject || 'no subject'}`}>
                  <FitText className="name" lines={2}>{m.subject || 'No subject'}</FitText>
                  <div className="meta">{sender(m.from)}{m.date ? ` · emailed\u00a0${fmtDate(m.date).replace(/ /g, '\u00a0')}` : ''}{m.tooBig?.length ? ' · photo too large to send, add it with Add a receipt' : by === 'ai' ? ' · read, no receipt found' : ''}</div>
                  <div className="email-see">See the email <ChevronSmall /></div>
                </button>
                <div className="email-acts">
                  <button type="button" className="btn" onClick={() => pullBack(m)}>Pull back</button>
                </div>
              </div>
            ))}
            <button type="button" className="btn block" style={{ marginTop: 8 }} onClick={clearSkipped}>Clear skipped emails</button>
          </details>
        )}
        {(waiting.length > 0 || skipped.length > 0 || done?.travel > 0) && !gmailBusy && <button type="button" className="btn block" onClick={clearMatches}>Clear email matches</button>}
        {inbox.eligible && <details className="email-how">
          <summary>How to send receipts here</summary>
          <ol className="small">
            <li>Forward a receipt or order email to:
              {/* Each address sits on its own line at the largest size that fits, never split or cut. */}
              <FitText className="inbox-addr" lines={1} min={0.6}>{INBOX_ADDRESS}</FitText>
              {inbox.email ? <>Send it from the address you sign in with:<FitText as="span" className="inbox-addr" lines={1} min={0.6}>{inbox.email}</FitText></> : 'Send it from the address you sign in with.'}</li>
            <li>To skip forwarding by hand, set up a Gmail filter that forwards order emails there.</li>
            <li>A photo of a paper receipt can be attached to the email too.</li>
            <li>Forwarded receipts can take up to 5 minutes to arrive here. Tap Include to review and save one, or Exclude to drop it. Nothing is added without you.</li>
          </ol>
          {!inbox.loading && inbox.configured === false && <p className="tiny muted">The inbox isn't switched on yet.</p>}
        </details>}
      </div>
      {opened && (
        <EmailDetail
          m={opened.m}
          read={opened.kind === 'waiting' ? state[opened.id] : { status: 'skipped', by: opened.by, res: cachedRead(opened.id) }}
          onClose={() => setOpened(null)}
          onInclude={canIncludeEmail(state[opened.id]?.status) ? () => { setOpened(null); openReview(opened.id); } : null}
          onExclude={opened.kind === 'waiting' && canIncludeEmail(state[opened.id]?.status) ? () => { setOpened(null); finish(opened.id, false); } : null}
          onPullBack={opened.kind === 'skipped' ? () => { setOpened(null); pullBack(opened.m); } : null}
        />
      )}
      {review && (
        <ReceiptReview
          data={review.data}
          onClose={() => setReview(null)}
          onSaved={(n) => { finish(review.id, true); showToast(n ? `Saved email receipt with ${plural(n, 'purchase')}.` : 'Email receipt saved.'); }}
        />
      )}
    </>
  );
}

function ChevronSmall() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
}

// One emailed receipt opened up: the email as it arrived beside what the app read from it, so a
// person can check that the match and the read are right before including it.
function EmailDetail({ m, read, onClose, onInclude, onExclude, onPullBack, onReturn }) {
  const [files, setFiles] = useState({ loading: !!(m.files || []).length, pics: [], pdfs: 0, error: '' });
  useEffect(() => {
    let live = true;
    if (!(m.files || []).length && !(m.pdfs || []).length) return undefined;
    (async () => {
      try {
        const full = (m.pdfs || []).length ? m : { ...m, ...((await fetchInboxItem(m.id)) || {}) };
        const pics = [];
        let pdfs = 0;
        for (const p of full.pdfs || []) {
          const type = p.type || 'application/pdf';
          if (type.startsWith('image/')) { pics.push({ src: `data:${type};base64,${p.data}`, name: p.name || 'Photo' }); continue; }
          pdfs++;
          try {
            const { readPdf } = await import('../lib/pdfPages.js');
            const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
            const out = await readPdf(new File([bytes], p.name || 'receipt.pdf', { type: 'application/pdf' }), { maxPages: 2, maxSide: 1200 });
            out.images.forEach((src, i) => pics.push({ src, name: `${p.name || 'PDF'}, page ${i + 1}` }));
          } catch (e) { console.error(e); pics.push({ name: p.name || 'PDF', src: '' }); }
        }
        if (live) setFiles({ loading: false, pics, pdfs, error: '' });
      } catch (e) {
        console.error(e);
        if (live) setFiles({ loading: false, pics: [], pdfs: 0, error: "Couldn't load the attachments." });
      }
    })();
    return () => { live = false; };
  }, [m]);
  const [zoom, setZoom] = useState(null);
  const res = read?.res;
  const lines = read?.plan?.lines || (res?.items || []).map((x) => ({ ...x, newName: x.name }));
  const { items } = useApp();
  const nameOf = (ln) => (ln.itemId ? items.find((x) => x.id === ln.itemId)?.name : '') || ln.newName || ln.name || '';
  const fromName = String(m.from || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim();
  const fromAddr = (String(m.from || '').match(/<([^>]+)>/) || [])[1] || '';
  const status = read?.status === 'reading' ? 'Still reading this email.'
    : read?.status === 'error' ? `Couldn't read it. ${read.error || ''}`
    : read?.status === 'manual' ? 'AI reading is unavailable. Review and include the receipt manually.'
    : read?.status === 'skipped' && read.by === 'words' && !res ? 'Not sent to the reader. Its words look like everyday mail, not a receipt.'
    : res && !res.isReceipt ? 'Read as not a receipt.'
    : '';

  return (
    <Sheet title="Check the email" onClose={onClose} wide>
      <h3 className="email-h">The email</h3>
      <dl className="email-facts">
        <div><dt>From</dt><dd>{fromName || m.from || 'Unknown'}{fromAddr && fromAddr !== fromName ? <span className="muted addr"> {fromAddr}</span> : null}</dd></div>
        {m.forwarder && <div><dt>Forwarded by</dt><dd className="addr">{m.forwarder}</dd></div>}
        <div><dt>Subject</dt><dd>{m.subject || 'No subject'}</dd></div>
        {m.date ? <div><dt>Emailed</dt><dd>{fmtDate(m.date)}</dd></div> : null}
      </dl>
      {m.text ? <div className="email-body">{m.text}</div> : <p className="small muted">This email has no text, only its subject{(m.files || []).length || (m.pdfs || []).length ? ' and attachments' : ''}.</p>}
      {(files.loading || files.pics.length > 0 || files.error || (m.tooBig || []).length > 0) && (
        <>
          <h3 className="email-h">Attachments</h3>
          {files.loading && <p className="small">Loading the attachments…</p>}
          {files.error && <p className="small">{files.error}</p>}
          {files.pics.length > 0 && (
            <div className="email-pics">
              {files.pics.map((p, i) => (p.src
                ? <button key={i} type="button" className="receipt-thumb" onClick={() => setZoom(p)} aria-label={`See ${p.name} full size`}><img src={p.src} alt={p.name} /></button>
                : <p key={i} className="small muted">{p.name} couldn't be shown.</p>))}
            </div>
          )}
          {(m.tooBig || []).length > 0 && <p className="small muted">{plural(m.tooBig.length, 'photo')} {m.tooBig.length === 1 ? 'was' : 'were'} too large to send. Add {m.tooBig.length === 1 ? 'it' : 'them'} with Add a receipt.</p>}
        </>
      )}

      <h3 className="email-h">What the app read</h3>
      {status && <p className="small">{status}</p>}
      {res && res.isReceipt !== false && (
        <>
          <dl className="email-facts">
            <div><dt>Store</dt><dd>{res.store || 'Not found'}</dd></div>
            <div><dt>Date</dt><dd>{res.date ? fmtDate(res.date) : 'Not found'}</dd></div>
            <div><dt>Total</dt><dd>{res.total != null ? fmtMoney(res.total) : 'Not found'}</dd></div>
            {res.tax != null && <div><dt>Tax</dt><dd>{fmtMoney(res.tax)}</dd></div>}
            {res.orderId && <div><dt>Order number</dt><dd>{res.orderId}</dd></div>}
          </dl>
          {read?.why === 'dup' && <p className="small guess-note">This looks already saved on the Receipts page.</p>}
        </>
      )}
      {lines.length > 0 && (
        <>
          <p className="small muted" style={{ margin: '10px 0 0' }}>{plural(lines.length, 'line')} read, each shown as it was printed and the list item it matched.</p>
          <div>
            {lines.map((ln, i) => (
              <div key={i} className="email-line">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="raw">{ln.rawText || ln.name}</div>
                  <div style={{ fontWeight: 600 }}>{nameOf(ln)}{!ln.itemId ? <span className="muted" style={{ fontWeight: 400 }}> (new item)</span> : null}</div>
                  {ln.weak && <div className="guess-note">Best guess</div>}
                </div>
                <div className="email-line-amt">{Number(ln.quantity) > 1 ? `${ln.quantity} × ` : ''}{ln.lineTotal != null ? fmtMoney(ln.lineTotal) : ln.unitPrice != null ? fmtMoney(ln.unitPrice) : ''}</div>
              </div>
            ))}
          </div>
        </>
      )}

      {(onInclude || onExclude || onPullBack || onReturn) && (
        <div className="email-detail-acts">
          {onInclude && <button type="button" className="btn primary" onClick={onInclude}>{needsManualEmail(read?.status)?'Include manually':'Include'}</button>}
          {onExclude && <button type="button" className="btn" onClick={onExclude}>Exclude</button>}
          {onPullBack && <button type="button" className="btn" onClick={onPullBack}>Pull back</button>}
          {onReturn&&<button type="button" className="btn primary" onClick={onReturn}>Return to receipt entry</button>}
        </div>
      )}
      {zoom && createPortal(
        <div className="photo-view" role="dialog" aria-label={zoom.name} onClick={() => setZoom(null)}>
          <img src={zoom.src} alt={zoom.name} />
          <div className="photo-cap"><span className="small">Tap anywhere to close</span></div>
        </div>, document.body)}
    </Sheet>
  );
}

function receiptOf(res, m) {
  return { store: res.store || storeFromSubject(m.subject), date: res.date || null, total: res.total ?? null, tax: res.tax ?? null, source: 'email', emailId: m.id, orderId: res.orderId || '' };
}
function storeFromSubject(subject) {
  const m = String(subject || '').match(/\b(amazon|target|walmart|costco|giant|instacart|kroger|safeway|aldi|best buy|home depot|lowe'?s|kohl['’]?s|cvs|walgreens)\b/i);
  return m ? (/^kohl/i.test(m[1])?"Kohl's":m[1].replace(/\b\w/g, (c) => c.toUpperCase())) : '';
}
function listNames(names) {
  const u = [...new Set(names)];
  return u.length <= 2 ? u.join(' and ') : `${u.slice(0, -1).join(', ')} and ${u[u.length - 1]}`;
}

// What the household has bought in the last 90 days, by category, newest first in each.
function Inventory({ purchases }) {
  const since = Date.now() - 90 * 864e5;
  const latest = new Map();
  for (const p of purchases) {
    if ((p.purchasedAt || 0) < since) continue;
    const key = p.itemId || p.name;
    const prev = latest.get(key);
    if (!prev || p.purchasedAt > prev.purchasedAt) latest.set(key, p);
  }
  const groups = {};
  for (const p of latest.values()) (groups[foldCategory(p.category || 'Other')] ||= []).push(p);
  const order = [...HOUSEHOLD_CATEGORIES, ...Object.keys(groups).filter((c) => !HOUSEHOLD_CATEGORIES.includes(c))].filter((c) => groups[c]);
  if (!order.length) return null;
  return (
    <>
      <div className="section-h"><h2>What you've bought</h2><span className="small muted">last 90 days</span></div>
      <div className="list">
        {order.map((c) => (
          <details key={c} className="inv-group">
            <summary><span className="name">{c}</span><span className="small muted">{groups[c].length} item{groups[c].length === 1 ? '' : 's'}</span></summary>
            <ul>
              {groups[c].sort((a, b) => b.purchasedAt - a.purchasedAt).map((p) => (
                <li key={p.id}><span>{p.name}</span><span className="small muted">{fmtDate(p.purchasedAt)}{p.store ? ` · ${p.store}` : ''}</span></li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </>
  );
}

function ReceiptRow({ r, picking, picked, onOpen, onToggle, retained=false, onDownload, downloading }) {
  const name=r.store||'Receipt';
  const protectedReason=isRefundReceipt(r)?'Linked refund is retained':r.source==='retailer_import'?'Imported purchase is retained':isProtectedCapture(r)?'Saved receipt and photos are retained':'Receipt with linked refund is retained';
  return (
    <div className={`item past-receipt-row${picking ? ' is-picking' : ''}${picked ? ' selected' : ''}`} onClick={onOpen} tabIndex={0}
      onKeyDown={(e) => { if(e.target!==e.currentTarget)return; if (e.key === 'Enter') onOpen(); else if (e.key === ' ') { e.preventDefault(); picking ? onToggle() : onOpen(); } }}
      aria-label={`${isRefundReceipt(r)?'Refund · ':''}${name}${picked ? ', selected' : ''}`}>
      {picking&&<label className="receipt-selection-check" onClick={e=>e.stopPropagation()}>
        <input type="checkbox" checked={picked} onChange={onToggle} aria-label={`Select ${name}, ${fmtDate(r.date,{withYear:true})}, ${fmtMoney(r.total)}`}/>
      </label>}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="name receipt-card-name">{isRefundReceipt(r)?'Refund · ':''}{name}</div>
        <div className="receipt-card-meta">
          <span>{fmtDate(r.date,{withYear:true})}</span>
          <span>{plural(r.lineCount||0,isRefundReceipt(r)?'returned item':'item')}{r.sectionCount>1?` · ${r.sectionCount} sections`:''}</span>
          {!isRefundReceipt(r)&&<span>{r.matched||0} matched to your list{r.shoppingTrip?` · ${r.shoppingTrip}`:''}</span>}
          {!isRefundReceipt(r)&&(r.source==='retailer_import'||r.source==='email'||r.uploadedByName)&&<span>{r.source==='retailer_import'?'Imported order':r.source==='email'?'Emailed':r.uploadedByName}</span>}
        </div>
        {retained&&<span className="receipt-protected-label" title={protectedReason}>Protected</span>}
      </div>
      <div className="receipt-row-actions">
        <div className="price">{fmtMoney(r.total)}</div>
        {onDownload&&<button type="button" className="btn receipt-download-icon" disabled={downloading} aria-label={`Download ${name} receipt`} title="Download receipt PDF" onClick={e=>{e.stopPropagation();onDownload();}}>
          <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
        </button>}
      </div>
    </div>
  );
}
