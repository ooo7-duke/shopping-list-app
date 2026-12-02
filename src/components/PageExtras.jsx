import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentQuota, onQuota, hasPriceProvider } from '../lib/prices.js';
import { DEMO_MODE } from '../lib/config.js';
import { useApp } from '../AppContext.jsx';
import { LOOKS } from '../lib/looks.js';
import { GUIDE_PATH } from '../lib/appShare.js';

const HOUSEHOLD_LIMIT = 150;

// The household's price lookups this month, small and faint at the very bottom of the page.
export function LookupMeter() {
  const [quota, setQuota] = useState(currentQuota());
  useEffect(() => onQuota(setQuota), []);
  if (DEMO_MODE) return <p className="lookup-meter">0 of {HOUSEHOLD_LIMIT} lookups this month</p>;
  if (!hasPriceProvider() || !quota || quota.used == null) return null;
  return (
    <p className="lookup-meter">
      {quota.used} of {quota.total} lookups this month{quota.paused ? ' · paused for everyone' : ''}
    </p>
  );
}

// The copyright line at the very bottom of every page and of the sign-in screen.
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>© {new Date().getFullYear()} Loye 10 Ventures</p>
      <p><a href={GUIDE_PATH} target="_blank" rel="noopener noreferrer">User and installation guide (PDF)</a></p>
      <p>All rights reserved.</p>
    </footer>
  );
}

// One floating caret follows the most recently scrolled vertical region. When
// a sheet is open, its scrolling takes precedence over the page behind it.
const CONTROL = 'button, a[href], input, select, textarea, label, summary, [role="button"], [role="radio"], [role="checkbox"], [role="switch"]';
const scrollRoot = () => document.scrollingElement || document.documentElement;
function scrollable(el) {
  return el instanceof HTMLElement && el.isConnected && el !== document.body &&
    el !== scrollRoot() && el.scrollHeight > el.clientHeight + 4 &&
    /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY);
}
function scrolled(el) {
  const root = el === scrollRoot();
  const h = root ? window.innerHeight : el.clientHeight;
  const remaining = el.scrollHeight - h;
  return remaining > 4 && el.scrollTop > Math.max(4, Math.min(120, remaining / 4, h / 5));
}
function visibleRect(el) {
  const r = el.getBoundingClientRect();
  const left = Math.max(0, r.left), right = Math.min(window.innerWidth, r.right);
  const top = Math.max(0, r.top), bottom = Math.min(window.innerHeight, r.bottom);
  return {left, right, top, bottom};
}
function roomForCaret(bounds, modal) {
  let {left,right,top,bottom}=bounds;
  // Keep the caret above an Undo toast or selection/drag action bar.
  for(const el of document.querySelectorAll('.toast, .pick-bar, .drop-strip')){
    if(modal && !modal.contains(el) && !el.matches('.toast'))continue;
    const r=visibleRect(el);
    if(r.bottom>bottom-70 && r.top<bottom && r.right>left && r.left<right)bottom=Math.min(bottom,r.top-5);
  }
  if(right-left<52 || bottom-top<52)return null;
  const mid=(left+right)/2;
  const xs=[mid-24,right-58,left+10];
  const ys=[bottom-58,bottom-112,bottom-166];
  const candidates=[];
  for(const y of ys)for(const x of xs){
    if(x<left||x+48>right||y<top+4||y+48>bottom)continue;
    // Prefer the centered position; try another corner if it covers a control.
    const cost=[[24,24],[5,5],[43,5],[5,43],[43,43]].reduce((n,[dx,dy])=>n+Number(document.elementsFromPoint(x+dx,y+dy).some(el=>!el.closest('.to-top')&&el.closest(CONTROL))),0);
    candidates.push({left:x,top:y,cost});
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  return candidates[0]||null;
}
export function BackToTop() {
  const recent=useRef(null);
  const [position,setPosition]=useState(null);
  useEffect(()=>{
    let frame=0;
    const check=()=>{
      frame=0;
      const root=scrollRoot();
      const dialogs=[...document.querySelectorAll('.sheet[role="dialog"]')];
      const modal=dialogs.at(-1)||null;
      const obscured=document.querySelector('.photo-view')||(!modal&&document.querySelector('.menu-scrim'));
      let target=null;
      if(!obscured){
        const last=recent.current;
        if(scrollable(last)&&scrolled(last)&&(!modal||modal.contains(last))){
          const r=visibleRect(last);
          if(r.bottom-r.top>=60&&r.right-r.left>=60)target=last;
        }
        if(!target){const fallback=modal||root;if(scrolled(fallback))target=fallback;}
      }
      let next=null;
      if(target){
        const bounds=target===root?{left:window.innerWidth>=1024?240:0,right:window.innerWidth,top:0,bottom:window.innerHeight}:visibleRect(target);
        if(modal){
          const r=visibleRect(modal);bounds.left=Math.max(bounds.left,r.left);bounds.right=Math.min(bounds.right,r.right);
          bounds.top=Math.max(bounds.top,r.top);bounds.bottom=Math.min(bounds.bottom,r.bottom);
        }
        const point=roomForCaret(bounds,modal);
        if(point){
          // Keep the dropdown open when its caret is activated with the keyboard,
          // and keep modal carets inside the active dialog's accessibility tree.
          const portal=target.closest('.trip-search')||modal||document.body;
          next={target,portal,left:point.left,top:point.top};
        }
      }
      setPosition(old=>old?.target===next?.target&&old?.portal===next?.portal&&old?.left===next?.left&&old?.top===next?.top?old:next);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(check);};
    const onScroll=e=>{
      const el=e.target;
      if(scrollable(el))recent.current=el;
      else if(el===document||el===window||el===scrollRoot())recent.current=null;
      schedule();
    };
    document.addEventListener('scroll',onScroll,true);
    window.addEventListener('resize',schedule);
    window.visualViewport?.addEventListener('resize',schedule);
    const observer=new MutationObserver(schedule);
    observer.observe(document.body,{childList:true,subtree:true});
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(schedule):null;
    ro?.observe(document.body);
    schedule();
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();ro?.disconnect();
      document.removeEventListener('scroll',onScroll,true);
      window.removeEventListener('resize',schedule);
      window.visualViewport?.removeEventListener('resize',schedule);
    };
  },[]);
  if(!position)return null;
  const top=()=>{
    const behavior=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
    if(position.target===scrollRoot())window.scrollTo({top:0,behavior});
    else position.target.scrollTo({top:0,behavior});
  };
  return createPortal(
    <button type="button" className="to-top" style={{left:position.left,top:position.top,bottom:'auto'}} aria-label="Back to top" title="Back to top"
      onPointerDown={e=>e.preventDefault()} onClick={top}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 15l7-7 7 7" /></svg>
    </button>,position.portal
  );
}

// Five color looks at the very bottom of every page, well below the page's own content. The pick is saved for this person only.
export function LookPicker() {
  const { look, setLook, showToast } = useApp();
  return (
    <section className="look-picker" aria-labelledby="look-h">
      <h2 id="look-h">Customize your Shopping List App look</h2>
      <div className="looks" role="radiogroup" aria-labelledby="look-h">
        {LOOKS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={look === l.id} className="look" onClick={() => { setLook(l.id); showToast(`Look changed to ${l.name}`); }}
            style={{ background: l.vars.cream, borderColor: look === l.id ? l.vars.bb : l.vars.line, color: l.vars['bb-ink'] }}>
            <span className="look-dots" aria-hidden="true">
              <i style={{ background: l.vars.bb }} /><i style={{ background: l.vars.gold }} /><i style={{ background: l.vars.card, borderColor: l.vars.line }} />
            </span>
            <span className="look-name">{l.name}</span>
            {look === l.id && <span className="look-on" style={{ color: l.vars.bb }}>In use</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
