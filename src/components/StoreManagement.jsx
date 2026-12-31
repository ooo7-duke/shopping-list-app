import { useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { can } from '../lib/config.js';
import { COMMON_STORES, storeLabel } from '../lib/tripPlan.js';
import { rememberNamedStores } from '../data/actions.js';
import { canonicalStoreName, isStoreHidden, storeGroups, storeKey, setStoreAlias, removeStoreAlias, setStoreHidden } from '../lib/storePreferences.js';
import { PlusIcon } from './Icons.jsx';

function Management({ groups, preferences, save, add, savedStores, busy, error, onNearby }) {
  const [query, setQuery] = useState('');
  const [showCommon, setShowCommon] = useState(false);
  const [view, setView] = useState('active');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [action, setAction] = useState(null);
  const [destination, setDestination] = useState('');
  const [validation, setValidation] = useState('');
  const search = storeKey(query);
  const matches = value => !search || storeKey(value).includes(search);
  const sameStore = (a,b) => storeKey(a) === storeKey(b);
  const clear = () => { setAction(null); setDestination(''); setValidation(''); };
  function start(name, mode) {
    setAdding(false);
    setValidation('');
    setAction({ name, mode });
    setDestination(mode === 'rename' ? name : '');
  }
  async function addStore(e) {
    e.preventDefault();
    if (busy) return;
    const name = canonicalStoreName(newName, preferences);
    if (!name || name.length > 120) { setValidation('Enter a store name of up to 120 characters.'); return; }
    if (isStoreHidden(name, preferences)) { setValidation('This store was removed. Choose Removed to restore it.'); return; }
    if (savedStores.some(s => sameStore(canonicalStoreName(storeLabel(s),preferences), name))) { setValidation('This store is already saved.'); return; }
    try {
      await add(name);
      setAdding(false); setNewName(''); setValidation(''); setQuery(''); setView('active');
    } catch (e) { setValidation(e?.message || 'Could not add this store.'); }
  }
  async function apply() {
    if (!action || busy) return;
    const { name, mode } = action;
    if (!groups.all.some(n => sameStore(n,name))) { setValidation('This store changed. Choose it again.'); return; }
    const target = destination.trim();
    if (mode !== 'hide' && (!target || target.length > 120)) { setValidation('Choose or enter a valid store name.'); return; }
    if (mode === 'rename') {
      const canonical = canonicalStoreName(target, preferences);
      if (!sameStore(canonical,name) && (groups.all.some(n => sameStore(n,canonical)) || isStoreHidden(canonical,preferences))) {
        setValidation('That name already exists. Use Merge for duplicates or restore the removed store first.'); return;
      }
    }
    if (mode === 'merge' && !groups.all.some(n => sameStore(n,target) && !sameStore(n,name))) { setValidation('Choose a different, visible store.'); return; }
    try {
      await save(mode === 'hide' ? setStoreHidden(preferences,name) : setStoreAlias(preferences,name,target));
      clear();
    } catch (e) { setValidation(e?.message || 'Could not save this change.'); }
  }
  const field = action => action.mode==='rename' ? 'Rename to' : 'Keep this store';
  function form(name) {
    if (!action || !sameStore(action.name,name)) return null;
    return <div className="store-direct-change stack" role="group" aria-label={action.mode==='hide' ? 'Confirm removal' : action.mode==='rename' ? 'Rename store' : 'Merge duplicate store'}>
      {action.mode==='hide' ? <p>Remove <strong>{name}</strong> from store suggestions? Existing shopping records stay unchanged. You can restore it later.</p> :
        <>
          <label className="field"><span>{field(action)}</span>
            {action.mode==='rename' ? <input className="input" aria-label="New store name" value={destination} maxLength={120} onChange={e=>setDestination(e.target.value)} /> :
              <select className="input" aria-label="Keep this store" value={destination} onChange={e=>setDestination(e.target.value)}>
                <option value="">Choose the correct store</option>{groups.all.filter(n=>!sameStore(n,name)).map(n=><option key={n}>{n}</option>)}
              </select>}
          </label>
          <p>{action.mode==='merge' ? 'Only merge duplicate names for the same branch. Shopping records keep their original names.' : 'Changes the suggestion name, not your purchase history.'}</p>
        </>}
      {validation && <p role="alert">{validation}</p>}
      <div className="store-direct-actions"><button type="button" className="btn" disabled={busy} onClick={clear}>Cancel</button>
        <button type="button" className={'btn '+(action.mode==='hide'?'danger':'primary')} disabled={busy||(action.mode!=='hide'&&!destination.trim())} onClick={apply}>{busy?'Saving…':action.mode==='hide'?'Remove store':action.mode==='rename'?'Save name':'Merge stores'}</button></div>
    </div>;
  }
  const renderSection = (heading, names) => {
    const visible = names.filter(matches);
    if (!visible.length) return null;
    return <section className="store-direct-group"><h3>{heading}</h3>
      <div className="store-direct-list">{visible.map(name=><article className="store-direct-row" key={storeKey(name)} aria-label={name}>
        <strong className="store-direct-name">{name}</strong>
        <div className="store-direct-actions">
          <button type="button" className="btn" aria-label={'Rename '+name} disabled={busy} onClick={()=>start(name,'rename')}>Rename</button>
          <button type="button" className="btn" aria-label={'Merge '+name} disabled={busy} onClick={()=>start(name,'merge')}>Merge</button>
          <button type="button" className="btn store-remove-btn" aria-label={'Remove '+name} disabled={busy} onClick={()=>start(name,'hide')}>Remove</button>
        </div>
        {form(name)}
      </article>)}</div>
    </section>;
  };
  const mainVisible = [...groups.frequent,...groups.saved,...(showCommon||search?groups.common:[])].some(matches);
  return <div className="store-management-body store-direct stack">
    <div className="store-direct-top">
      <button type="button" className="btn primary" disabled={busy} onClick={()=>{clear();setAdding(v=>!v);setNewName('');setView('active');}}><PlusIcon width="20" height="20"/> Add store</button>
      {onNearby && <button type="button" className="btn" disabled={busy} onClick={onNearby}>Trip locations</button>}
    </div>
    {adding && <form className="store-direct-change stack" onSubmit={addStore}>
      <label className="field"><span>Store name</span><input className="input" value={newName} maxLength={120} placeholder="e.g., Aldi · Urbana, MD" onChange={e=>{setNewName(e.target.value);setValidation('');}} /></label>
      <p>Include the town or branch if you shop at multiple locations.</p>
      {validation&&<p role="alert">{validation}</p>}
      <div className="store-direct-actions"><button type="button" className="btn" disabled={busy} onClick={()=>{setAdding(false);setValidation('');}}>Cancel</button><button type="submit" className="btn primary" disabled={busy||!newName.trim()}>{busy?'Saving…':'Save store'}</button></div>
    </form>}
    <div className="store-direct-tabs" role="group" aria-label="Store views">
      {[['active','Active'],['removed','Removed'],['changes','Changes']].map(([id,label])=><button key={id} type="button" className="btn" aria-pressed={view===id} disabled={busy} onClick={()=>{clear();setAdding(false);setView(id);}}>{label}</button>)}
    </div>
    <label className="field"><span>Search stores</span><input className="input" type="search" value={query} placeholder="Search by name or branch" onChange={e=>{setQuery(e.target.value);clear();}}/></label>
    {view==='active'&&<>
      <p>Frequently used stores appear first. Removing a store keeps your shopping history intact.</p>
      {renderSection('Frequently used',groups.frequent)}
      {renderSection('Your stores',groups.saved)}
      {!search && groups.common.length>0 && <button type="button" className="btn block" aria-expanded={showCommon} onClick={()=>setShowCommon(v=>!v)}>{showCommon?'Hide':'Show'} common stores ({groups.common.length})</button>}
      {(showCommon||search)&&renderSection('Common stores',groups.common)}
      {!mainVisible && <p>{search?'No active stores match your search.':'Add a store or choose from the common stores.'}</p>}
    </>}
    {view==='removed'&&<section className="store-direct-group">
      <h3>Removed stores ({groups.hidden.length})</h3><p>Restore any store to make it available in suggestions again.</p>
      <div className="store-direct-list">{groups.hidden.filter(matches).length?groups.hidden.filter(matches).map(n=><div key={n} className="store-management-restore store-direct-row"><span>{n}</span><button type="button" className="btn" aria-label={'Restore '+n} disabled={busy} onClick={()=>save(setStoreHidden(preferences,n,false)).catch(()=>{})}>Restore</button></div>):<p>No removed stores{search?' match your search':''}.</p>}</div>
    </section>}
    {view==='changes'&&<section className="store-direct-group">
      <h3>Renamed or merged stores ({preferences.aliases?.length||0})</h3><p>Undo a name change if you want to restore its original suggestion.</p>
      <div className="store-direct-list">{(preferences.aliases||[]).filter(a=>matches(a.from)||matches(a.to)).length?(preferences.aliases||[]).filter(a=>matches(a.from)||matches(a.to)).map(a=><div key={a.from} className="store-management-restore store-direct-row"><span>{a.from} → {a.to}</span><button type="button" className="btn" aria-label={'Undo edit of '+a.from} disabled={busy} onClick={()=>save(removeStoreAlias(preferences,a.from)).catch(()=>{})}>Undo</button></div>):<p>No name changes{search?' match your search':''}.</p>}</div>
    </section>}
    {error&&!validation&&<p role="alert">{error}</p>}
  </div>;
}

function StoreManagementForAccount({account,groups,backend,showToast,ctx,standalone,onNearby}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const preferences=account.settings?.storePreferences||{};
  async function persist(operation,message){
    if(lock.current) throw new Error('A store change is already saving.');
    lock.current=true;setBusy(true);setError('');
    try{await operation();showToast(message);}
    catch(e){setError(e?.message||'Could not save store preferences. Try again.');throw e;}
    finally{lock.current=false;setBusy(false);}
  }
  const save=next=>persist(()=>backend.updateAccount(account.id,{'settings.storePreferences':next}),'Store suggestions updated. Your history is unchanged.');
  const add=name=>persist(()=>rememberNamedStores(ctx,[name]),'Store added.');
  const body=<Management groups={groups} preferences={preferences} savedStores={account.settings?.stores||[]} {...{save,add,busy,error,onNearby}}/>;
  if(standalone)return body;
  return <details className="store-management"><summary>Manage stores</summary>{body}</details>;
}

export default function StoreManagement({standalone=false,onNearby}={}){
  const {account,ctx,items,purchases,receipts,role,backend,showToast}=useApp();
  if(!account||!can(role,'edit'))return null;
  const groups=storeGroups({stores:[...(account.settings?.stores||[]),...(account.settings?.storeKinds||[]).map(k=>k.name)],items,purchases,receipts,commonStores:COMMON_STORES,preferences:account.settings?.storePreferences||{}});
  return <StoreManagementForAccount key={account.id} {...{account,ctx,groups,backend,showToast,standalone,onNearby}}/>;
}
