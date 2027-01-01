import { useRef, useState } from 'react';
import ItemPhotoViewer from './ItemPhotoViewer.jsx';

// Draft sections only. Removing/reordering here cannot touch any saved receipt.
export default function ReceiptCaptureDraft({sections,busy,onReorder,onRetake,onRemove,onDiscard,onRead,onManual,readError,hasRead}) {
 const [zoom,setZoom]=useState(null),[discard,setDiscard]=useState(false),trigger=useRef(null);
 if(!sections.length)return null;
 return <section className="card receipt-capture-draft" aria-label="Unsaved receipt sections">
   <div className="row"><h2 className="grow">Receipt sections</h2><strong>{sections.length} / 6</strong></div>
   <p>Capture the top, then the next section with 1–2 overlapping lines. Include the store, date and final total. Read all sections together once.</p>
   <div className="receipt-section-list">{sections.map((part,i)=><article key={part.id} className="receipt-section-card">
     <button type="button" className="receipt-section-thumb" aria-label={`View receipt section ${i+1}`} aria-haspopup="dialog" onClick={e=>{trigger.current=e.currentTarget;setZoom(part);}}><img src={part.src} alt={`Receipt section ${i+1}`}/></button>
     <div className="receipt-section-meta"><h3>Section {i+1}</h3><div className="receipt-section-controls">
       <button type="button" className="btn" disabled={!!busy||i===0} aria-label={`Move section ${i+1} up`} onClick={()=>onReorder(i,-1)}>↑ Up</button>
       <button type="button" className="btn" disabled={!!busy||i===sections.length-1} aria-label={`Move section ${i+1} down`} onClick={()=>onReorder(i,1)}>↓ Down</button>
       <label className={`btn${busy?' is-disabled':''}`}>Retake<input type="file" accept="image/*" capture="environment" aria-label={`Retake section ${i+1}`} className="sr-only" disabled={!!busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)onRetake(i,file);}}/></label>
       <button type="button" className="btn ghost" disabled={!!busy} aria-label={`Remove unsaved section ${i+1}`} onClick={()=>onRemove(i)}>Remove</button>
     </div></div>
   </article>)}</div>
   {readError&&<p role="alert">{readError}{onManual?' You can review manually or retry the read.':' Separate the refund photos from the purchase.'}</p>}
   <button type="button" className="btn primary block" disabled={!!busy} onClick={onRead}>{hasRead?'Review receipt':'Read receipt'}</button>
   {readError&&onManual&&<button type="button" className="btn block" disabled={!!busy} onClick={onManual}>Review manually</button>}
   {!discard?<button type="button" className="btn ghost block" disabled={!!busy} onClick={()=>setDiscard(true)}>Discard draft</button>:<div className="receipt-draft-discard"><p>Discard these unsaved sections? Saved receipts stay unchanged.</p><div className="row wrap"><button type="button" className="btn grow" onClick={()=>setDiscard(false)}>Keep sections</button><button type="button" className="btn danger grow" disabled={!!busy} onClick={()=>{setDiscard(false);onDiscard();}}>Discard unsaved</button></div></div>}
   {zoom&&<ItemPhotoViewer src={zoom.src} name={`Receipt section ${sections.findIndex(s=>s.id===zoom.id)+1}`} onClose={()=>setZoom(null)} triggerRef={trigger}/>}
 </section>;
}
