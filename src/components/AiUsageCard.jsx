import {useEffect,useState} from 'react';
import {useApp} from '../AppContext.jsx';
import {AI_DAILY_LIMIT,describeAiUsage,watchAiUsage} from '../lib/aiCap.js';

export default function AiUsageCard(){
  const {backend,user}=useApp();
  const [info,setInfo]=useState(null),[error,setError]=useState(false),[now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    let live=true,stop;
    setInfo(null);setError(false);
    Promise.resolve().then(()=>watchAiUsage(backend.getApp(),v=>{if(live){setInfo(v);setError(false);setNow(Date.now());}},()=>{if(live)setError(true);})).then(fn=>{if(live)stop=fn;else fn?.();}).catch(()=>{if(live)setError(true);});
    const tick=setInterval(()=>setNow(Date.now()),15000);
    return()=>{live=false;stop?.();clearInterval(tick);};
  },[backend,user?.uid]);
  const usage=info&&!info.unknown?describeAiUsage(info.usage,now):null;
  // A cached record cannot establish that a reset really occurred.
  const cached=!!info?.cached,expiredCached=cached&&usage&&!usage.resetAt&&Number(info?.usage?.start)>0;
  const available=usage&&!expiredCached;
  const reset=available&&usage.resetAt?new Date(usage.resetAt).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):null;
  return <section className="card ai-usage-card" aria-label="AI read quota and usage">
    <div className="ai-usage-title"><strong>AI read quota &amp; usage</strong><span>Per person · 24 hours</span></div>
    <div className="ai-usage-stats"><div><strong>{available?usage.used:'—'}</strong><span>Used</span></div><div><strong>{available?usage.remaining:'—'}</strong><span>Remaining</span></div><div><strong>{AI_DAILY_LIMIT}</strong><span>Limit</span></div></div>
    {available&&<progress aria-label="AI reads used" max={AI_DAILY_LIMIT} value={usage.used} />}
    <p className="ai-usage-reset">{error?'Could not verify current usage. Reconnect to update.':!available?'Checking current usage…':cached?'Last available count · awaiting confirmation':reset?`Resets ${reset}`:'New 24-hour window starts with your next read.'}</p>
    <p className="ai-usage-note">App limit shared across receipt, email, product and expense reads. Separate from Gemini’s provider quota. Manual entry does not use AI reads.</p>
  </section>;
}
