import { shoppingTrips, tripName } from '../lib/shoppingLists.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import ItemPhotoViewer from './ItemPhotoViewer.jsx';
import { markBought, putOnList, takeOffList, isOnList, setSeenPrice, refreshPrices, snoozeUntil } from '../data/actions.js';
import SnoozePicker from './SnoozePicker.jsx';
import { storeLinks, seenPrices, refurbPrice, hasPriceProvider, currentQuota, onQuota, refreshQuota } from '../lib/prices.js';
import { deptOf } from '../lib/tripPlan.js';
import { linkHost, isBlockedSeller, isKnownRetailer } from '../lib/storeMatch.js';
import { lastPurchaseMap, lastBuy } from '../lib/history.js';
import { fmtMoney, fmtDate, fmtRenewalDate, toInputDate, fromInputDate, fmtQty } from '../lib/format.js';
import { HOUSEHOLD_CATEGORIES } from '../lib/categories.js';
import { can, DEMO_MODE } from '../lib/config.js';
import { compressImage, isImageFile, toReadableImage } from '../lib/receipts.js';
import { itemPriority, priorityPatch, PRIORITY_OPTIONS } from '../lib/priority.js';
import { rememberNamedStore } from '../data/actions.js';
import { COMMON_STORES } from '../lib/tripPlan.js';
import { canonicalStoreName, storeGroups, storeKey } from '../lib/storePreferences.js';
import StoreManagement from './StoreManagement.jsx';

const draftOf = (item, pred) => ({
  shoppingTrip: item.shoppingTrip || '', name: item.name || '', qty: String(item.qty ?? 1), unit: item.unit || '', store: item.store || '',
  lastPrice: String(item.lastPrice ?? ''), category: item.category || 'Other',
  priority: itemPriority(item), note: item.note || '', photo: item.photo || null,
  cadenceMode: item.cadence?.mode || 'auto', days: Number(item.cadence?.days || Math.round(pred?.intervalDays || 14)),
});

export default function ItemSheet({ item, onClose }) {
  const { ctx, backend, account, purchases, receipts, predictions, role, items, showToast } = useApp();
  const editor = can(role, 'edit');
  const [logDate, setLogDate] = useState(toInputDate());
  const [logPrice, setLogPrice] = useState(item.lastPrice ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const pred = predictions[item.id];
  const [draft, setDraft] = useState(() => draftOf(item, pred));
  const [viewingPhoto,setViewingPhoto] = useState(false);
  const photoTrigger = useRef(null);
  const photoButton = draft.photo ? <div className="photo-box"><button ref={photoTrigger} type="button" className="item-photo-preview" aria-label={`See and zoom the photo of ${draft.name}`} aria-haspopup="dialog" onClick={()=>setViewingPhoto(true)}><img src={draft.photo} alt={`The ${draft.name} to buy`} /></button></div> : null;
  const savedDraft = useRef(draft);
  const [saving, setSaving] = useState(false);
  const dirty = Object.keys(draft).some((key) => draft[key] !== savedDraft.current[key]);
  const change = (key, value) => setDraft((before) => ({ ...before, [key]: value }));
  const cats = account?.categories || HOUSEHOLD_CATEGORIES;
  const preferences=account?.settings?.storePreferences||{};
  const groups=storeGroups({stores:[...(account?.settings?.stores||[]),...(account?.settings?.storeKinds||[]).map(k=>k.name)],items,purchases,receipts,commonStores:COMMON_STORES,preferences});
  const canonicalDraftStore=canonicalStoreName(draft.store,preferences);
  const draftStoreLabel=groups.all.find(n=>storeKey(n)===storeKey(canonicalDraftStore))||canonicalDraftStore;
  // A plain list, not a type-ahead box: on Android the type-ahead arrow only focuses the text box.
  const [addingStore, setAddingStore] = useState(false);
  const storeKnown = !draftStoreLabel || groups.all.includes(draftStoreLabel);
  const trips = useMemo(() => shoppingTrips(items), [items]);
  const [addingTrip, setAddingTrip] = useState(false);
  const tripKnown = !draft.shoppingTrip || trips.includes(draft.shoppingTrip);
  const history = purchases.filter((p) => p.itemId === item.id).sort((a, b) => b.purchasedAt - a.purchasedAt);
  const cadence = { mode: draft.cadenceMode, days: draft.days };
  const [quota, setQuota] = useState(currentQuota());
  useEffect(() => {
    if (!hasPriceProvider()) return undefined;
    const off = onQuota(setQuota);
    refreshQuota();
    return off;
  }, []);
  const last = lastBuy(item, lastPurchaseMap(history)[item.id]);
  const links = storeLinks(item);
  const { best } = seenPrices(item);
  // Electronics: a certified refurbished price, when a lookup found one, comes first.
  const isTech = deptOf(item) === 'electronics';
  const refurb = isTech ? refurbPrice(item) : null;
  const [looking, setLooking] = useState(false);
  const real = (seen) => (seen && seen.by !== 'sample' ? seen : null);
  const elsewhereRaw = real(item.seenPrices?.any);
  const elsewhere = elsewhereRaw && !isBlockedSeller(elsewhereRaw.storeName, elsewhereRaw.url) && isKnownRetailer(elsewhereRaw.storeName) ? elsewhereRaw : null;
  const seenLabel = (seen) => {
    if (!seen?.at) return '';
    if (seen.by === 'auto') return `found ${fmtDate(seen.at)}`;
    return `you saw ${fmtDate(seen.at)}`;
  };
  async function lookUp() {
    setLooking(true);
    try {
      const { found } = await refreshPrices(ctx, { ...item, name: draft.name.trim(), note: draft.note.trim() });
      const q = currentQuota();
      const left = q ? ` ${q.left} lookups left for your household.` : '';
      const reset = fmtRenewalDate(q?.renews);
      showToast((found ? 'Prices updated.' : 'No prices found. Try a more specific name, like "Bounty paper towels 12 rolls".') + left + (reset ? ` Resets ${reset}.` : ''));
    } catch (e) {
      showToast(e?.message || 'Price lookup failed. Please try again.');
    } finally { setLooking(false); }
  }

  const save = (patch) => backend.update(ctx.accountId, 'items', item.id, patch);
  const photoInput = useRef();
  const cameraInput = useRef();
  const [photoBusy, setPhotoBusy] = useState(false);
  async function saveChanges() {
    if (!dirty) return item;
    const name = draft.name.trim();
    const qty = Number(draft.qty);
    const price = draft.lastPrice.trim() === '' ? null : Number(draft.lastPrice);
    if (!name) { showToast('Enter an item name before saving.'); return null; }
    if (!Number.isFinite(qty) || qty <= 0) { showToast('Enter a quantity greater than zero.'); return null; }
    if (price !== null && (!Number.isFinite(price) || price < 0)) { showToast('Enter a valid price.'); return null; }
    const before = savedDraft.current;
    const patch = {};
    if (draft.shoppingTrip !== before.shoppingTrip) patch.shoppingTrip = tripName(draft.shoppingTrip, items);
    if (draft.name !== before.name) patch.name = name;
    if (draft.qty !== before.qty) patch.qty = qty;
    if (draft.unit !== before.unit) patch.unit = draft.unit.trim();
    if (draft.store !== before.store) patch.store = canonicalStoreName(draft.store,preferences);
    if (draft.lastPrice !== before.lastPrice) patch.lastPrice = price;
    if (draft.category !== before.category) { patch.category = draft.category; patch.categoryByHand = true; }
    if (draft.note !== before.note) patch.note = draft.note.trim();
    if (draft.photo !== before.photo) { patch.photo = draft.photo; patch.photoAt = draft.photo ? Date.now() : null; }
    if (draft.priority !== before.priority) Object.assign(patch, priorityPatch(draft.priority));
    if (draft.cadenceMode !== before.cadenceMode ||
      (draft.cadenceMode === 'manual' && draft.days !== before.days)) {
      patch.cadence = { mode: draft.cadenceMode, ...(draft.cadenceMode === 'manual' ? { days: draft.days } : {}) };
    }
    if (!Object.keys(patch).length) {
      savedDraft.current = draft;
      setDraft({ ...draft });
      return item;
    }
    setSaving(true);
    try {
      await save(patch);
      if (patch.store) await rememberNamedStore(ctx, patch.store).catch((e) => console.warn('Could not remember store', e));
      savedDraft.current = { ...draft, name, qty: String(qty), lastPrice: String(price ?? ''), note: draft.note.trim() };
      setDraft((current) => current === draft ? savedDraft.current : current);
      showToast('Item saved.');
      return { ...item, ...patch };
    } catch (err) {
      showToast(err.message || 'Could not save the item. Try again.');
      return null;
    } finally { setSaving(false); }
  }
  function closeDetails() {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    onClose();
  }

  // A photo of the exact product, kept small so it fits on the item itself (about 100 KB).
  async function addPhoto(file) {
    if (!file) return;
    if (!isImageFile(file)) { showToast('Pick a photo (JPG, PNG or HEIC).'); return; }
    setPhotoBusy(true);
    try {
      try { file = await toReadableImage(file); } catch (e) { showToast(e.message); return; }
      const photo = await compressImage(file, { maxSide: 900, maxChars: 150_000 });
      change('photo', photo);
    } catch (e) {
      console.error('Photo failed', e);
      showToast("Couldn't use that photo. Try another one.");
    } finally {
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = '';
      if (cameraInput.current) cameraInput.current.value = '';
    }
  }
  async function removePhoto() {
    change('photo', null);
  }
  const num = (v) => (v === '' || v == null ? null : Number(v));

  async function logPurchase() {
    const current = await saveChanges();
    if (!current) return;
    try {
      const price = String(logPrice) === String(item.lastPrice ?? '') ? current.lastPrice : num(logPrice);
      const { undo } = await markBought(ctx, current, { date: fromInputDate(logDate), price });
      showToast(`Logged ${current.name} on ${fmtDate(fromInputDate(logDate), { withYear: true })}`, undo);
      onClose();
    } catch (err) { showToast(err.message || 'Could not mark this item bought.'); }
  }
  async function remove() {
    if (deleting) return;
    setDeleting(true);
    const copy = Object.fromEntries(Object.entries(item).filter(([k, v]) => k !== 'id' && v !== undefined));
    try {
      await backend.remove(ctx.accountId, 'items', item.id);
      showToast(`Deleted ${item.name}. Past purchases stay in your history.`, () => backend.commit(ctx.accountId, [{ type: 'set', coll: 'items', id: item.id, data: copy }]));
      onClose();
    } catch (err) {
      showToast(err.message || 'Could not delete this item. Try again.');
    } finally {
      setDeleting(false);
    }
  }
  // Off the list with nothing logged: no purchase, no change to the history or the price.
  async function removeFromList() {
    const current = await saveChanges();
    if (!current) return;
    const undo = await takeOffList(ctx, current);
    showToast(`Removed ${current.name} from the list. Nothing was logged as bought.`, undo);
    onClose();
  }

  let predLine = 'Not enough history yet. Two purchases are needed before the app can estimate how often you buy this.';
  if (pred?.basis === 'history') predLine = `From ${pred.samples} purchases, this lasts about ${Math.round(pred.intervalDays)} days (${pred.confidence} confidence). Next need: ${fmtDate(pred.nextDate, { withYear: true })}.`;
  if (pred?.basis === 'manual') predLine = `You set this to every ${cadence.days} days. Next need: ${fmtDate(pred.nextDate, { withYear: true })}.`;
  if (pred?.basis === 'off') predLine = 'Predictions are off for this item.';
  if (pred?.basis === 'learning' && history.length === 1) predLine = 'One purchase logged. One more and the app can estimate when you will need it again. You can also set a schedule below.';

  if (confirmDelete) {
    const cancel = () => { if (!deleting) setConfirmDelete(false); };
    return <Sheet key="delete" title={`Delete ${item.name}?`} onClose={cancel}>
      <p>Delete this item from your shared list? Past purchases will stay in your history.</p>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button type="button" className="btn grow" disabled={deleting} onClick={cancel}>Cancel</button>
        <button type="button" className="btn danger grow" disabled={deleting} onClick={remove}>
          {deleting ? 'Deleting…' : 'Yes, delete'}
        </button>
      </div>
    </Sheet>;
  }

  return (
    <Sheet key="details" title={item.name} onClose={closeDetails}>
      <div className="stack">
        {editor ? (
          <>
            <label className="field"><span>Item name</span>
              <input className="input" value={draft.name} onChange={(e) => change('name', e.target.value)} />
            </label>
            <div className="field photo-field">
              {photoButton}
              {photoBusy && <p className="small muted" style={{ margin: '0 0 6px' }}>Preparing photo…</p>}
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <label className={`btn${photoBusy ? ' is-disabled' : ''}`}>{draft.photo ? 'Retake photo' : 'Take photo'}
                  <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" disabled={photoBusy} onChange={(e) => addPhoto(e.target.files?.[0])} />
                </label>
                <label className={`btn${photoBusy ? ' is-disabled' : ''}`}>{draft.photo ? 'Choose another' : 'Choose photo'}
                  <input ref={photoInput} type="file" accept="image/*,.heic,.heif" className="sr-only" disabled={photoBusy} onChange={(e) => addPhoto(e.target.files?.[0])} />
                </label>
                {draft.photo && <button type="button" className="btn ghost" onClick={removePhoto}>Remove photo</button>}
              </div>
            </div>
            <button type="button" className="btn primary block item-save-button" onClick={async () => { if (await saveChanges()) onClose(); }} disabled={saving || photoBusy}>
              {saving ? 'Saving…' : dirty ? 'Save' : 'Done'}
            </button>
            <button type="button" className="btn block" onClick={logPurchase} disabled={saving || photoBusy}>Mark bought</button>
            <details className="purchase-options small">
              <summary>Purchase date or price</summary>
              <div className="grid2" style={{ marginTop: 10 }}>
                <label className="field"><span>Date bought</span><input type="date" className="input" value={logDate} max={toInputDate()} onChange={(e) => setLogDate(e.target.value)} /></label>
                <label className="field"><span>Price each</span><input className="input" inputMode="decimal" value={logPrice} onChange={(e) => setLogPrice(e.target.value)} placeholder="0.00" /></label>
              </div>
            </details>
            {isOnList(item) && (
              <div>
                <button type="button" className="btn block" onClick={removeFromList}>Remove from list</button>
                <p className="tiny muted" style={{ marginTop: 6 }}>Changed your mind? This takes it off the list without logging a purchase.</p>
              </div>
            )}
            <div className="grid2">
              <div className="field">
                <span className="small muted" style={{ display: 'block', marginBottom: 4 }}>Quantity</span>
                <div className="stepper">
                  <button type="button" aria-label="Less" onClick={() => change('qty', String(Math.max(1, (Number(draft.qty) || 1) - 1)))}>−</button>
                  <input aria-label="Quantity" inputMode="decimal" value={draft.qty} onChange={(e) => change('qty', e.target.value)} />
                  <button type="button" aria-label="More" onClick={() => change('qty', String((Number(draft.qty) || 1) + 1))}>+</button>
                </div>
              </div>
              <label className="field"><span>Unit</span>
                <input className="input" value={draft.unit} onChange={(e) => change('unit', e.target.value)} />
              </label>
            </div>
            {!!item.recipeTags?.length && <p className="small">For: {item.recipeTags.map((tag) => tag.title + (tag.day ? ` (${tag.day})` : '')).join(', ')}</p>}
            {/* Full width, so long store names like "Walmart Supercenter · Germantown, MD" show whole. */}
            <div className="stack">
              <label className="field"><span>Where to buy</span>
                <select className="input" aria-label="Where to buy" value={addingStore ? '__new__' : draftStoreLabel}
                  onChange={(e) => { const v = e.target.value; setAddingStore(v === '__new__'); change('store', v === '__new__' ? '' : v); }}>
                  <option value="">Any store</option>
                  <option value="__new__">+ Add a new store</option>
                  {!addingStore && !storeKnown && <option value={draftStoreLabel}>{draftStoreLabel} (current assignment)</option>}
                  {groups.frequent.length>0 && <optgroup label="Frequently used">{groups.frequent.map(name=><option key={name}>{name}</option>)}</optgroup>}
                  {groups.saved.length>0 && <optgroup label="Your saved stores">{groups.saved.map(name=><option key={name}>{name}</option>)}</optgroup>}
                  {groups.common.length>0 && <optgroup label="Common stores">{groups.common.map(name=><option key={name}>{name}</option>)}</optgroup>}
                </select>
              </label>
              {addingStore && <label className="field"><span>New store name</span>
                <input className="input" value={draft.store} maxLength={120} autoFocus placeholder="e.g., Giant" onChange={(e) => change('store', e.target.value)} />
              </label>}
              <StoreManagement />
            </div>
            <label className="field"><span>Last price paid (each)</span>
              <input className="input" inputMode="decimal" value={draft.lastPrice} placeholder="0.00" onChange={(e) => change('lastPrice', e.target.value)} />
            </label>
            <div className="stack">
              <label className="field"><span>Shopping trip (optional)</span>
                <select className="input" value={addingTrip ? '__new__' : draft.shoppingTrip}
                  onChange={(e) => { const v = e.target.value; setAddingTrip(v === '__new__'); change('shoppingTrip', v === '__new__' ? '' : v); }}>
                  <option value="">Everyday list</option>
                  <option value="__new__">+ New trip list</option>
                  {!addingTrip && !tripKnown && <option value={draft.shoppingTrip}>{draft.shoppingTrip}</option>}
                  {trips.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              {addingTrip && <label className="field"><span>New trip name</span>
                <input className="input" value={draft.shoppingTrip} maxLength={60} autoFocus placeholder="e.g., Cancun Trip" onChange={(e) => change('shoppingTrip', e.target.value)} />
              </label>}
            </div>
            <label className="field"><span>Type</span>
              <select className="input" value={draft.category} onChange={(e) => change('category', e.target.value)}>
                {[...new Set([...cats, item.category || 'Other'])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="field"><span>Priority (optional)</span>
              <select className="input" value={draft.priority} onChange={(e) => change('priority', e.target.value)}>
                {PRIORITY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <span className="tiny muted">Urgent: get first. Low Priority or no priority: get whenever.</span>
            </label>

            <label className="field item-note-field"><span>Note</span>
              <textarea className="input" value={draft.note} placeholder="Brand, size, color, or anything else to remember"
                onChange={(e) => change('note', e.target.value)} />
            </label>

            <details className="card ux-disclosure">
              <summary>Last purchase</summary>
              {last ? (
                <dl className="facts small">
                  <div><dt>Date</dt><dd>{fmtDate(last.at, { withYear: true })}</dd></div>
                  <div><dt>Quantity</dt><dd>{last.qty != null ? fmtQty(last.qty, last.unit) || '1' : 'Not recorded'}</dd></div>
                  <div><dt>Price each</dt><dd>{last.unitPrice != null ? fmtMoney(last.unitPrice) : 'Not recorded'}</dd></div>
                </dl>
              ) : <p className="small muted">Not bought yet. Check it off or log a receipt and the date, quantity and price show here.</p>}
              {last?.store && <p className="tiny muted" style={{ marginTop: 6 }}>Bought at {last.store}</p>}
            </details>

            <details className="card ux-disclosure">
              <summary>Compare prices</summary>
              <p className="small muted" style={{ marginBottom: 8 }}>
                {hasPriceProvider() ? 'Tap Look up prices to check stores. ' : ''}Tap a store to open it, or type a price you see.
                {refurb ? ` Certified refurbished: ${fmtMoney(refurb.price)} at ${refurb.storeName}.` : ''}
                {best ? ` Cheapest new: ${best.store} at ${fmtMoney(best.price)}.` : ''}
              </p>
              {DEMO_MODE && <p className="small" style={{ marginBottom: 8 }}>This demo can't look up live prices. On your site they fill in from Google Shopping once the price key is set up.</p>}
              {looking && <p className="small" role="status" style={{ marginBottom: 8 }}>Looking up prices…</p>}
              {isTech && (refurb ? (
                <div className="refurb-line">
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <span className="chip gold">Certified refurbished</span>
                    <strong className="grow" style={{ textAlign: 'right', fontSize: '1.1rem' }}>{fmtMoney(refurb.price)}</strong>
                  </div>
                  <p className="tiny muted" style={{ margin: '4px 0 0' }}>
                    {refurb.storeName}{refurb.title ? ` · ${refurb.title}` : ''} · {seenLabel(refurb)}
                    {refurb.url && <> · <a href={refurb.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', minHeight: 44, lineHeight: '44px' }}>{linkHost(refurb.url)}&nbsp;↗</a></>}
                  </p>
                </div>
              ) : item.pricesCheckedAt ? (
                <p className="tiny muted" style={{ marginBottom: 8 }}>No certified refurbished listing from a maker or major retailer turned up in the last lookup.</p>
              ) : null)}
              {isTech && <h4 className="tiny muted" style={{ margin: '8px 0 4px', textTransform: 'uppercase', letterSpacing: '.04em' }}>New</h4>}
              <div className="price-list">
                {links.filter((l) => l.id !== 'any').map((l) => {
                  const seen = real(item.seenPrices?.[l.id]);
                  return (
                    <div key={l.id} className="price-line">
                      <a className="chip blue" href={l.href} target="_blank" rel="noopener noreferrer">{l.name}&nbsp;↗</a>
                      <span className="grow tiny muted">{seenLabel(seen)}{seen?.url && <> on <a href={seen.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', minHeight: 44, lineHeight: '44px' }}>{linkHost(seen.url)}&nbsp;↗</a></>}</span>
                      <input key={seen?.at || 'none'} className="input price-input" inputMode="decimal" aria-label={`Price at ${l.name}`} placeholder="$" defaultValue={seen?.price ?? ''}
                        onBlur={async (e) => {
                          const v = e.target.value.replace(/[$,\s]/g, '');
                          if (String(seen?.price ?? '') === v) return;
                          const undo = await setSeenPrice(ctx, item, l.id, v === '' ? null : v);
                          showToast(v === '' ? `Cleared the ${l.name} price` : `Saved ${l.name}: ${fmtMoney(v)}`, undo);
                        }} />
                    </div>
                  );
                })}
                {elsewhere?.price != null && (
                  <div className="price-line">
                    {elsewhere.url
                      ? <a className="chip blue" href={elsewhere.url} target="_blank" rel="noopener noreferrer">{elsewhere.storeName || 'Elsewhere'}&nbsp;↗</a>
                      : <span className="chip">{elsewhere.storeName || 'Elsewhere'}</span>}
                    <span className="grow tiny muted">cheapest elsewhere{elsewhere.url && <> on <a href={elsewhere.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', minHeight: 44, lineHeight: '44px' }}>{linkHost(elsewhere.url)}&nbsp;↗</a></>}</span>
                    <strong className="price-input" style={{ display: 'inline-block' }}>{fmtMoney(elsewhere.price)}</strong>
                  </div>
                )}
              </div>
              {hasPriceProvider() && (
                <>
                  <button type="button" className="btn" style={{ marginTop: 10 }} onClick={lookUp} disabled={dirty || looking || quota?.left === 0}>
                    {dirty ? 'Save changes to look up prices' : looking ? 'Looking…' : quota?.left === 0 ? (quota.paused ? 'Lookups paused' : 'No lookups left') : item.pricesCheckedAt ? 'Look up prices again' : 'Look up prices'}
                  </button>
                  <p className="tiny muted" role="status" style={{ marginTop: 6 }}>
                    {quota?.paused ? 'Price lookups are paused for everyone this month.' : quota ? `Lookups left for your household: ${quota.left}. Each lookup uses one.` : 'Each lookup uses one of your household\'s monthly price lookups.'}
                    {fmtRenewalDate(quota?.renews) ? ` Resets ${fmtRenewalDate(quota.renews)}.` : ''}
                  </p>
                </>
              )}
              <a className="small" href={links.find((l) => l.id === 'any').href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', marginTop: 8, minHeight: 44 }}>Compare more stores on Google Shopping&nbsp;↗</a>
            </details>

            {(['needed', 'requested', 'snoozed'].includes(item.status)) && (
              <details className="card snooze-card" style={{ background: '#fff' }} open={item.status === 'snoozed' && (item.snoozeUntil || 0) > Date.now()}>
                <summary><h3 style={{ display: 'inline' }}>Snooze</h3> <span className="small muted">take it off the list for a while</span></summary>
                <div style={{ marginTop: 10 }}>
                  <SnoozePicker current={item.status === 'snoozed' && (item.snoozeUntil || 0) > Date.now() ? item.snoozeUntil : null}
                    onPick={async (until) => {
                      const current = await saveChanges();
                      if (!current) return;
                      const undo = await snoozeUntil(ctx, current, until);
                      showToast(`Snoozed ${current.name} until ${new Date(until).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`, undo);
                      onClose();
                    }} />
                </div>
              </details>
            )}

            <div className="card" style={{ background: '#fff' }}>
              <h3 style={{ marginBottom: 6 }}>When will we need it?</h3>
              <p className="small" style={{ marginBottom: 10 }}>{predLine}</p>
              <div className="seg seg-fill" role="group" aria-label="Prediction mode">
                <button type="button" aria-pressed={cadence.mode === 'auto'} onClick={() => change('cadenceMode', 'auto')}>Learn it</button>
                <button type="button" aria-pressed={cadence.mode === 'manual'} onClick={() => change('cadenceMode', 'manual')}>Set schedule</button>
                <button type="button" aria-pressed={cadence.mode === 'off'} onClick={() => change('cadenceMode', 'off')}>Off</button>
              </div>
              {cadence.mode === 'manual' && (
                <label className="row small" style={{ marginTop: 10 }}>
                  Every
                  <input type="range" min="1" max="120" step="1" value={draft.days} onChange={(e) => change('days', Number(e.target.value))}
                    className="grow" aria-label="Days between purchases" />
                  <strong style={{ minWidth: 64 }}>{draft.days} days</strong>
                </label>
              )}
            </div>

            {!isOnList(item) && <button type="button" className="btn block" onClick={async () => {
              const current = await saveChanges();
              if (!current) return;
              const u = await putOnList(ctx, current);
              showToast(`Added ${current.name}`, u);
              onClose();
            }}>Add to list</button>}
          </>
        ) : (
          <div><p className="muted">{[fmtQty(item.qty, item.unit), item.store, item.category].filter(Boolean).join(' · ')}</p>{item.note && <p className="small">{item.note}</p>}{photoButton}</div>
        )}

        {history.length > 0 && (
          <details className="card ux-disclosure">
            <summary>Purchase history</summary>
            <ul className="hist-list small">
              {history.slice(0, 8).map((p) => (
                <li key={p.id}>
                  <div className="hist-main">
                    <span>{fmtDate(p.purchasedAt, { withYear: true })} · {fmtQty(p.qty, p.unit) || '1'}</span>
                    <strong>{fmtMoney(p.total ?? p.unitPrice)}</strong>
                  </div>
                  {p.store && <div className="tiny muted">{p.store}</div>}
                </li>
              ))}
            </ul>
          </details>
        )}

        {editor && (
          <button type="button" className="btn danger block" onClick={() => setConfirmDelete(true)} aria-haspopup="dialog">Delete item</button>
        )}
      </div>
      {viewingPhoto && draft.photo && <ItemPhotoViewer src={draft.photo} name={draft.name} note={draft.note} onClose={()=>setViewingPhoto(false)} triggerRef={photoTrigger} />}
    </Sheet>
  );
}
