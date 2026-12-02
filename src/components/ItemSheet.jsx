import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import { markBought, putOnList, takeOffList, isOnList, setSeenPrice, refreshPrices, canLookUpAgain, snoozeUntil } from '../data/actions.js';
import SnoozePicker from './SnoozePicker.jsx';
import { storeLinks, seenPrices, refurbPrice, hasPriceProvider, currentQuota, onQuota, refreshQuota } from '../lib/prices.js';
import { deptOf } from '../lib/tripPlan.js';
import { linkHost, isBlockedSeller, isKnownRetailer } from '../lib/storeMatch.js';
import { lastPurchaseMap, lastBuy } from '../lib/history.js';
import { fmtMoney, fmtDate, toInputDate, fromInputDate, fmtQty } from '../lib/format.js';
import { HOUSEHOLD_CATEGORIES } from '../lib/categories.js';
import { can, DEMO_MODE } from '../lib/config.js';
import { compressImage, isImageFile, toReadableImage } from '../lib/receipts.js';
import { itemPriority, priorityPatch, PRIORITY_OPTIONS } from '../lib/priority.js';

// Every field saves as soon as it changes, so there is no Save button to forget.
export default function ItemSheet({ item, focus, onClose }) {
  const { ctx, backend, account, purchases, predictions, role, items, showToast } = useApp();
  const editor = can(role, 'edit');
  const [logDate, setLogDate] = useState(toInputDate());
  const [logPrice, setLogPrice] = useState(item.lastPrice ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const pred = predictions[item.id];
  const cats = account?.categories || HOUSEHOLD_CATEGORIES;
  const stores = useMemo(() => [...new Set(items.map((i) => i.store).filter(Boolean))].sort(), [items]);
  const history = purchases.filter((p) => p.itemId === item.id).sort((a, b) => b.purchasedAt - a.purchasedAt);
  const cadence = item.cadence || { mode: 'auto' };
  const [days, setDays] = useState(cadence.days || Math.round(pred?.intervalDays || 14));
  const [qty, setQty] = useState(item.qty ?? 1);
  const pricesRef = useRef(null);
  const [quota, setQuota] = useState(currentQuota());
  useEffect(() => {
    if (!hasPriceProvider()) return undefined;
    const off = onQuota(setQuota);
    refreshQuota();
    return off;
  }, []);
  useEffect(() => { if (focus === 'prices') pricesRef.current?.scrollIntoView({ block: 'start' }); }, [focus]);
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
      const { found, recent } = await refreshPrices(ctx, item);
      const q = currentQuota();
      const left = q ? ` ${q.left} lookups left for your household this month.` : '';
      showToast(recent ? 'Already checked today. Change the name or note to check again.' : (found ? 'Prices updated.' : 'No prices found. Try a more specific name, like "Bounty paper towels 12 rolls".') + left);
    } catch (e) {
      showToast(e?.message || 'Price lookup failed. Please try again.');
    } finally { setLooking(false); }
  }

  const save = (patch) => backend.update(ctx.accountId, 'items', item.id, patch);
  const photoInput = useRef();
  const cameraInput = useRef();
  const [photoBusy, setPhotoBusy] = useState(false);
  const noteTimer = useRef(null);
  const pendingNote = useRef(null);
  function flushNote() {
    clearTimeout(noteTimer.current);
    if (pendingNote.current === null) return;
    const note = pendingNote.current;
    pendingNote.current = null;
    save({ note, pricesCheckedAt: null }).catch(() => showToast('Could not save the note. Try again.'));
  }
  useEffect(() => () => {
    clearTimeout(noteTimer.current);
    if (pendingNote.current !== null) {
      backend.update(ctx.accountId, 'items', item.id, { note: pendingNote.current, pricesCheckedAt: null })
        .catch(() => showToast('Could not save the note. Try again.'));
    }
  }, [backend, ctx.accountId, item.id, showToast]);

  // A photo of the exact product, kept small so it fits on the item itself (about 100 KB).
  async function addPhoto(file) {
    if (!file) return;
    if (!isImageFile(file)) { showToast('Pick a photo (JPG, PNG or HEIC).'); return; }
    setPhotoBusy(true);
    try {
      try { file = await toReadableImage(file); } catch (e) { showToast(e.message); return; }
      const photo = await compressImage(file, { maxSide: 900, maxChars: 150_000 });
      const before = item.photo || null;
      await save({ photo, photoAt: Date.now() });
      showToast(before ? 'Photo replaced.' : 'Photo added. It shows on the list and in Trips.', before ? () => save({ photo: before }) : () => save({ photo: null }));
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
    const before = item.photo;
    await save({ photo: null });
    showToast('Photo removed.', () => save({ photo: before }));
  }
  const num = (v) => (v === '' || v == null ? null : Number(v));

  async function logPurchase() {
    const { undo } = await markBought(ctx, item, { date: fromInputDate(logDate), price: num(logPrice) });
    showToast(`Logged ${item.name} on ${fmtDate(fromInputDate(logDate), { withYear: true })}`, undo);
    onClose();
  }
  async function remove() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    // Keep a copy so a delete tapped by mistake can be undone from the message.
    const copy = Object.fromEntries(Object.entries(item).filter(([k, v]) => k !== 'id' && v !== undefined));
    await backend.remove(ctx.accountId, 'items', item.id);
    showToast(`Deleted ${item.name}. Past purchases stay in your history.`, () => backend.commit(ctx.accountId, [{ type: 'set', coll: 'items', id: item.id, data: copy }]));
    onClose();
  }
  // Off the list with nothing logged: no purchase, no change to the history or the price.
  async function removeFromList() {
    const undo = await takeOffList(ctx, item);
    showToast(`Removed ${item.name} from the list. Nothing was logged as bought.`, undo);
    onClose();
  }

  let predLine = 'Not enough history yet. Two purchases are needed before the app can estimate how often you buy this.';
  if (pred?.basis === 'history') predLine = `From ${pred.samples} purchases, this lasts about ${Math.round(pred.intervalDays)} days (${pred.confidence} confidence). Next need: ${fmtDate(pred.nextDate, { withYear: true })}.`;
  if (pred?.basis === 'manual') predLine = `You set this to every ${cadence.days} days. Next need: ${fmtDate(pred.nextDate, { withYear: true })}.`;
  if (pred?.basis === 'off') predLine = 'Predictions are off for this item.';
  if (pred?.basis === 'learning' && history.length === 1) predLine = 'One purchase logged. One more and the app can estimate when you will need it again. You can also set a schedule below.';

  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="stack">
        {editor ? (
          <>
            <label className="field"><span>Item name</span>
              <input className="input" key={item.id} defaultValue={item.name}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (!name) { e.target.value = item.name; return; }
                  if (name !== item.name) save({ name, pricesCheckedAt: null }).catch(() => showToast('Could not change the item name. Try again.'));
                }} />
            </label>
            <div className="field photo-field">
              {item.photo && <div className="photo-box"><img src={item.photo} alt={`The ${item.name} to buy`} /></div>}
              {photoBusy && <p className="small muted" style={{ margin: '0 0 6px' }}>Saving the photo…</p>}
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <label className={`btn${photoBusy ? ' is-disabled' : ''}`}>{item.photo ? 'Retake photo' : 'Take photo'}
                  <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" disabled={photoBusy} onChange={(e) => addPhoto(e.target.files?.[0])} />
                </label>
                <label className={`btn${photoBusy ? ' is-disabled' : ''}`}>{item.photo ? 'Choose another' : 'Choose photo'}
                  <input ref={photoInput} type="file" accept="image/*,.heic,.heif" className="sr-only" disabled={photoBusy} onChange={(e) => addPhoto(e.target.files?.[0])} />
                </label>
                {item.photo && <button type="button" className="btn ghost" onClick={removePhoto}>Remove photo</button>}
              </div>
            </div>
            {isOnList(item) && (
              <div>
                <button type="button" className="btn block" onClick={removeFromList}>Remove from list</button>
                <p className="tiny muted" style={{ marginTop: 6 }}>Changed your mind? This takes it off the list without logging a purchase.</p>
              </div>
            )}
            <div className="card" style={{ background: '#fff' }}>
              <h3 style={{ marginBottom: 6 }}>Last time</h3>
              {last ? (
                <dl className="facts small">
                  <div><dt>Date</dt><dd>{fmtDate(last.at, { withYear: true })}</dd></div>
                  <div><dt>Quantity</dt><dd>{last.qty != null ? fmtQty(last.qty, last.unit) || '1' : 'Not recorded'}</dd></div>
                  <div><dt>Price each</dt><dd>{last.unitPrice != null ? fmtMoney(last.unitPrice) : 'Not recorded'}</dd></div>
                </dl>
              ) : <p className="small muted">Not bought yet. Check it off or log a receipt and the date, quantity and price show here.</p>}
              {last?.store && <p className="tiny muted" style={{ marginTop: 6 }}>Bought at {last.store}</p>}
            </div>

            <div className="card" style={{ background: '#fff', scrollMarginTop: 12 }} ref={pricesRef}>
              <h3 style={{ marginBottom: 4 }}>Today's prices</h3>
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
                  <button type="button" className="btn" style={{ marginTop: 10 }} onClick={lookUp} disabled={looking || !canLookUpAgain(item) || quota?.left === 0}>
                    {looking ? 'Looking…' : quota?.left === 0 ? (quota.paused ? 'Lookups paused' : 'No lookups left') : !canLookUpAgain(item) ? 'Checked today' : item.pricesCheckedAt ? 'Look up prices again' : 'Look up prices'}
                  </button>
                  <p className="tiny muted" role="status" style={{ marginTop: 6 }}>
                    {quota?.paused ? 'Price lookups are paused for everyone this month.' : quota ? `Lookups left for your household this month: ${quota.left}. Each lookup uses one.` : 'Each lookup uses one of your household\'s monthly price lookups.'}
                    {quota?.left === 0 && quota.renews ? ` They reset ${fmtDate(Date.parse(quota.renews), { withYear: true })}.` : ''}
                  </p>
                </>
              )}
              <a className="small" href={links.find((l) => l.id === 'any').href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', marginTop: 8, minHeight: 44 }}>Compare more stores on Google Shopping&nbsp;↗</a>
            </div>

            <div className="grid2">
              <div className="field">
                <span className="small muted" style={{ display: 'block', marginBottom: 4 }}>Quantity</span>
                <div className="stepper">
                  <button type="button" aria-label="Less" onClick={() => { const v = Math.max(1, (Number(qty) || 1) - 1); setQty(v); save({ qty: v }); }}>−</button>
                  <input aria-label="Quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onBlur={() => save({ qty: num(qty) || 1 })} />
                  <button type="button" aria-label="More" onClick={() => { const v = (Number(qty) || 1) + 1; setQty(v); save({ qty: v }); }}>+</button>
                </div>
              </div>
              <label className="field"><span>Unit</span>
                <input className="input" defaultValue={item.unit || ''} onBlur={(e) => save({ unit: e.target.value.trim() })} />
              </label>
            </div>
            {/* Keep category names at full width on phones. */}
            <div className="grid2">
              <label className="field"><span>Where to buy</span>
                <input className="input" list="stores" defaultValue={item.store || ''} onBlur={(e) => save({ store: e.target.value.trim() })} />
                <datalist id="stores">{stores.map((s) => <option key={s} value={s} />)}</datalist>
              </label>
              <label className="field"><span>Last price paid (each)</span>
                <input className="input" inputMode="decimal" defaultValue={item.lastPrice ?? ''} placeholder="0.00" onBlur={(e) => save({ lastPrice: num(e.target.value) })} />
              </label>
            </div>
            <label className="field"><span>Type</span>
              <select className="input" value={item.category || 'Other'} onChange={(e) => save({ category: e.target.value, categoryByHand: true })}>
                {[...new Set([...cats, item.category || 'Other'])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="field"><span>Priority (optional)</span>
              <select className="input" value={itemPriority(item)} onChange={(e) => save(priorityPatch(e.target.value)).catch((err) => showToast(err.message || 'Could not update priority.'))}>
                {PRIORITY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <span className="tiny muted">Urgent: get first. Low Priority or no priority: get whenever.</span>
            </label>

            {(['needed', 'requested', 'snoozed'].includes(item.status)) && (
              <details className="card snooze-card" style={{ background: '#fff' }} open={item.status === 'snoozed' && (item.snoozeUntil || 0) > Date.now()}>
                <summary><h3 style={{ display: 'inline' }}>Snooze</h3> <span className="small muted">take it off the list for a while</span></summary>
                <div style={{ marginTop: 10 }}>
                  <SnoozePicker current={item.status === 'snoozed' && (item.snoozeUntil || 0) > Date.now() ? item.snoozeUntil : null}
                    onPick={async (until) => {
                      const undo = await snoozeUntil(ctx, item, until);
                      showToast(`Snoozed ${item.name} until ${new Date(until).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`, undo);
                      onClose();
                    }} />
                </div>
              </details>
            )}

            <div className="card" style={{ background: '#fff' }}>
              <h3 style={{ marginBottom: 6 }}>When will we need it?</h3>
              <p className="small" style={{ marginBottom: 10 }}>{predLine}</p>
              <div className="seg seg-fill" role="group" aria-label="Prediction mode">
                <button type="button" aria-pressed={cadence.mode === 'auto'} onClick={() => save({ cadence: { mode: 'auto' } })}>Learn it</button>
                <button type="button" aria-pressed={cadence.mode === 'manual'} onClick={() => save({ cadence: { mode: 'manual', days } })}>Set schedule</button>
                <button type="button" aria-pressed={cadence.mode === 'off'} onClick={() => save({ cadence: { mode: 'off' } })}>Off</button>
              </div>
              {cadence.mode === 'manual' && (
                <label className="row small" style={{ marginTop: 10 }}>
                  Every
                  <input type="range" min="1" max="120" step="1" value={days} onChange={(e) => setDays(Number(e.target.value))}
                    onPointerUp={() => save({ cadence: { mode: 'manual', days } })} onKeyUp={() => save({ cadence: { mode: 'manual', days } })} onBlur={() => save({ cadence: { mode: 'manual', days } })}
                    className="grow" aria-label="Days between purchases" />
                  <strong style={{ minWidth: 64 }}>{days} days</strong>
                </label>
              )}
            </div>

            <div className="card" style={{ background: '#fff' }}>
              <h3 style={{ marginBottom: 8 }}>Log a purchase</h3>
              <div className="grid2">
                <label className="field"><span>Date bought</span><input type="date" className="input" value={logDate} max={toInputDate()} onChange={(e) => setLogDate(e.target.value)} /></label>
                <label className="field"><span>Price each</span><input className="input" inputMode="decimal" value={logPrice} onChange={(e) => setLogPrice(e.target.value)} placeholder="0.00" /></label>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <button type="button" className="btn primary grow" onClick={logPurchase}>Mark bought</button>
                {!isOnList(item) && <button type="button" className="btn" onClick={async () => { const u = await putOnList(ctx, item); showToast(`Added ${item.name}`, u); onClose(); }}>Add to list</button>}
              </div>
            </div>
          </>
        ) : (
          <p className="muted">{[fmtQty(item.qty, item.unit), item.store, item.category].filter(Boolean).join(' · ')}</p>
        )}

        {history.length > 0 && (
          <div>
            <h3 style={{ marginBottom: 4 }}>Purchase history</h3>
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
          </div>
        )}

        <label className="field item-note-field"><span>Note</span>
          {editor ? <textarea className="input" key={item.id} defaultValue={item.note || ''} placeholder="Brand, size, color, or anything else to remember"
            onChange={(e) => {
              pendingNote.current = e.target.value.trim();
              clearTimeout(noteTimer.current);
              noteTimer.current = setTimeout(flushNote, 600);
            }} onBlur={flushNote} />
            : <p className="small">{item.note || 'No note yet.'}</p>}
        </label>

        {editor && (
          <button type="button" className="btn danger block" onClick={remove}>{confirmDelete ? 'Tap again to delete this item' : 'Delete item'}</button>
        )}
      </div>
    </Sheet>
  );
}
