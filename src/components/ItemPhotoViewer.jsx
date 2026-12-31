import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FIT, MAX_ZOOM, MIN_ZOOM, clampPhoto, photoPan, photoZoom } from '../lib/photoZoom.js';

const HISTORY_KEY = 'shoppingItemPhotoViewer';
const stop = e => e.stopPropagation();
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const center = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

// View only: uses the exact stored image, never reads or modifies item/receipt records.
export default function ItemPhotoViewer({ src, name, note, onClose, triggerRef }) {
  const title = useId(), dialogRef = useRef(null), stageRef = useRef(null), imageRef = useRef(null), closeButton = useRef(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const [view, setView] = useState(FIT), [failed,setFailed] = useState(false);
  const state = useRef(FIT), pointers = useRef(new Map()), gesture = useRef(null);
  const marker = useRef(null), closing = useRef(false), timer = useRef(null);
  const geometry = () => ({width:stageRef.current?.clientWidth||0,height:stageRef.current?.clientHeight||0,imageWidth:imageRef.current?.offsetWidth||0,imageHeight:imageRef.current?.offsetHeight||0});
  const apply = next => { state.current = next; setView(next); };
  const zoom = (scale,from,to) => apply(photoZoom(state.current,scale,geometry(),from,to));
  const pan = (dx,dy) => apply(photoPan(state.current,dx,dy,geometry()));
  const point = (x,y) => {const b=stageRef.current.getBoundingClientRect();return {x:x-b.left-b.width/2,y:y-b.top-b.height/2};};
  function requestClose(){
    if(closing.current)return;
    closing.current=true;
    if(marker.current && history.state?.[HISTORY_KEY]===marker.current){
      history.back();
      timer.current=setTimeout(()=>closeRef.current(),450);
    } else closeRef.current();
  }
  useLayoutEffect(()=>{
    const dialog=dialogRef.current,stage=stageRef.current,previous=document.activeElement;
    let entry=null;
    // Preserve the app's existing page-history state and URL. Browser Back dismisses the viewer first.
    try {entry=crypto.randomUUID();history.pushState({...history.state,[HISTORY_KEY]:entry},'');marker.current=entry;}catch{/* native dialog remains dismissible */}
    const onPop=()=>{if(!entry||history.state?.[HISTORY_KEY]!==entry){clearTimeout(timer.current);closing.current=true;closeRef.current();}};
    const onEsc=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();requestClose();}};
    const onWheel=e=>{if(!imageRef.current?.complete||!imageRef.current?.naturalWidth)return;e.preventDefault();const p=point(e.clientX,e.clientY);zoom(state.current.scale*(e.deltaY<0?1.15:1/1.15),p);};
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>apply(clampPhoto(state.current,geometry()))):null;
    window.addEventListener('popstate',onPop);document.addEventListener('keydown',onEsc,true);
    stage.addEventListener('wheel',onWheel,{passive:false});observer?.observe(stage);
    dialog.showModal();closeButton.current?.focus({preventScroll:true});
    return ()=>{
      clearTimeout(timer.current);observer?.disconnect();stage.removeEventListener('wheel',onWheel);window.removeEventListener('popstate',onPop);document.removeEventListener('keydown',onEsc,true);
      // If another operation unmounted the viewer, remove only its transient marker.
      if(entry&&history.state?.[HISTORY_KEY]===entry){const next={...history.state};delete next[HISTORY_KEY];try{history.replaceState(next,'');}catch{}}
      if(dialog.open)dialog.close();
      const focus=triggerRef?.current?.isConnected?triggerRef.current:previous;if(focus?.isConnected)focus.focus?.({preventScroll:true});
    };
  },[]);
  const resetGesture=()=>{
    const ps=[...pointers.current.values()];
    gesture.current=ps.length>=2?{base:state.current,mid:center(ps[0],ps[1]),distance:Math.max(1,distance(ps[0],ps[1]))}:ps.length===1?{base:state.current,start:ps[0]}:null;
  };
  const down=e=>{stop(e);if(e.button>0||failed)return;const stage=e.currentTarget;pointers.current.set(e.pointerId,point(e.clientX,e.clientY));stage.setPointerCapture?.(e.pointerId);resetGesture();};
  const move=e=>{stop(e);if(!pointers.current.has(e.pointerId))return;pointers.current.set(e.pointerId,point(e.clientX,e.clientY));const ps=[...pointers.current.values()],g=gesture.current;if(!g)return;
    if(ps.length>=2&&g.distance)apply(photoZoom(g.base,g.base.scale*distance(ps[0],ps[1])/g.distance,geometry(),g.mid,center(ps[0],ps[1])));
    else if(ps.length===1&&g.start)apply(photoPan(g.base,ps[0].x-g.start.x,ps[0].y-g.start.y,geometry()));
  };
  const end=e=>{stop(e);if(pointers.current.delete(e.pointerId))resetGesture();};
  const key=e=>{stop(e);
    if(e.key==='Tab'){const focusables=[...dialogRef.current.querySelectorAll('button:not([disabled]),[tabindex="0"]')],first=focusables[0],last=focusables.at(-1),active=document.activeElement;
      if(e.shiftKey&&active===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&active===last){e.preventDefault();first?.focus();}return;}
    if(failed)return;const keys={'+':()=>zoom(state.current.scale+.5),'=':()=>zoom(state.current.scale+.5),'-':()=>zoom(state.current.scale-.5),'0':()=>apply(FIT),ArrowLeft:()=>pan(40,0),ArrowRight:()=>pan(-40,0),ArrowUp:()=>pan(0,40),ArrowDown:()=>pan(0,-40)};
    if(Object.hasOwn(keys,e.key)){e.preventDefault();keys[e.key]();}
  };
  const ready=!failed;
  return createPortal(
    <dialog className="item-photo-viewer" ref={dialogRef} aria-labelledby={title} aria-modal="true"
      onCancel={e=>{e.preventDefault();stop(e);requestClose();}} onClick={stop} onContextMenu={e=>{e.preventDefault();stop(e);}} onPointerDown={stop} onPointerUp={stop} onPointerCancel={stop} onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop} onKeyDown={key}>
      <header className="item-photo-header">
        <div className="item-photo-heading"><h2 id={title}>{name || 'Item photo'}</h2>{note&&<p>{note}</p>}</div>
        <button type="button" className="item-photo-control" ref={closeButton} onClick={requestClose} aria-label="Close photo">Close</button>
      </header>
      <div ref={stageRef} className={'item-photo-stage'+(view.scale>1?' is-zoomed':'')} tabIndex={0} aria-label="Photo viewing area. Pinch or use zoom buttons; drag when zoomed."
        onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
        onDoubleClick={e=>{stop(e);if(ready){const p=point(e.clientX,e.clientY);zoom(state.current.scale>1?1:2,p);}}}>
        {failed?<p role="status">This photo could not be displayed.</p>:<img ref={imageRef} src={src} alt={name ? 'Photo of '+name : 'Item photo'} draggable={false} onLoad={()=>apply(clampPhoto(state.current,geometry()))} onError={()=>setFailed(true)} style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.scale+')'}}/>}
      </div>
      <footer className="item-photo-tools" aria-label="Photo zoom controls">
        <div className="item-photo-controls">
          <button type="button" className="item-photo-control" aria-label="Zoom out" disabled={!ready||view.scale<=MIN_ZOOM} onClick={()=>zoom(state.current.scale-.5)}>−</button>
          <output aria-label="Photo zoom level">{Math.round(view.scale*100)}%</output>
          <button type="button" className="item-photo-control" aria-label="Zoom in" disabled={!ready||view.scale>=MAX_ZOOM} onClick={()=>zoom(state.current.scale+.5)}>+</button>
          <button type="button" className="item-photo-control" aria-label="Fit photo" disabled={!ready} onClick={()=>apply(FIT)}>Fit</button>
        </div>
        <p>Pinch or use + / −. Drag to see more detail.</p>
      </footer>
    </dialog>,document.body
  );
}
