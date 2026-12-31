import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { can } from '../lib/config.js';
import { COMMON_STORES } from '../lib/tripPlan.js';
import { storeGroups, setStoreAlias, removeStoreAlias, setStoreHidden } from '../lib/storePreferences.js';

function Management({ groups, preferences, save, busy, error }) {
  const [source, setSource] = useState('');
  const [mode, setMode] = useState('hide');
  const [target, setTarget] = useState('');
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(null);
  const [validation, setValidation] = useState('');
  const selected = groups.all.includes(source) ? source : '';
  const candidates = groups.all.filter(n => n !== selected);
  const destination = mode === 'rename' ? typed.trim() : target;
  function prepare() {
    if (!selected || (mode !== 'hide' && !destination)) return;
    setValidation(''); setPending({ source: selected, mode, destination });
  }
  async function apply() {
    if (!pending) return;
    const {source,mode,destination}=pending;
    try {
      const next=mode==='hide'?setStoreHidden(preferences,source):setStoreAlias(preferences,source,destination);
      await save(next); setPending(null); setSource(''); setTarget(''); setTyped('');
    } catch (e) { setValidation(e?.message || 'Could not save this change.'); }
  }
  return <div className="store-management-body stack">
    <p>Change suggestions for this list. Receipts, purchases, trips and photos stay unchanged.</p>
    <p>Frequently used stores are ranked by recorded shopping events, with recent use breaking ties.</p>
    <label className="field"><span>Store</span><select className="input" aria-label="Store" value={selected} onChange={e=>{setSource(e.target.value);setTarget('');setPending(null)}}>
      <option value="">Choose a store</option>{groups.all.map(n=><option key={n}>{n}</option>)}
    </select></label>
    <label className="field"><span>Action</span><select className="input" aria-label="Action" value={mode} onChange={e=>{setMode(e.target.value);setPending(null)}}>
      <option value="hide">Hide suggestion</option><option value="merge">Merge duplicate into…</option><option value="rename">Rename suggestion</option>
    </select></label>
    {mode==='merge'&&<label className="field"><span>Keep this store name</span><select className="input" aria-label="Keep this store name" value={target} onChange={e=>{setTarget(e.target.value);setPending(null)}}><option value="">Choose the correct store</option>{candidates.map(n=><option key={n}>{n}</option>)}</select></label>}
    {mode==='rename'&&<label className="field"><span>Correct name</span><input className="input" aria-label="Correct name" maxLength={120} value={typed} onChange={e=>{setTyped(e.target.value);setPending(null)}}/></label>}
    {!pending?<button type="button" className="btn" onClick={prepare} disabled={busy||!selected||(mode!=='hide'&&!destination)}>Review change</button>:<div className="card store-management-confirm" role="group" aria-label="Confirm store suggestion change">
      <p>{pending.mode==='hide'?<>Hide <strong>{pending.source}</strong> from suggestions?</>:<>Use <strong>{pending.destination}</strong> instead of <strong>{pending.source}</strong> in suggestions? Only merge names for the same branch.</>}</p>
      <div className="row"><button type="button" className="btn grow" disabled={busy} onClick={()=>setPending(null)}>Cancel</button><button type="button" className="btn primary grow" disabled={busy} onClick={apply}>{busy?'Saving…':'Confirm change'}</button></div>
    </div>}
    {groups.hidden.length>0&&<details><summary>Hidden stores ({groups.hidden.length})</summary>
      <div className="stack">{groups.hidden.map(n=><div key={n} className="store-management-restore"><span>{n}</span><button type="button" className="btn" disabled={busy} onClick={()=>save(setStoreHidden(preferences,n,false)).catch(()=>{})}>Restore</button></div>)}</div>
    </details>}
    {!!preferences.aliases?.length&&<details><summary>Renamed or merged stores ({preferences.aliases.length})</summary>
      <div className="stack">{preferences.aliases.map(a=><div key={a.from} className="store-management-restore"><span>{a.from} → {a.to}</span><button type="button" className="btn" disabled={busy} onClick={()=>save(removeStoreAlias(preferences,a.from)).catch(()=>{})}>Undo</button></div>)}</div>
    </details>}
    {(validation||error)&&<p role="alert">{validation||error}</p>}
  </div>
}

function StoreManagementForAccount({account,groups,backend,showToast}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const preferences=account.settings?.storePreferences||{};
  async function save(next){
    if(busy)return;
    setBusy(true);setError('');
    try{await backend.updateAccount(account.id,{'settings.storePreferences':next});showToast('Store suggestions updated. Your history is unchanged.');}
    catch(e){setError(e?.message||'Could not save store preferences. Try again.');throw e;}
    finally{setBusy(false);}
  }
  return <details className="store-management"><summary>Manage stores</summary><Management groups={groups} preferences={preferences} save={save} busy={busy} error={error}/></details>
}

export default function StoreManagement(){
  const {account,items,purchases,receipts,role,backend,showToast}=useApp();
  if(!account||!can(role,'edit'))return null;
  const groups=storeGroups({stores:[...(account.settings?.stores||[]),...(account.settings?.storeKinds||[]).map(k=>k.name)],items,purchases,receipts,commonStores:COMMON_STORES,preferences:account.settings?.storePreferences||{}});
  return <StoreManagementForAccount key={account.id} {...{account,groups,backend,showToast}}/>;
}
