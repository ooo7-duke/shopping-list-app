import { shoppingTrips, sortShoppingItems, tripKey, tripName } from '../lib/shoppingLists.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import QuickAdd from './QuickAdd.jsx';
import SwipeRow from './SwipeRow.jsx';
import ItemRow from './ItemRow.jsx';
import ItemSheet from './ItemSheet.jsx';
import TripsView from './TripsView.jsx';
import { ReceiptDetail } from './ReceiptsView.jsx';
import FitText from './FitText.jsx';
import { isOnList, isRecentlyBought, takeBackOps, markBought, snoozeUntil, takeOffList, putOnList, estimate, deleteShoppingTrip, deleteReceipt } from '../data/actions.js';
import Sheet from './Sheet.jsx';
import SnoozePicker from './SnoozePicker.jsx';
import HeadsUpSheet from './HeadsUpSheet.jsx';
import { lastPurchaseMap, lastBuy } from '../lib/history.js';
import { describePrediction, DAY } from '../lib/predict.js';
import { can, DEMO_MODE } from '../lib/config.js';
import { classifyNames } from '../lib/classify.js';
import { fmtMoney, fmtDate } from '../lib/format.js';
import { saveErrorMessage } from '../lib/errors.js';
import { TrashIcon, MoreIcon, SendIcon } from './Icons.jsx';
import { usePick, PickHeader, PickBar, ConfirmDelete, plural } from './Pick.jsx';
import { sharedThemes } from '../lib/themes.js';
import { guessCategory, HOUSEHOLD_CATEGORIES } from '../lib/categories.js';
import { URGENT_GROUP, priorityGroup, itemPriority } from '../lib/priority.js';

const GROUP_KEY = 'sla-group-by';
const FILTER_KEY = 'sla-type-filter';
const FOLD_KEY = 'sla-folded-groups'; // sessionStorage: groups open again when the app is reopened
const LOW_LIMIT = 6; // chips shown before "Show all"
const SORT_PASS = 3; // 2: Electronics became its own type, and Other became a last resort. 3: frozen items move to Frozen

export default function ListView({ integratedStores = true }) {
  const { ctx, items, purchases, receipts = [], predictions, role, account, showToast, backend } = useApp();
  const [headsUp, setHeadsUp] = useState(false);
  const [groupBy, setGroupBy] = useState(() => localStorage.getItem(GROUP_KEY) || 'category');
  const [sortOrder, setSortOrder] = useState(() => localStorage.getItem('sla-list-sort') || 'newest');
  const [tripSelection, setTripSelection] = useState(null);
  const [tripDeleteOpen, setTripDeleteOpen] = useState(false);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [newTrip, setNewTrip] = useState(false);
  const [tripInput, setTripInput] = useState('');
  const shoppingTrip = tripSelection?.accountId === account?.id ? tripSelection.name : '';
  const tripOptions = shoppingTrips(items);
  if (shoppingTrip && !tripOptions.some((name) => tripKey(name) === tripKey(shoppingTrip))) tripOptions.push(shoppingTrip);
  const listItems = useMemo(() => items.filter((item) => tripKey(item.shoppingTrip) === tripKey(shoppingTrip)), [items, shoppingTrip]);
  const grouped = sortOrder === 'grouped';
  const selectTrip = (name) => {
    setTripSelection({ accountId: account?.id, name });
    setNewTrip(false);
    setTripInput('');
  };
  const [openId, setOpenId] = useState(null);
  const latest = useMemo(() => lastPurchaseMap(purchases), [purchases]);
  const open = setOpenId;
  const [showSnoozed, setShowSnoozed] = useState(false);
  // Items stuck in "Other" get sorted: keywords first, then the AI for the rest. SORT_PASS goes up
  // when the types or the sorting get better, so items sorted before get one more try. Household
  // items that are really electronics move to Electronics. A type picked by hand is never changed.
  const sortedRef = useRef(new Set());
  useEffect(() => {
    if (!can(role, 'edit') || !backend?.commit) return undefined;
    const cats = account?.categories || HOUSEHOLD_CATEGORIES;
    const stale = (it) => !it.categoryByHand && (it.sortPass || 0) < SORT_PASS && !sortedRef.current.has(it.id);
    const misplaced = (it) => {
      const g = guessCategory(`${it.name} ${it.note || ''}`, cats);
      return (cats.includes('Electronics') && it.category === 'Household' && g === 'Electronics')
        || (g === 'Frozen' && it.category !== 'Frozen');
    };
    const todo = items.filter((it) => stale(it) && (!it.category || it.category === 'Other' || misplaced(it))).slice(0, 60);
    if (!todo.length) return undefined;
    const t = setTimeout(async () => {
      todo.forEach((it) => sortedRef.current.add(it.id));
      const ops = [];
      const ask = [];
      for (const it of todo) {
        const g = guessCategory(`${it.name} ${it.note || ''}`, cats);
        if (g !== 'Other') ops.push({ type: 'update', coll: 'items', id: it.id, data: { category: g, sortPass: SORT_PASS } });
        else ask.push(it);
      }
      if (ask.length && !DEMO_MODE && backend.getApp) {
        try {
          const found = await classifyNames(ask.map((it) => it.name), cats, backend.getApp());
          for (const it of ask) ops.push({ type: 'update', coll: 'items', id: it.id, data: { category: found.get(it.name) || 'Other', aiSortedAt: Date.now(), sortPass: SORT_PASS } });
        } catch (e) {
          console.warn('Sorting by AI failed; will try again next time', e);
        }
      }
      if (ops.length) await backend.commit(ctx.accountId, ops).catch((e) => console.warn('Saving sorted types failed', e));
    }, 1200);
    return () => clearTimeout(t);
  }, [items, role, backend, account, ctx.accountId]);
  const [showAllLow, setShowAllLow] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const editor = can(role, 'edit');
  const now = Date.now();
  const lookahead = account?.settings?.lookaheadDays ?? 10;

  const onList = listItems.filter((it) => isOnList(it, now) && it.status !== 'ordered');
  const ordered = listItems.filter((it) => it.status === 'ordered');
  const snoozed = listItems.filter((it) => it.status === 'snoozed' && (it.snoozeUntil || 0) > now);
  const recent = listItems.filter((it) => isRecentlyBought(it, now)).sort((a, b) => b.lastPurchasedAt - a.lastPurchasedAt);

  const suggestions = useMemo(() => listItems
    .filter((it) => !isOnList(it, now) && it.status !== 'snoozed')
    .map((it) => ({ it, p: predictions[it.id] }))
    .filter(({ p }) => p && (p.basis === 'history' || p.basis === 'manual') && p.daysLeft <= lookahead)
    .sort((a, b) => a.p.daysLeft - b.p.daysLeft), [listItems, predictions, lookahead, now]);

  // Each item's type: a shared occasion (two Christmas items, say) first, then its type.
  // Items still marked Other get a fresh guess from their name.
  const typeInfo = useMemo(() => {
    const themed = sharedThemes(onList);
    const cats = account?.categories || HOUSEHOLD_CATEGORIES;
    const map = new Map();
    for (const it of onList) {
      map.set(it.id, themed.get(it.id) || (it.category && it.category !== 'Other' ? it.category : guessCategory(it.name, cats) || 'Other'));
    }
    return { map, themes: new Set(themed.values()) };
  }, [onList, account]);
  const rank = (k) => (typeInfo.themes.has(k) ? 0 : k === 'Anywhere' || k === 'Other' ? 2 : 1);
  // Types follow the list's own order, which for households is the way you walk a store.
  const catOrder = account?.categories || HOUSEHOLD_CATEGORIES;
  const pos = (k) => { const i = catOrder.indexOf(k); return i < 0 ? 999 : i; };
  const byRank = (a, b) => rank(a) - rank(b) || pos(a) - pos(b) || a.localeCompare(b);

  // Type filter: tap one or more types to show only those. None picked shows everything.
  const [typeFilter, setTypeFilter] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(FILTER_KEY) || '[]')); } catch { return new Set(); }
  });
  const typeCounts = useMemo(() => {
    const c = new Map();
    for (const t of typeInfo.map.values()) c.set(t, (c.get(t) || 0) + 1);
    return [...c.entries()].sort((a, b) => byRank(a[0], b[0]));
  }, [typeInfo]);
  const activeFilter = new Set([...(grouped ? typeFilter : [])].filter((t) => typeInfo.map.size && typeCounts.some(([k]) => k === t)));
  const saveFilter = (next) => {
    setTypeFilter(next);
    try { localStorage.setItem(FILTER_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const toggleType = (t) => {
    const next = new Set(activeFilter);
    if (next.has(t)) next.delete(t); else next.add(t);
    saveFilter(next);
  };
  const [folded, setFolded] = useState(() => {
    try { return new Set(JSON.parse(sessionStorage.getItem(FOLD_KEY) || '[]')); } catch { return new Set(); }
  });
  const foldId = (name) => `${groupBy}:${name}`;
  const saveFolded = (next) => {
    setFolded(next);
    try { sessionStorage.setItem(FOLD_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const toggleFold = (name) => {
    const next = new Set(folded);
    const id = foldId(name);
    if (next.has(id)) next.delete(id); else next.add(id);
    saveFolded(next);
  };
  const shown = activeFilter.size ? onList.filter((it) => activeFilter.has(typeInfo.map.get(it.id))) : onList;

  const groupKey = (it) => priorityGroup(it, groupBy === 'store' ? it.store || 'Anywhere' : typeInfo.map.get(it.id) || 'Other');
  // Tapping "already on the list" under the add box brings that item into view: its type filter and
  // folded group are opened, then the row is scrolled to the middle of the screen and lit up briefly.
  const [jump, setJump] = useState(null);
  const jumpTo = (it) => {
    if (it.status !== 'ordered') {
      if (activeFilter.size && !activeFilter.has(typeInfo.map.get(it.id))) saveFilter(new Set());
      const id = foldId(groupKey(it));
      if (folded.has(id)) { const next = new Set(folded); next.delete(id); saveFolded(next); }
    }
    setJump({ id: it.id, at: Date.now() });
  };
  useEffect(() => {
    if (!jump) return undefined;
    let timer;
    const frame = requestAnimationFrame(() => {
      const el = document.querySelector(`.item[data-item-id="${CSS.escape(jump.id)}"]`);
      if (!el) return;
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      el.classList.remove('jump-hl');
      void el.offsetWidth; // restart the glow if the same row is tapped twice
      el.classList.add('jump-hl');
      timer = setTimeout(() => el.classList.remove('jump-hl'), 2400);
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [jump]);

  const groups = useMemo(() => {
    if (!grouped) return shown.length ? [['Items', sortShoppingItems(shown, sortOrder)]] : [];
    const m = new Map();
    const key = groupKey;
    for (const it of shown) {
      const k = key(it);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(it);
    }
    for (const list of m.values()) list.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || a.name.localeCompare(b.name));
    return [...m.entries()].sort((a, b) => a[0] === URGENT_GROUP ? -1 : b[0] === URGENT_GROUP ? 1 : byRank(a[0], b[0]));
  }, [shown, groupBy, typeInfo, grouped, sortOrder]);

  function changeSort(order) {
    setSortOrder(order);
    localStorage.setItem('sla-list-sort', order);
  }
  const setGroup = (g) => { setGroupBy(g); localStorage.setItem(GROUP_KEY, g); changeSort('grouped'); };

  async function bought(it) {
    const { undo } = await markBought(ctx, it);
    showToast(`Got ${it.name}`, undo);
  }
  async function unbuy(it) {
    // Undo a check-off from the last day: remove that purchase and put the item back.
    await backend.commit(ctx.accountId, takeBackOps(it, purchases, 'list', Date.now()).ops);
    showToast(`${it.name} is back on the list`);
  }
  // Press and hold a row to start picking rows, on the list, Got it today and Snoozed alike.
  // Delete keeps each section's meaning: off the list (nothing logged as bought) for the list and
  // Snoozed; for Got it today it erases those purchases and the items stay off the list.
  const listPick = usePick(editor ? shown.filter((it) => it.status !== 'ordered').map((it) => it.id) : []);
  const gotPick = usePick(recent.map((it) => it.id));
  const snzPick = usePick(snoozed.map((it) => it.id));
  const picks = [listPick, gotPick, snzPick];
  const startIn = (pk, id) => { picks.forEach((o) => o !== pk && o.on && o.stop()); pk.start(id); };
  const [delAsk, setDelAsk] = useState(null); // 'list' | 'got' | 'snz'
  const askRows = delAsk === 'got' ? recent.filter((it) => gotPick.has(it.id))
    : delAsk === 'snz' ? snoozed.filter((it) => snzPick.has(it.id))
      : delAsk === 'list' ? shown.filter((it) => listPick.has(it.id)) : [];
  async function deletePicked() {
    const which = delAsk;
    const list = askRows;
    setDelAsk(null);
    if (!list.length) return;
    const at = Date.now();
    const ops = [];
    const back = [];
    if (which === 'got') {
      for (const it of list) {
        const r = takeBackOps(it, purchases, 'gone', at);
        ops.push(...r.ops);
        back.push(...r.back);
      }
    } else {
      for (const it of list) {
        ops.push({ type: 'update', coll: 'items', id: it.id, data: { status: 'stocked', removedAt: at, snoozeUntil: null } });
        back.push({ type: 'update', coll: 'items', id: it.id, data: { status: it.status, snoozeUntil: it.snoozeUntil ?? null, removedAt: it.removedAt ?? null } });
      }
    }
    try {
      await backend.commit(ctx.accountId, ops);
      (which === 'got' ? gotPick : which === 'snz' ? snzPick : listPick).stop();
      const msg = which === 'got' ? `Deleted ${plural(list.length, 'purchase')} from history` : `Deleted ${plural(list.length, 'item')} from the ${which === 'snz' ? 'snoozed list' : 'list'}`;
      showToast(msg, () => backend.commit(ctx.accountId, back), 12000);
    } catch (e) {
      showToast(saveErrorMessage(e, 'delete those'));
    }
  }
  const act = (fn, msg) => async (it) => { const undo = await fn(ctx, it); showToast(msg(it), undo); };
  // Snoozing asks how long: the clock button, a swipe left and the S key all open the choices.
  const [snoozeFor, setSnoozeFor] = useState(null);
  const doSnooze = (it) => setSnoozeFor(it);
  async function pickSnooze(until, label) {
    const it = snoozeFor;
    setSnoozeFor(null);
    const undo = await snoozeUntil(ctx, it, until);
    const back = new Date(until).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    showToast(`Snoozed ${it.name} ${label.startsWith('until') ? '' : `for ${label} `}until ${back}`, undo);
  }
  const doRemove = act(takeOffList, (it) => `Deleted ${it.name} from the list`);
  // Clear all purges the list: every shown item comes off in one go, with Undo. Nothing is
  // logged as bought and nothing shows as crossed off; earlier purchases and prices stay.
  const [clearAsk, setClearAsk] = useState(false);
  // One overflow menu holds the list-wide actions (fold or open every group, clear the list), so the
  // screen shows items, not a row of buttons.
  const [menuOpen, setMenuOpen] = useState(false);
  const allFolded = groups.length > 0 && groups.every(([n]) => folded.has(foldId(n)));
  const hasListMenu = onList.length > 0 || (editor && !!shoppingTrip);
  async function clearAll() {
    const list = shown.filter((it) => it.status !== 'ordered');
    setClearAsk(false);
    if (!list.length) return;
    const at = Date.now();
    const ops = list.map((it) => ({ type: 'update', coll: 'items', id: it.id, data: { status: 'stocked', removedAt: at } }));
    const back = list.map((it) => ({ type: 'update', coll: 'items', id: it.id, data: { status: it.status, snoozeUntil: it.snoozeUntil ?? null, removedAt: it.removedAt ?? null } }));
    try {
      await backend.commit(ctx.accountId, ops);
      showToast(`Cleared ${list.length} item${list.length === 1 ? '' : 's'} from the list`, () => backend.commit(ctx.accountId, back), 12000);
    } catch (e) {
      showToast(saveErrorMessage(e, 'clear the list'));
    }
  }
  const doAdd = act(putOnList, (it) => `Added ${it.name}`);

  const total = estimate(shown);
  async function confirmTripDelete() {
    if (deletingTrip || !editor || !shoppingTrip) return;
    setDeletingTrip(true);
    try {
      const undo = await deleteShoppingTrip(ctx, shoppingTrip);
      picks.forEach((pick) => pick.stop());
      selectTrip('');
      setTripDeleteOpen(false);
      showToast(`Deleted ${shoppingTrip}.`, undo, 12000);
    } catch (error) {
      showToast(saveErrorMessage(error, 'delete this group'));
    } finally {
      setDeletingTrip(false);
    }
  }
  const cancelTripDelete = () => { if (!deletingTrip) setTripDeleteOpen(false); };
  const openItem = items.find((i) => i.id === openId);

  return (
    <>
      <div className="grid2">
        <label className="field"><span>Shopping list</span>
          <select className="input" value={shoppingTrip ? `trip:${tripKey(shoppingTrip)}` : ''} disabled={listPick.on}
            onChange={(e) => e.target.value === '+new' ? (setNewTrip(true), setTripInput('')) : selectTrip(tripOptions.find((name) => e.target.value === `trip:${tripKey(name)}`) || '')}>
            <option value="">Everyday list</option>
            {tripOptions.map((name) => <option key={tripKey(name)} value={`trip:${tripKey(name)}`}>{name}</option>)}
            {editor && <option value="+new">+ New trip list</option>}
          </select>
        </label>
        <label className="field"><span>Sort by</span>
          <select className="input" value={sortOrder} onChange={(e) => changeSort(e.target.value)}>
            <option value="newest">Date added (newest first)</option>
            <option value="oldest">Date added (oldest first)</option>
            <option value="az">Name (A to Z)</option>
            <option value="za">Name (Z to A)</option>
            <option value="grouped">Grouped by {groupBy === 'store' ? 'store' : 'type'}</option>
          </select>
        </label>
      </div>
      {tripDeleteOpen && shoppingTrip && (
        <Sheet title={`Delete ${shoppingTrip}?`} onClose={cancelTripDelete}>
          <p>This deletes the trip group and its items from the shared list. Past purchases stay in your history.</p>
          {ordered.length > 0 && <p className="small muted">Items with open orders move to the Everyday list.</p>}
          <div className="row" style={{ gap: 10, marginTop: 14 }}>
            <button type="button" className="btn grow" onClick={cancelTripDelete} disabled={deletingTrip}>Cancel</button>
            <button type="button" className="btn danger grow" onClick={confirmTripDelete} disabled={deletingTrip}>
              {deletingTrip ? 'Deleting…' : 'Yes, delete group'}
            </button>
          </div>
        </Sheet>
      )}
      {newTrip && <form className="row wrap" onSubmit={(e) => {
        e.preventDefault();
        const name = tripName(tripInput, items);
        if (name) selectTrip(name);
      }}>
        <label className="field grow"><span>Trip name</span><input className="input" value={tripInput} maxLength={60}
          placeholder="e.g., Cancun Trip" onChange={(e) => setTripInput(e.target.value)} required /></label>
        <button className="btn primary" type="submit" disabled={!tripInput.trim()}>Use trip list</button>
        <button className="btn" type="button" onClick={() => setNewTrip(false)}>Cancel</button>
      </form>}
      <QuickAdd key={`${account?.id}:${tripKey(shoppingTrip)}`} onJump={jumpTo} shoppingTrip={shoppingTrip} />
      {shoppingTrip && <TripReceipts name={shoppingTrip} receipts={receipts} purchases={purchases} ctx={ctx} showToast={showToast} />}

      {hasListMenu && (
        <div className="section-h list-head" style={{ marginTop: 14 }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2>{activeFilter.size ? `${shown.length} of ${onList.length} items` : `${onList.length} item${onList.length === 1 ? '' : 's'} to get`}</h2>
            {total > 0 && editor && <div className="small muted">About {fmtMoney(total)} at last prices</div>}
            {shown.some((it) => itemPriority(it) === 'urgent') && <div className="small priority-count">{shown.filter((it) => itemPriority(it) === 'urgent').length} urgent to get first</div>}
          </div>
          {onList.length > 0 && !listPick.on && (
            <button type="button" className="list-send" aria-label="Send the list by WhatsApp or text" title="Send the list" aria-haspopup="dialog" onClick={() => setHeadsUp(true)}><SendIcon /><span>Send</span></button>
          )}
          {!listPick.on && (
            <button type="button" className="icon-btn list-more" aria-label="List options" aria-haspopup="dialog" onClick={() => setMenuOpen(true)}><MoreIcon /></button>
          )}
        </div>
      )}

      {editor && shown.length > 0 && listPick.on && (
        <div className="clear-row"><PickHeader pick={listPick} /></div>
      )}

      {menuOpen && (
        <Sheet title="List options" onClose={() => { setMenuOpen(false); setFilterOpen(false); }}>
          <div className="stack" style={{ marginBottom: 12 }}>
            <div className="list-group-by">
              <div className="seg" role="group" aria-label="Group by">
                <button type="button" aria-pressed={grouped && groupBy === 'category'} onClick={() => setGroup('category')}>By type</button>
                <button type="button" aria-pressed={grouped && groupBy === 'store'} onClick={() => setGroup('store')}>By store</button>
              </div>
            </div>
            {grouped && typeCounts.length > 1 && (
              <div className="type-pick">
                <button type="button" className="type-pick-btn" aria-expanded={filterOpen} aria-controls="type-pick-list" onClick={() => setFilterOpen((o) => !o)}>
                  <span className="muted">Show:</span>
                  <span className="ellipsis">{activeFilter.size ? [...activeFilter].join(', ') : 'All types'}</span>
                  <span className={`chev${filterOpen ? ' open' : ''}`} aria-hidden="true">›</span>
                </button>
                {filterOpen && (
                  <div id="type-pick-list" className="type-pick-list" role="group" aria-label="Show only these types">
                    <label className="type-opt">
                      <input type="checkbox" checked={!activeFilter.size} onChange={() => saveFilter(new Set())} />
                      <span className="grow">All types</span>
                      <span className="muted">{onList.length}</span>
                    </label>
                    {typeCounts.map(([t, n]) => (
                      <label key={t} className="type-opt">
                        <input type="checkbox" checked={activeFilter.has(t)} onChange={() => toggleType(t)} />
                        <span className="grow">{t}</span>
                        <span className="muted">{n}</span>
                      </label>
                    ))}
                    <button type="button" className="btn primary type-done" onClick={() => { setFilterOpen(false); setMenuOpen(false); }}>Done</button>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="settings-list">
            {editor && integratedStores && !shoppingTrip && <button type="button" className="settings-row" onClick={() => {
              setMenuOpen(false);
              setFilterOpen(false);
              const runs = document.getElementById('store-runs');
              if (runs) {
                runs.open = true;
                requestAnimationFrame(() => runs.scrollIntoView({ block: 'start' }));
              }
            }}><span className="settings-label">Store runs and orders</span></button>}
            {groups.length > 2 && (allFolded
              ? <button type="button" className="settings-row" onClick={() => { saveFolded(new Set([...folded].filter((f) => !groups.some(([n]) => f === foldId(n))))); setMenuOpen(false); }}><span className="settings-label">Open all groups</span></button>
              : <button type="button" className="settings-row" onClick={() => { saveFolded(new Set([...folded, ...groups.map(([n]) => foldId(n))])); setMenuOpen(false); }}><span className="settings-label">Fold all groups</span></button>)}
            {editor && shown.length > 0 && (
              <button type="button" className="settings-row danger" onClick={() => { setMenuOpen(false); setClearAsk(true); }}>
                <span className="settings-label">{activeFilter.size || shoppingTrip ? `Clear these ${shown.length} items` : 'Clear the everyday list'}</span><TrashIcon className="settings-chev" width="20" height="20" />
              </button>
            )}
            {editor && shoppingTrip && (
              <button type="button" className="settings-row danger" aria-haspopup="dialog" onClick={() => {
                setMenuOpen(false);
                setFilterOpen(false);
                setTripDeleteOpen(true);
              }}>
                <span className="settings-label">Delete group</span><TrashIcon className="settings-chev" width="20" height="20" />
              </button>
            )}
          </div>
        </Sheet>
      )}

      {headsUp && <HeadsUpSheet items={onList} showToast={showToast} onClose={() => setHeadsUp(false)} />}

      {clearAsk && (
        <Sheet title={activeFilter.size ? `Clear these ${shown.length} items?` : 'Clear the whole list?'} onClose={() => setClearAsk(false)}>
          <p>This takes {shown.length === 1 ? 'the 1 item' : `all ${shown.length} items`}{activeFilter.size ? ' you are showing' : ''} off the list for everyone who shares it.</p>
          <p className="small muted">Nothing is logged as bought. Purchases you logged before stay, so Running low and price checks still work. You can tap Undo for a few seconds after.</p>
          <div className="row" style={{ gap: 10, marginTop: 14 }}>
            <button type="button" className="btn grow" onClick={() => setClearAsk(false)}>Cancel</button>
            <button type="button" className="btn danger grow" onClick={clearAll}>Clear {shown.length} item{shown.length === 1 ? '' : 's'}</button>
          </div>
        </Sheet>
      )}


      {onList.length === 0 && ordered.length === 0 && (
        <div className="card empty">
          <h2>Nothing to buy right now</h2>
          <p>When you notice something running low, type it above or tap the mic and say it. Separate several items with commas.</p>
        </div>
      )}


      {groups.map(([name, list]) => {
        const isUrgent = name === URGENT_GROUP;
        const heading = isUrgent ? 'Urgent' : name;
        const isFolded = grouped && folded.has(foldId(name));
        return (
        <section key={name} aria-label={heading} className={isUrgent ? 'priority-urgent-section' : undefined}>
          {grouped && <button type="button" className="section-h fold-h" aria-expanded={!isFolded} onClick={() => toggleFold(name)}>
            <h3><span className={`chev${isFolded ? '' : ' open'}`} aria-hidden="true">›</span>{heading}{isUrgent && <span className="priority-first">Get first</span>}</h3>
            <span className="small muted">{list.length}</span>
          </button>}
          {!isFolded && <div className="list">
            {list.map((it) => (
              <SwipeRow key={it.id} disabled={!editor || listPick.on} onRight={() => bought(it)} onLeft={() => doSnooze(it)} onFarLeft={() => doRemove(it)}>
                <ItemRow item={it} pred={predictions[it.id]} showStore={!grouped || isUrgent || groupBy !== 'store'} showCategory={!grouped || isUrgent || groupBy === 'store'} readOnly={!editor}
                  compact
                  selecting={listPick.on} selected={listPick.has(it.id)} onLongPress={editor && it.status !== 'ordered' ? () => startIn(listPick, it.id) : undefined}
                  onToggle={() => (listPick.on ? listPick.toggle(it.id) : bought(it))} onOpen={() => (listPick.on ? listPick.toggle(it.id) : open(it.id))}
                  onSnooze={editor ? () => doSnooze(it) : null} />
              </SwipeRow>
            ))}
          </div>}
        </section>
        );
      })}

      {editor && integratedStores && !shoppingTrip && <details className="card store-runs" id="store-runs">
        <summary>Store runs and orders</summary>
        <TripsView embedded />
      </details>}

      {editor && suggestions.length > 0 && (
        <section aria-labelledby="sug-h">
          <div className="section-h"><h2 id="sug-h">Running low soon</h2><span className="small muted">tap one to add it</span></div>
          <div className="suggest-strip">
            {(showAllLow ? suggestions : suggestions.slice(0, LOW_LIMIT)).map(({ it, p }) => (
              <button key={it.id} type="button" className={`chip${p.daysLeft < 1 ? ' gold' : ''}`} onClick={() => doAdd(it)} title={`Usually every ${Math.round(p.intervalDays)} days`}>
                + {it.name} · {describePrediction(p).toLowerCase()}
              </button>
            ))}
            {suggestions.length > LOW_LIMIT && (
              <button type="button" className="chip blue" onClick={() => setShowAllLow((v) => !v)} aria-expanded={showAllLow}>
                {showAllLow ? 'Show fewer' : `Show all ${suggestions.length}`}
              </button>
            )}
          </div>
        </section>
      )}

      <PickBar pick={listPick} label="Selected items" onDelete={() => setDelAsk('list')} />

      {ordered.length > 0 && (
        <section aria-labelledby="ord-h">
          <div className="section-h"><h2 id="ord-h">On order</h2></div>
          <div className="list">
            {ordered.map((it) => <ItemRow key={it.id} item={it} readOnly showHistory last={lastBuy(it, latest[it.id])} onOpen={() => open(it.id)} />)}
          </div>
        </section>
      )}

      {recent.length > 0 && editor && (
        <section aria-labelledby="got-h">
          <div className="section-h">
            <h2 id="got-h">Purchased today</h2>
            {gotPick.on ? <PickHeader pick={gotPick} /> : <span className="small muted">tap a check to undo · press and hold to select</span>}
          </div>
          <div className="list">
            {recent.map((it) => (
              <ItemRow
                key={it.id} item={it} done selecting={gotPick.on} selected={gotPick.has(it.id)}
                onLongPress={() => startIn(gotPick, it.id)}
                onToggle={() => (gotPick.on ? gotPick.toggle(it.id) : unbuy(it))}
                onOpen={() => (gotPick.on ? gotPick.toggle(it.id) : open(it.id))}
              />
            ))}
          </div>
          <PickBar pick={gotPick} label="Selected purchases" onDelete={() => setDelAsk('got')} />
        </section>
      )}

      {delAsk && askRows.length > 0 && (
        <ConfirmDelete
          title={delAsk === 'got' ? `Delete ${plural(askRows.length, 'purchase')}?` : `Delete ${plural(askRows.length, 'item')}?`}
          count={askRows.length} onCancel={() => setDelAsk(null)} onConfirm={deletePicked}
        >
          {delAsk === 'got' ? (
            <>
              <p>This erases today's purchase of {askRows.length === 1 ? askRows[0].name : `these ${askRows.length} items`} from your history for everyone who shares the list. {askRows.length === 1 ? 'It stays' : 'They stay'} off the list.</p>
              <p className="small muted">If one came from a receipt, that line leaves the receipt too. Earlier purchases stay. You can tap Undo for a few seconds after.</p>
            </>
          ) : (
            <>
              <p>This takes {askRows.length === 1 ? askRows[0].name : `these ${askRows.length} items`} off the {delAsk === 'snz' ? 'snoozed list' : 'list'} for everyone who shares it, as no longer needed.</p>
              <p className="small muted">Nothing is logged as bought. Purchases you logged before stay. You can tap Undo for a few seconds after.</p>
            </>
          )}
        </ConfirmDelete>
      )}

      {snoozed.length > 0 && editor && (
        <section>
          <div className="section-h">
            <button type="button" className="btn ghost" style={{ padding: 0 }} onClick={() => setShowSnoozed((s) => !s)} aria-expanded={showSnoozed}>
              Snoozed ({snoozed.length}) {showSnoozed ? '▴' : '▾'}
            </button>
            {snzPick.on && <PickHeader pick={snzPick} />}
          </div>
          {showSnoozed && (
            <div className="list">
              {snoozed.map((it) => (
                <SwipeRow key={it.id} onRight={() => doAdd(it)} rightLabel="Back on list" disabled={snzPick.on}>
                  <ItemRow item={it} selecting={snzPick.on} selected={snzPick.has(it.id)} onLongPress={() => startIn(snzPick, it.id)}
                    onToggle={() => (snzPick.on ? snzPick.toggle(it.id) : doAdd(it))} onOpen={() => (snzPick.on ? snzPick.toggle(it.id) : open(it.id))}
                    extra={<span>until {new Date(it.snoozeUntil).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>} />
                </SwipeRow>
              ))}
            </div>
          )}
          {showSnoozed && <PickBar pick={snzPick} label="Selected snoozed items" onDelete={() => setDelAsk('snz')} />}
        </section>
      )}

      {editor && onList.length > 0 && (
        <p className="tiny muted" style={{ textAlign: 'center', marginTop: 18 }}>
          Swipe right to mark purchased · swipe left to snooze · long swipe left to remove
        </p>
      )}

      {snoozeFor && (
        <Sheet title={`Snooze ${snoozeFor.name}`} onClose={() => setSnoozeFor(null)}>
          <p className="small muted" style={{ marginBottom: 10 }}>It leaves the list and comes back on the day you pick.</p>
          <SnoozePicker onPick={pickSnooze} />
        </Sheet>
      )}
      {openItem && <ItemSheet item={openItem} onClose={() => setOpenId(null)} />}
    </>
  );
}

// Receipts that count toward this trip list (such as Christmas 2026): what has been spent on it so
// far, with each receipt one tap away for its photo.
function TripReceipts({ name, receipts, purchases, ctx, showToast }) {
  const [viewing, setViewing] = useState(null);
  const mine = receipts.filter((r) => tripKey(r.shoppingTrip) === tripKey(name)).sort((a, b) => (b.date || 0) - (a.date || 0));
  if (!mine.length) return null;
  const total = mine.reduce((sum, r) => sum + (Number(r.total) || 0), 0);
  // Each receipt's lines, one item to a row with its price, the same as the receipt itself shows.
  const linesOf = (id) => purchases.filter((p) => p.receiptId === id);
  return (
    <details className="card trip-receipts" style={{ marginTop: 12 }}>
      <summary className="section-h" style={{ cursor: 'pointer' }}>
        <span className="grow" style={{ minWidth: 0 }}><strong>Spent</strong> <span className="small muted">· {mine.length} receipt{mine.length === 1 ? '' : 's'}</span></span>
        <strong>{fmtMoney(total)}</strong>
      </summary>
      {mine.map((r) => (
        <div key={r.id} className="trip-receipt" style={{ marginTop: 10 }}>
          <button type="button" className="item" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, font: 'inherit', color: 'inherit', padding: '6px 0' }} onClick={() => setViewing(r)}
            aria-label={`Open the ${r.store || 'receipt'} receipt`}>
            <div className="grow" style={{ minWidth: 0 }}>
              <FitText className="name">{r.store || 'Receipt'}</FitText>
              <div className="meta-line small muted">{fmtDate(r.date, { withYear: true })}{r.hasImage ? ' · tap for the photo' : ''}</div>
            </div>
          </button>
          {linesOf(r.id).length > 0 && (
            <table className="data receipt-lines">
              <tbody>
                {linesOf(r.id).map((p) => <tr key={p.id}><td>{p.name}</td><td className="num">{p.qty}</td><td className="num">{fmtMoney(p.total ?? (p.unitPrice != null ? p.unitPrice * (Number(p.qty) || 1) : null))}</td></tr>)}
                <tr><td><strong>Total</strong></td><td /><td className="num"><strong>{fmtMoney(r.total)}</strong></td></tr>
              </tbody>
            </table>
          )}
        </div>
      ))}
      {viewing && <ReceiptDetail receipt={viewing} onClose={() => setViewing(null)} onDelete={async () => { await deleteReceipt(ctx, viewing, purchases); setViewing(null); showToast('Receipt deleted.'); }} />}
    </details>
  );
}
