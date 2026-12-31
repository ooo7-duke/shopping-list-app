import {useRef,useState} from 'react';
import ItemPhotoViewer from './ItemPhotoViewer.jsx';
import DownloadPhoto from './DownloadPhoto.jsx';

export default function ReceiptEvidenceGallery({images=[],name='Receipt',fileName='receipt',download=false,showToast}){
 const [zoom,setZoom]=useState(null),trigger=useRef(null);
 if(!images.length)return null;
 return <section className="receipt-evidence-gallery" aria-label="Receipt sections">
   <h3>{images.length===1?'Receipt image':`${images.length} receipt sections`}</h3>
   <div className="receipt-evidence-grid">{images.map((part,i)=><article key={part.id}>
     {part.src?<button type="button" className="receipt-evidence-thumb" aria-label={`View receipt section ${i+1}`} aria-haspopup="dialog" onClick={e=>{trigger.current=e.currentTarget;setZoom({...part,index:i});}}><img src={part.src} alt={`Receipt section ${i+1}`}/><span>Section {i+1} · Zoom</span></button>:<p role="status">{part.error?`Section ${i+1} unavailable`:`Loading section ${i+1}…`}</p>}
     {download&&part.src&&<DownloadPhoto src={part.src} name={fileName+(images.length>1?`-section-${i+1}`:'')} label={images.length>1?`Download section ${i+1}`:'Download photo'} onSaved={()=>showToast?.('Downloading the receipt image.')}/>}
   </article>)}</div>
   {zoom&&<ItemPhotoViewer src={zoom.src} name={`${name} · Section ${zoom.index+1}`} triggerRef={trigger} onClose={()=>setZoom(null)} />}
 </section>;
}
