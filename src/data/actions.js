import { tripKey, tripName } from '../lib/shoppingLists.js';
import { bestMatch } from '../lib/match.js';
// Domain actions shared by every screen. Each takes a context
// { backend, accountId, user, role, items, account } so screens stay thin.
import { normalizeName } from '../lib/parse.js';
import { guessCategory, HOUSEHOLD_CATEGORIES } from '../lib/categories.js';
import { DAY } from '../lib/predict.js';
import { toInputDate } from '../lib/format.js';
import { fetchQuotes, hasPriceProvider, mergeQuotes } from '../lib/prices.js';
import { paidWithId } from '../lib/expenses.js';
import { priorityForEntry, priorityPatch, itemPriority } from '../lib/priority.js';
import { guessStoreType, rememberStoreKinds, storeLabel } from '../lib/tripPlan.js';
import { canonicalStoreName, storeKey } from '../lib/storePreferences.js';
import { retailerFor, retailerOrderKey, historyIdentity, validateHistoryOrder, duplicateHistoryOrder, MAX_HISTORY_BATCH } from '../lib/retailerHistory.js';
import { emailReceiptIdentity, validManualEmailReceipt } from '../lib/manualEmailReceipt.js';
import { receiptCaptureIdentity, isProtectedCapture, assertCaptureTransactionSize, captureAmounts } from '../lib/receiptCapture.js';
import { isRefundReceipt, refundLedgerId, prepareLinkedRefund } from '../lib/linkedRefunds.js';

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export async function rememberNamedStores(ctx, values) {
  const account = ctx.account;
  if (!account?.id) return;
  const stores = account.settings?.stores || [];
  const preferences=account.settings?.storePreferences||{};
  const known=new Set(stores.map(s=>storeKey(canonicalStoreName(storeLabel(s),preferences))));
  const hidden=new Set((preferences.hidden||[]).map(n=>storeKey(canonicalStoreName(n,preferences))));
  const names=[];
  for(const raw of values||[]){
    const name=canonicalStoreName(String(raw||''),preferences);
    const key=storeKey(name);
    if(!key||name.length>120||known.has(key)||hidden.has(key))continue;
    known.add(key);names.push(name);
  }
  if (!names.length) return;
  const added = names.map((name) => ({ id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name, type: guessStoreType(name), place: '', miles: null }));
  await ctx.backend.updateAccount(account.id, {
    'settings.stores': [...stores, ...added],
    'settings.storeKinds': rememberStoreKinds(account.settings?.storeKinds || [], added),
  });
}
export const rememberNamedStore = (ctx, value) => rememberNamedStores(ctx, [value]);

export async function saveMealPlan(ctx, plan) {
  await ctx.backend.updateAccount(ctx.account.id, { 'settings.mealPlan': plan });
}

export async function saveCustomMeal(ctx, week, slot, meal) {
  const field = slot.startsWith('d') ? 'customDinners' : 'schoolLunches';
  const value = meal ? { name: meal.name.trim().slice(0, 80), note: (meal.note || '').trim().slice(0, 240) } : null;
  if (value && !value.name) throw new Error('Enter a meal name.');
  await ctx.backend.updateAccount(ctx.account.id, { [`settings.${field}.${week}.${slot}`]: value });
}

export async function deleteShoppingTrip(ctx, name) {
  const key = tripKey(name);
  if (!key) throw new Error('Choose a trip group first.');
  const { backend, accountId, items } = ctx;
  const ops = [];
  const undoOps = [];
  for (const { id, ...item } of items) {
    if (tripKey(item.shoppingTrip) !== key) continue;
    if (item.status === 'ordered') {
      ops.push({ type: 'update', coll: 'items', id, data: { shoppingTrip: '' } });
      undoOps.push({ type: 'update', coll: 'items', id, data: { shoppingTrip: item.shoppingTrip } });
    } else {
      ops.push({ type: 'remove', coll: 'items', id });
      undoOps.push({ type: 'set', coll: 'items', id, data: clean(item) });
    }
  }
  if (ops.length) await backend.commit(accountId, ops);
  return () => undoOps.length ? backend.commit(accountId, undoOps) : undefined;
}

export function findItem(items, name) {
  const key = normalizeName(name);
  return items.find((it) => normalizeName(it.name) === key);
}

export function isOnList(it, now = Date.now()) {
  // 'requested' is a status from before the approval step was removed; treat it as needed.
  if (it.status === 'needed' || it.status === 'requested' || it.status === 'ordered') return true;
  return it.status === 'snoozed' && (it.snoozeUntil || 0) <= now;
}

// The header and selected list must use the same item set and time snapshot.
export function shoppingListState(items, shoppingTrip = '', now = Date.now()) {
  const listItems = items.filter((item) => tripKey(item.shoppingTrip) === tripKey(shoppingTrip));
  return { listItems, onList: listItems.filter((item) => isOnList(item, now) && item.status !== 'ordered') };
}

export async function addEntries(ctx, entries) {
  const { backend, accountId, user, items, account } = ctx;
  const cats = account?.categories || HOUSEHOLD_CATEGORIES;
  // Everyone with access to the list is trusted to add to it directly.
  const status = 'needed';
  const ops = [];
  const undoOps = [];
  const added = [];
  for (const e of entries) {
    const shoppingTrip = tripName(e.shoppingTrip, items);
    const existing = findItem(items.filter((item) => tripKey(item.shoppingTrip) === tripKey(shoppingTrip)), e.name);
    const tags = e.recipeTag
      ? [...(existing?.recipeTags || []).filter((t) => t.id !== e.recipeTag.id), e.recipeTag].slice(-12)
      : existing?.recipeTags || [];
    const taggedAlready = !!e.recipeTag && !!existing?.recipeTags?.some((t) => t.id === e.recipeTag.id);
    const shared = e.sharedWithRecipe;
    const alreadyCounted = shared && existing?.recipeTags?.some((tag) => tag.id === shared.id) ? shared.qty : 0;
    const recipeQty = e.recipeTag && existing && isOnList(existing) && !taggedAlready && (existing.unit || '') === (e.unit || '')
      ? (Number(existing.qty) || 0) + Math.max(0, (Number(e.qty) || 1) - alreadyCounted) : null;
    const priority = priorityForEntry(e, existing, existing && isOnList(existing));
    const priorityData = priorityPatch(priority);
    if (existing) undoOps.push({ type: 'update', coll: 'items', id: existing.id, data: clean({ status: existing.status, addedAt: existing.addedAt ?? null, qty: existing.qty ?? 1, store: existing.store ?? '', recipeTags: existing.recipeTags || [], priority: existing.priority ?? null, urgent: !!existing.urgent, needBy: existing.needBy ?? null, ...(e.photo ? { photo: existing.photo ?? null } : {}) }) });
    const category = e.category ? matchCategory(e.category, cats) : undefined;
    if (existing) {
      ops.push({
        type: 'update', coll: 'items', id: existing.id,
        data: clean({
          status, qty: taggedAlready ? existing.qty : (recipeQty ?? e.qty ?? existing.qty ?? 1), unit: e.unit || existing.unit || '',
          store: e.recipeTag ? existing.store || e.store || '' : e.store || existing.store || '', category: category || existing.category,
          ...(e.recipeTag ? { recipeTags: tags } : {}),
          ...priorityData, addedAt: Date.now(), addedBy: user.uid, addedByName: user.name,
          ...(e.price != null ? { lastPrice: e.price } : {}),
          ...(e.photo ? { photo: e.photo, photoAt: Date.now() } : {}),
        }),
      });
      added.push({ ...existing, status, ...priorityData });
    } else {
      const id = backend.newId(accountId, 'items');
      const data = {
        name: e.name, qty: e.qty || 1, unit: e.unit || '', store: e.store || '',
        ...(shoppingTrip ? { shoppingTrip } : {}),
        ...(e.recipeTag ? { recipeTags: tags } : {}),
        category: category || guessCategory(e.name, cats), status, ...priorityData, lastPrice: e.price ?? null, cadence: { mode: 'auto' },
        addedAt: Date.now(), addedBy: user.uid, addedByName: user.name,
        ...(e.photo ? { photo: e.photo, photoAt: Date.now() } : {}),
      };
      ops.push({ type: 'set', coll: 'items', id, data });
      undoOps.push({ type: 'remove', coll: 'items', id });
      added.push({ id, ...data });
    }
  }
  await backend.commit(accountId, ops);
  return { added, undo: () => backend.commit(accountId, undoOps) };
}

function matchCategory(text, cats) {
  const t = text.toLowerCase();
  return cats.find((c) => c.toLowerCase() === t) || cats.find((c) => c.toLowerCase().includes(t)) || guessCategory(text, cats);
}

export async function markBought(ctx, item, opts = {}) {
  const { backend, accountId, user } = ctx;
  const at = opts.date || Date.now();
  const qty = Number(opts.qty ?? item.qty) || 1;
  const unitPrice = opts.price ?? item.lastPrice ?? null;
  const pid = backend.newId(accountId, 'purchases');
  const purchase = clean({
    itemId: item.id, name: item.name, category: item.category || 'Other', store: opts.store || item.store || '',
    qty, unit: item.unit || '', unitPrice, total: unitPrice != null ? Math.round(unitPrice * qty * 100) / 100 : null,
    purchasedAt: at, purchasedBy: user.uid, purchasedByName: user.name, source: opts.source || 'check',
    batchId: item.batchId || null, receiptId: opts.receiptId || null, priorityBeforePurchase: itemPriority(item), needByBeforePurchase: item.needBy ?? null,
  });
  const ops = [
    { type: 'set', coll: 'purchases', id: pid, data: purchase },
    {
      type: 'update', coll: 'items', id: item.id,
      data: clean({ status: 'stocked', lastPurchasedAt: at, lastQty: qty, lastStore: purchase.store, priority: null, urgent: false, needBy: null, batchId: null, snoozeUntil: null, ...(unitPrice != null ? { lastPrice: unitPrice } : {}) }),
    },
  ];
  await backend.commit(accountId, ops);
  return { purchaseId: pid, undo: () => backend.commit(accountId, [
    { type: 'remove', coll: 'purchases', id: pid },
    { type: 'update', coll: 'items', id: item.id, data: clean({ status: item.status, lastPurchasedAt: item.lastPurchasedAt ?? null, lastPrice: item.lastPrice ?? null, lastQty: item.lastQty ?? null, lastStore: item.lastStore ?? null, batchId: item.batchId ?? null, priority: item.priority ?? null, urgent: !!item.urgent, needBy: item.needBy ?? null }) },
  ]) };
}

// Got it today: take back the last day's purchases of one item. mode 'list' puts it back on the
// list, the same as tapping its check (only the newest purchase goes). mode 'gone' erases every
// purchase from the last day and keeps the item off the list. Returns { ops, back }; back undoes it.
export function takeBackOps(item, purchases, mode, now = Date.now()) {
  const hist = purchases.filter((p) => p.itemId === item.id).sort((a, b) => b.purchasedAt - a.purchasedAt);
  const today = hist.filter((p) => now - p.purchasedAt < DAY);
  const drop = mode === 'gone' ? today : today.slice(0, 1);
  const prev = hist.find((p) => !drop.includes(p));
  const data = mode === 'gone'
    ? clean({
      status: 'stocked', removedAt: now, lastPurchasedAt: prev?.purchasedAt ?? null,
      ...(prev ? { lastQty: prev.qty ?? null, lastStore: prev.store ?? null } : {}),
      ...(prev?.unitPrice != null ? { lastPrice: prev.unitPrice } : {}),
    })
    : { status: 'needed', lastPurchasedAt: prev?.purchasedAt ?? null,
      ...(drop[0]?.priorityBeforePurchase != null ? { ...priorityPatch(drop[0].priorityBeforePurchase), needBy: drop[0].needByBeforePurchase ?? null } : {}) };
  const ops = [{ type: 'update', coll: 'items', id: item.id, data }];
  for (const p of drop) ops.push({ type: 'remove', coll: 'purchases', id: p.id });
  const was = Object.fromEntries(Object.keys(data).map((k) => [k, item[k] ?? null]));
  const back = [{ type: 'update', coll: 'items', id: item.id, data: was }];
  for (const { id, ...rest } of drop) back.push({ type: 'set', coll: 'purchases', id, data: clean(rest) });
  return { ops, back };
}

export async function setStatus(ctx, item, status, extra = {}) {
  const prev = { status: item.status, snoozeUntil: item.snoozeUntil ?? null };
  await ctx.backend.update(ctx.accountId, 'items', item.id, { status, ...extra });
  return () => ctx.backend.update(ctx.accountId, 'items', item.id, prev);
}

export const snooze = (ctx, item, days = 7) => setStatus(ctx, item, 'snoozed', { snoozeUntil: Date.now() + days * DAY });
// How long an item can be snoozed for. A month is a calendar month, so Nov 27 comes back Dec 27.
export const SNOOZE_CHOICES = [
  { label: '1 day', days: 1 }, { label: '3 days', days: 3 }, { label: '1 week', days: 7 },
  { label: '2 weeks', days: 14 }, { label: '1 month', months: 1 },
];
export function snoozeEnd(choice, now = Date.now()) {
  if (!choice.months) return now + choice.days * DAY;
  const d = new Date(now);
  const want = d.getMonth() + choice.months;
  d.setMonth(want);
  if (d.getMonth() !== ((want % 12) + 12) % 12) d.setDate(0); // Jan 31 + 1 month is Feb 28, not Mar 3
  return d.getTime();
}
export const snoozeUntil = (ctx, item, until) => setStatus(ctx, item, 'snoozed', { snoozeUntil: until });
// Taking an item off the list (Remove from list, Clear all) logs nothing as bought. removedAt keeps
// an item that was bought earlier, then put back on the list, out of the crossed-off "bought" rows.
export const takeOffList = (ctx, item) => setStatus(ctx, item, 'stocked', { removedAt: Date.now() });
// Crossed off in the last day: only a real purchase counts, never a removal after it.
export const isRecentlyBought = (it, now = Date.now()) => it.status === 'stocked' && !!it.lastPurchasedAt
  && now - it.lastPurchasedAt < DAY && !((it.removedAt || 0) >= it.lastPurchasedAt);
export const putOnList = (ctx, item) => setStatus(ctx, item, 'needed', { addedAt: Date.now(), addedBy: ctx.user.uid, addedByName: ctx.user.name });

// Record a price someone saw at a store (after tapping Check price). Undo restores the old one.
// A price check happens only when someone taps the button. The server enforces the
// household's monthly lookup limit; prior checks of this item do not block a new one.
export async function refreshPrices(ctx, item) {
  if (!hasPriceProvider()) return { found: 0 };
  const quotes = await fetchQuotes(item, { forceFresh: !!item.pricesCheckedAt });
  const latest = (ctx.items || []).find((i) => i.id === item.id) || item;
  await ctx.backend.update(ctx.accountId, 'items', item.id, { seenPrices: mergeQuotes(latest.seenPrices, quotes), pricesCheckedAt: Date.now() });
  return { found: quotes.length };
}

export async function setSeenPrice(ctx, item, storeId, price) {
  const prev = item.seenPrices?.[storeId] ?? null;
  const next = price == null || price === '' || Number.isNaN(Number(price)) ? null
    : { price: Math.round(Number(price) * 100) / 100, at: Date.now(), by: ctx.user.name || '' };
  const write = (val) => {
    const all = { ...(item.seenPrices || {}) };
    if (val) all[storeId] = val; else delete all[storeId];
    return ctx.backend.update(ctx.accountId, 'items', item.id, { seenPrices: all });
  };
  await write(next);
  return () => write(prev);
}

export async function markOrdered(ctx, store, items) {
  const { backend, accountId, user } = ctx;
  const bid = backend.newId(accountId, 'batches');
  const ops = [{
    type: 'set', coll: 'batches', id: bid,
    data: { name: `${store || 'Order'} order`, store: store || '', status: 'ordered', orderedAt: Date.now(), orderedBy: user.uid, orderedByName: user.name, itemIds: items.map((i) => i.id), estTotal: estimate(items) },
  }];
  for (const it of items) ops.push({ type: 'update', coll: 'items', id: it.id, data: { status: 'ordered', batchId: bid } });
  await backend.commit(accountId, ops);
  return () => cancelOrder(ctx, { id: bid }, items);
}

// Takes back an order marked by mistake: the items go back on the list and the order is removed.
export async function cancelOrder(ctx, batch, items) {
  const { backend, accountId } = ctx;
  const ops = [{ type: 'remove', coll: 'batches', id: batch.id }];
  for (const it of items) {
    const back = it.status && it.status !== 'ordered' ? it.status : 'needed';
    ops.push({ type: 'update', coll: 'items', id: it.id, data: { status: back, batchId: null } });
  }
  await backend.commit(accountId, ops);
}

export async function markArrived(ctx, batch, items, date = Date.now()) {
  const { backend, accountId, user } = ctx;
  const ops = [{ type: 'update', coll: 'batches', id: batch.id, data: { status: 'done', arrivedAt: date } }];
  for (const it of items) {
    const qty = Number(it.qty) || 1;
    const unitPrice = it.lastPrice ?? null;
    ops.push({
      type: 'set', coll: 'purchases', id: backend.newId(accountId, 'purchases'),
      data: clean({ itemId: it.id, name: it.name, category: it.category || 'Other', store: batch.store || it.store || '', qty, unit: it.unit || '', unitPrice, total: unitPrice != null ? Math.round(unitPrice * qty * 100) / 100 : null, purchasedAt: date, purchasedBy: user.uid, purchasedByName: user.name, source: 'order', batchId: batch.id }),
    });
    ops.push({ type: 'update', coll: 'items', id: it.id, data: { status: 'stocked', lastPurchasedAt: date, lastQty: qty, lastStore: batch.store || it.store || '', batchId: null, priority: null, urgent: false, needBy: null } });
  }
  await backend.commit(accountId, ops);
}

export function estimate(items) {
  return Math.round(items.reduce((s, it) => s + (Number(it.lastPrice) || 0) * (Number(it.qty) || 1), 0) * 100) / 100;
}

export function receiptCheckCandidates(purchases, date) {
  if (!date) return [];
  const day = toInputDate(date);
  return purchases.filter((p) => p.source === 'check' && !p.receiptId && p.purchasedAt && toInputDate(p.purchasedAt) === day);
}

// Saving a receipt records each line once. Only a current purchase reduces a pending quantity.
export async function saveReceipt(ctx, receipt, lines, purchases = []) {
  const { backend, accountId, user, items, account } = ctx;
  const cats = account?.categories || HOUSEHOLD_CATEGORIES;
  const date = receipt.date;
  if (!Number.isFinite(date) || date <= 0 || toInputDate(date) > toInputDate()) throw new Error('Enter the date printed on the receipt.');
  const day = toInputDate(date);
  const capturing = receipt.images !== undefined;
  const captureImages = Array.isArray(receipt.images) ? [...receipt.images] : receipt.images;
  const capture = capturing ? await receiptCaptureIdentity(captureImages, { store: receipt.store, day, orderId: receipt.orderId, orderIdVerified: receipt.orderIdVerified }) : null;
  if(receipt.manualEmail===true && (receipt.source!=='email'||!receipt.emailId||!validManualEmailReceipt(receipt,lines))) throw Error('Check the store, receipt date, total and entered item lines.');
  const emailRid=receipt.source==='email'&&receipt.emailId?await emailReceiptIdentity(receipt.emailId):null;
  const rid = capture?.id || emailRid || receipt.id || backend.newId(accountId, 'receipts');
  if(emailRid){
    const previous=backend.findReceiptByEmailId?await backend.findReceiptByEmailId(accountId,receipt.emailId):null;
    if(previous||await backend.getDocData(accountId,'receipts',emailRid))throw Error('This email receipt is already saved. Open Past receipts instead.');
  }
  // Only this exact set of stored section bytes is an idempotent retry.
  const existingCapture = async () => {
    if (!capture) return false;
    const existing = await backend.getDocData(accountId, 'receipts', rid);
    if (!existing) return false;
    if (existing.captureHash !== capture.captureHash || !Array.isArray(existing.imageIds) || existing.imageIds.length !== capture.imageIds.length || existing.imageIds.some((id, i) => id !== capture.imageIds[i])) {
      throw new Error('A different receipt is already associated with this capture. Open Past receipts before continuing.');
    }
    return true;
  };
  if (capture && await existingCapture()) return rid;
  if (capture?.orderGuardId && await backend.getDocData(accountId, 'receiptImages', capture.orderGuardId)) {
    throw new Error('This store, date and verified receipt number have already been saved. Open Past receipts instead.');
  }
  let retailGuard=null;
  const retailer=retailerFor(receipt.store), retailKey=retailerOrderKey(retailer,receipt.orderId);
  if(retailKey && (capture ? receipt.orderIdVerified===true : receipt.source==='email')){
    retailGuard=await historyIdentity({retailer,orderId:receipt.orderId,key:retailKey});
    if(await backend.getDocData(accountId,'receiptImages',retailGuard.guardId)||await backend.getDocData(accountId,'receipts',retailGuard.receiptId))throw Error('This retailer order is already saved in purchase history.');
  }
  const amounts = capture ? captureAmounts(receipt, lines) : null;
  const ops = [];
  const pending = new Map();
  const byId = new Map(items.map((item) => [item.id, item]));
  const checks = new Map(receiptCheckCandidates(purchases, date).map((purchase) => [purchase.id, purchase]));
  const linkedIds = new Set();
  let matched = 0;
  for (const line of lines) {
    if (line.skip) continue;
    const original = byId.get(line.itemId);
    const linked = line.purchaseId ? checks.get(line.purchaseId) : null;
    if (line.purchaseId && (!linked || linked.itemId !== original?.id || linkedIds.has(linked.id))) {
      throw new Error('A purchase match changed. Review the receipt and try again.');
    }
    const numericQty = Number(line.quantity);
    const qty = Number.isFinite(numericQty) && numericQty !== 0 ? numericQty : 1;
    const unitPrice = line.unitPrice != null ? Number(line.unitPrice) : line.lineTotal != null ? Math.round((Number(line.lineTotal) / qty) * 100) / 100 : null;
    let item = original;
    const store = receipt.store || linked?.store || original?.store || '';
    const purchasedAt = linked?.purchasedAt || date;

    if (item) {
      matched++;
      item = { ...original, ...pending.get(original.id) };
      const patch = {};
      if (purchasedAt >= (item.lastPurchasedAt || 0)) {
        patch.lastPurchasedAt = purchasedAt;
        patch.lastQty = qty;
        patch.lastStore = store;
        if (unitPrice != null) patch.lastPrice = unitPrice;
      }
      const canFulfill = !linked && qty > 0 && (isOnList(item) || item.status === 'snoozed')
        && (!item.addedAt || day >= toInputDate(item.addedAt));
      if (canFulfill) {
        const remaining = Number(((Number(item.qty) || 1) - qty).toFixed(6));
        if (remaining > 0) patch.qty = remaining;
        else Object.assign(patch, { status: 'stocked', batchId: null, snoozeUntil: null, removedAt: null, ...priorityPatch('') });
      }
      if (Object.keys(patch).length) pending.set(original.id, { ...pending.get(original.id), ...patch });
    } else {
      const id = backend.newId(accountId, 'items');
      const name = line.newName || line.name || line.rawText;
      item = { id, name, category: line.category && cats.includes(line.category) ? line.category : guessCategory(name, cats), store, qty: 1, unit: '', cadence: { mode: 'auto' } };
      ops.push({ type: 'set', coll: 'items', id, data: clean({ ...item, id: undefined, status: 'stocked', addedAt: Date.now(), addedBy: user.uid, addedByName: user.name, lastPrice: unitPrice, lastPurchasedAt: date, lastQty: qty, lastStore: store }) });
    }

    const purchase = clean({
      itemId: item.id, name: item.name, category: item.category || 'Other', store, qty, unit: item.unit || '',
      unitPrice, total: line.lineTotal != null ? Number(line.lineTotal) : unitPrice != null ? Math.round(unitPrice * qty * 100) / 100 : null,
      purchasedAt, purchasedBy: linked?.purchasedBy || user.uid, purchasedByName: linked?.purchasedByName || user.name,
      source: 'receipt', receiptId: rid, rawText: line.rawText || '',
      ...(capture && Array.isArray(line.sectionNumbers) ? { sectionNumbers: [...new Set(line.sectionNumbers.filter(n => Number.isInteger(n) && n >= 1 && n <= capture.imageIds.length))] } : {}),
    });
    if (linked) {
      const { id, ...before } = linked;
      linkedIds.add(id);
      ops.push({ type: 'update', coll: 'purchases', id, expected: { source: 'check', receiptId: null, itemId: item.id, purchasedAt: linked.purchasedAt, qty: linked.qty }, data: { ...purchase, checkBeforeReceipt: clean(before) } });
    } else {
      ops.push({ type: 'set', coll: 'purchases', id: backend.newId(accountId, 'purchases'), data: purchase });
    }
  }

  for (const [id, patch] of pending) {
    const item = byId.get(id);
    const expected = Object.fromEntries(['status', 'qty', 'addedAt', 'lastPurchasedAt', 'lastPrice', 'priority', 'urgent', 'needBy', 'batchId', 'snoozeUntil', 'removedAt'].map((key) => [key, item[key] ?? null]));
    ops.push({ type: 'update', coll: 'items', id, expected, data: patch });
  }

  ops.push({
    type: 'set', coll: 'receipts', id: rid, expected: null,
    data: clean({ store: receipt.store || '', date, total: receipt.total != null ? Number(receipt.total) : null, tax: receipt.tax ?? null, lineCount: lines.filter((l) => !l.skip).length, matched, uploadedBy: user.uid, uploadedByName: user.name, createdAt: Date.now(), hasImage: !!receipt.image || !!capture, qrText: receipt.qrText || null, qrUrl: receipt.qrUrl || null, source: receipt.source || null, emailId: receipt.emailId || null, orderId: receipt.orderId || null,
      ...(capture ? { captureHash: capture.captureHash, imageIds: capture.imageIds, sectionCount: capture.imageIds.length, orderIdVerified: receipt.orderIdVerified === true, total: amounts.total, tax: amounts.tax, subtotal: amounts.subtotal, discount: amounts.discount } : {}) }),
  });
  if(retailGuard)ops.push({type:'set',coll:'receiptImages',id:retailGuard.guardId,expected:null,data:{kind:'retailer-order-guard',receiptId:rid}});
  if (capture) {
    captureImages.forEach((dataUrl, i) => ops.push({ type: 'set', coll: 'receiptImages', id: capture.imageIds[i], expected: null, data: { dataUrl, receiptId: rid, sectionNumber: i + 1 } }));
    if (capture.orderGuardId) ops.push({ type: 'set', coll: 'receiptImages', id: capture.orderGuardId, expected: null, data: { kind: 'capture-order-guard', receiptId: rid, captureHash: capture.captureHash } });
    assertCaptureTransactionSize(ops);
    try {
      await backend.commit(accountId, ops);
    } catch (err) {
      // A response can be lost after the atomic commit. Read the deterministic receipt ID
      // before attempting another write, including when a simultaneous capture won the race.
      if (await existingCapture().catch(() => false)) return rid;
      if (capture.orderGuardId && await backend.getDocData(accountId, 'receiptImages', capture.orderGuardId).catch(() => null)) {
        throw new Error('This store, date and verified receipt number have already been saved. Open Past receipts instead.');
      }
      throw err;
    }
  } else {
    if (receipt.image) ops.push({ type: 'set', coll: 'receiptImages', id: rid, data: { dataUrl: receipt.image } });
    await backend.commit(accountId, ops);
  }
  return rid;
}

// Refund transactions never write to purchases or items. The purchase receipt/images stay
// untouched. A separate account-scoped revision guard serializes concurrent partial refunds.
export async function saveLinkedRefund(ctx, originalId, input) {
  const {backend,accountId,user}=ctx;
  const originalData=await backend.getDocData(accountId,'receipts',originalId);
  if(!originalData)throw Error('Original receipt was not found.');
  const original={...originalData,id:originalId};
  const capture=await receiptCaptureIdentity(input.images);
  const rid=capture.id, guardId=refundLedgerId(originalId);
  const existing=await backend.getDocData(accountId,'receipts',rid);
  if(existing){if(isRefundReceipt(existing)&&existing.originalReceiptId===originalId&&existing.captureHash===capture.captureHash)throw Error('This exact refund is already recorded. Open Past receipts to review it.');throw Error('These receipt photos are already saved under another transaction.');}
  const [purchases,ledger]=await Promise.all([backend.listReceiptLines(accountId,originalId),backend.getDocData(accountId,'receiptImages',guardId)]);
  const validated=prepareLinkedRefund(original,purchases,ledger,input);
  const previous=ledger?.refunds||[], version=(ledger?.version||0)+1;
  if(previous.length>=200)throw Error('This purchase has too many linked refunds. Review its records.');
  const refund={kind:'refund',source:'refund',originalReceiptId:originalId,originalReceiptDate:original.date,store:original.store,date:validated.date,total:-validated.totalCents/100,tax:-validated.taxCents/100,subtotal:-validated.subtotalCents/100,refundReference:validated.reference,refundLines:validated.lines.map(l=>({purchaseId:l.purchaseId,name:l.name,category:l.category,quantity:l.quantity,unit:l.unit,amount:l.amountCents/100})),lineCount:validated.lines.length,matched:0,hasImage:true,captureHash:capture.captureHash,imageIds:capture.imageIds,sectionCount:capture.imageIds.length,uploadedBy:user.uid,uploadedByName:user.name||'',uploadedAt:Date.now()};
  if(new TextEncoder().encode(JSON.stringify([...previous,{receiptId:rid,...validated}])).byteLength>800000)throw Error('This purchase has too much refund history to safely add another record.');
  const ops=[{type:'check',coll:'receipts',id:originalId,expected:{date:original.date,store:original.store,total:original.total,tax:original.tax??null,kind:original.kind??null}},{type:'set',coll:'receipts',id:rid,expected:null,data:refund},{type:'set',coll:'receiptImages',id:guardId,expected:ledger?{version:ledger.version}:null,data:{kind:'linked-refund-ledger',originalReceiptId:originalId,version,refunds:[...previous,{receiptId:rid,...validated}]}}];
  for(const l of validated.lines){if(!l.purchaseId)continue;const p=purchases.find(p=>p.id===l.purchaseId);ops.push({type:'check',coll:'purchases',id:p.id,expected:{receiptId:originalId,qty:p.qty,total:p.total}});}
  input.images.forEach((dataUrl,i)=>ops.push({type:'set',coll:'receiptImages',id:capture.imageIds[i],expected:null,data:{dataUrl,receiptId:rid,sectionNumber:i+1}}));
  assertCaptureTransactionSize(ops);
  try{await backend.commit(accountId,ops);}catch(error){const saved=await backend.getDocData(accountId,'receipts',rid).catch(()=>null);if(isRefundReceipt(saved)&&saved.originalReceiptId===originalId&&saved.captureHash===capture.captureHash)return rid;throw error;}
  return rid;
}

async function refundDeletionGuard(ctx,receipt){
  if(isProtectedCapture(receipt)||receipt.source==='retailer_import'||isRefundReceipt(receipt))throw Error('Saved receipt sections and their purchase records are retained.');
  // Existing lightweight backend test doubles lack getDocData; real backends always have it.
  if(!ctx.backend.getDocData)return null;
  const guardId=refundLedgerId(receipt.id),guard=await ctx.backend.getDocData(ctx.accountId,'receiptImages',guardId);
  if(guard)throw Error('This original receipt has linked refunds and must be retained.');
  return {type:'check',coll:'receiptImages',id:guardId,expected:null};
}

function removeReceiptLine(purchase) {
  if (purchase.checkBeforeReceipt) {
    return { type: 'set', coll: 'purchases', id: purchase.id, data: purchase.checkBeforeReceipt };
  }
  return { type: 'remove', coll: 'purchases', id: purchase.id };
}

// Puts a saved receipt on one shopping list (a trip list such as "Christmas 2026"), or takes it
// off with an empty name. A receipt belongs to one list at a time. Things on that list still to
// buy that the receipt's lines clearly match are checked off as bought. Returns how many.
export async function assignReceiptToList(ctx, receipt, listName, purchases = []) {
  const { backend, accountId, items } = ctx;
  const name = listName ? tripName(listName, items) : '';
  const ops = [{ type: 'update', coll: 'receipts', id: receipt.id, data: { shoppingTrip: name || null } }];
  // What Undo puts back: the receipt's old list and each checked-off item as it was.
  const undoOps = [{ type: 'update', coll: 'receipts', id: receipt.id, data: { shoppingTrip: receipt.shoppingTrip || null } }];
  let checked = 0;
  if (name) {
    const open = items.filter((it) => tripKey(it.shoppingTrip) === tripKey(name) && isOnList(it));
    const used = new Set();
    for (const p of purchases.filter((x) => x.receiptId === receipt.id)) {
      const left = open.filter((it) => !used.has(it.id));
      const direct = left.find((it) => it.id === p.itemId);
      const m = direct ? { item: direct, score: 1 } : bestMatch({ name: p.name, rawText: p.rawText }, left);
      if (!m.item || m.score < 0.85) continue;
      used.add(m.item.id);
      checked++;
      const it = m.item;
      undoOps.push({ type: 'update', coll: 'items', id: it.id, data: { status: it.status ?? null, batchId: it.batchId ?? null, snoozeUntil: it.snoozeUntil ?? null, removedAt: it.removedAt ?? null,
        priority: it.priority ?? null, urgent: !!it.urgent, needBy: it.needBy ?? null, lastPurchasedAt: it.lastPurchasedAt ?? null, lastStore: it.lastStore ?? null, lastPrice: it.lastPrice ?? null } });
      ops.push({ type: 'update', coll: 'items', id: m.item.id, data: clean({ status: 'stocked', batchId: null, snoozeUntil: null, removedAt: null, ...priorityPatch(''),
        lastPurchasedAt: p.purchasedAt || receipt.date, lastStore: p.store || receipt.store || undefined, lastPrice: p.unitPrice ?? undefined }) });
    }
  }
  await backend.commit(accountId, ops);
  return { checked, undo: () => backend.commit(accountId, undoOps) };
}

export async function deleteReceipt(ctx, receipt, purchases) {
  const guard=await refundDeletionGuard(ctx,receipt);
  const ops = [...(guard?[guard]:[]),{ type: 'remove', coll: 'receipts', id: receipt.id }, { type: 'remove', coll: 'receiptImages', id: receipt.id }];
  for (const p of purchases.filter((x) => x.receiptId === receipt.id)) ops.push(removeReceiptLine(p));
  await ctx.backend.commit(ctx.accountId, ops);
}

// Delete several receipts at once, the same as deleting each one: the receipt, its photo and its
// purchases. Returns an undo that puts all of it back (photos one at a time, since each can be
// close to Firestore's 1 MB limit).
export async function deleteReceipts(ctx, receipts, purchases) {
  const guards=(await Promise.all(receipts.map(r=>refundDeletionGuard(ctx,r)))).filter(Boolean);
  const { backend, accountId } = ctx;
  const ids = new Set(receipts.map((r) => r.id));
  const photos = [];
  for (const r of receipts) {
    const d = backend.getDocData ? await backend.getDocData(accountId, 'receiptImages', r.id).catch(() => null) : null;
    if (d) photos.push({ id: r.id, data: { ...d } });
  }
  const lines = purchases.filter((p) => ids.has(p.receiptId));
  const ops = [...guards];
  for (const r of receipts) ops.push({ type: 'remove', coll: 'receipts', id: r.id }, { type: 'remove', coll: 'receiptImages', id: r.id });
  for (const p of lines) ops.push(removeReceiptLine(p));
  await backend.commit(accountId, ops);
  return async () => {
    for (const ph of photos) await backend.commit(accountId, [{ type: 'set', coll: 'receiptImages', id: ph.id, data: ph.data }]);
    await backend.commit(accountId, [
      ...receipts.map(({ id, ...rest }) => ({ type: 'set', coll: 'receipts', id, data: clean(rest) })),
      ...lines.map(({ id, ...rest }) => ({ type: 'set', coll: 'purchases', id, data: clean(rest) })),
    ]);
  };
}

// ---- Travel expense reports (private to the signed-in person, under users/{uid}) ----

const TRIP_FIELDS = ['name', 'location', 'startDate', 'endDate', 'purpose', 'employer', 'project', 'chargeCode', 'reportFor', 'reportForType', 'mealsMode', 'mieRate', 'mealsProvided', 'status', 'notes', 'paidAt', 'paidAmount'];
const EXPENSE_FIELDS = ['tripId', 'category', 'merchant', 'date', 'time', 'amount', 'originalAmount', 'originalCurrency', 'paidWith', 'business', 'nights', 'notes', 'summary', 'captions', 'imageIds', 'source', 'emailId', 'emailEvidence', 'receiptNumber'];
const pick = (o, keys) => clean(Object.fromEntries(keys.map((k) => [k, o[k] === undefined ? undefined : o[k]])));
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

export async function saveExpenseTrip(ctx, trip) {
  const { backend, user } = ctx;
  const id = trip.id || backend.newMineId(user.uid, 'expenseTrips');
  const data = pick({ ...trip, mieRate: num(trip.mieRate), mealsMode: trip.mealsMode || 'actual', status: trip.status || 'open' }, TRIP_FIELDS);
  await backend.commitMine(user.uid, [trip.id
    ? { type: 'update', coll: 'expenseTrips', id, data: { ...data, updatedAt: Date.now() } }
    : { type: 'set', coll: 'expenseTrips', id, data: { ...data, createdAt: Date.now(), updatedAt: Date.now() } }]);
  return id;
}

export async function updateExpenseTrip(ctx, id, patch) {
  await ctx.backend.commitMine(ctx.user.uid, [{ type: 'update', coll: 'expenseTrips', id, data: { ...patch, updatedAt: Date.now() } }]);
}

export async function setExpenseTripPaid(ctx, trip, paidAt, amount) {
  if (paidAt && (!Number.isFinite(amount) || amount <= 0)) throw new Error('Add a claim before marking this report paid.');
  await updateExpenseTrip(ctx, trip.id, { paidAt: paidAt || null, paidAmount: paidAt ? Math.round(amount * 100) / 100 : null });
}

// Archive without touching expenses or receipt photos.
export async function archiveExpenseTrips(ctx, trips, archived = true) {
  const rows = [...new Map(trips.map((t) => [t.id, t])).values()];
  if (!rows.length) return async () => {};
  const patch = (t, status) => ({ type: 'update', coll: 'expenseTrips', id: t.id, data: { status, updatedAt: Date.now() } });
  await ctx.backend.commitMine(ctx.user.uid, rows.map((t) => patch(t, archived ? 'submitted' : 'open')));
  return () => ctx.backend.commitMine(ctx.user.uid, rows.map((t) => patch(t, t.status || 'open')));
}

// Older callers must archive, not delete.
export const deleteExpenseTrip = (ctx, trip) => archiveExpenseTrips(ctx, [trip]);

// Saves an expense the person has checked. New photos are written one at a time, since each
// can be close to Firestore's 1 MB limit for a single document.
export async function saveExpense(ctx, expense, { newImages = [], removedImageIds = [] } = {}) {
  const { backend, user } = ctx;
  const id = expense.id || backend.newMineId(user.uid, 'expenses');
  if (removedImageIds.length) throw new Error('Saved trip photos cannot be deleted.');
  const kept = expense.imageIds || [];
  const added = [];
  for (const dataUrl of newImages) {
    const imgId = backend.newMineId(user.uid, 'expenseImages');
    await backend.commitMine(user.uid, [{ type: 'set', coll: 'expenseImages', id: imgId, data: { dataUrl, expenseId: id, createdAt: Date.now() } }]);
    added.push(imgId);
  }
  const nights = (expense.nights || []).map((n) => ({ date: n.date, amount: num(n.amount) ?? 0, personal: !!n.personal }));
  const data = pick({
    ...expense, amount: num(expense.amount), originalAmount: num(expense.originalAmount), business: expense.business === '' || expense.business == null ? null : num(expense.business),
    nights, paidWith: paidWithId(expense.paidWith), imageIds: [...kept, ...added], currency: 'USD',
    captions: Object.fromEntries(Object.entries(expense.captions || {}).filter(([k, v]) => kept.includes(k) && v)),
  }, EXPENSE_FIELDS);
  const ops = [expense.id
    ? { type: 'update', coll: 'expenses', id, data: { ...data, updatedAt: Date.now() } }
    : { type: 'set', coll: 'expenses', id, data: { ...data, createdAt: Date.now(), updatedAt: Date.now() } }];
  await backend.commitMine(user.uid, ops);
  return id;
}

// Sets or clears the caption the person typed for one receipt photo. A blank caption goes
// back to the automatic one.
export async function setPhotoCaption(ctx, expense, imageId, text) {
  const captions = { ...(expense.captions || {}) };
  const t = String(text || '').trim().slice(0, 140);
  if (t) captions[imageId] = t; else delete captions[imageId];
  await ctx.backend.commitMine(ctx.user.uid, [{ type: 'update', coll: 'expenses', id: expense.id, data: { captions, updatedAt: Date.now() } }]);
}

// Saved expense records and photos are retained.
export async function deleteExpense() {
  throw new Error('Saved trip expenses and photos cannot be deleted.');
}

export const getExpenseImage = (ctx, id) => ctx.backend.getMine(ctx.user.uid, 'expenseImages', id);

export const deleteExpenseTrips = (ctx, trips) => archiveExpenseTrips(ctx, trips);
export async function deleteExpenses() {
  throw new Error('Saved trip expenses and photos cannot be deleted.');
}

// Historical imports use atomic per-order transactions and never write to items or lists.
// All saved receipt headers are fetched from the server before saving, not only the latest 300.
export async function saveRetailerOrders(ctx, selected, confirmed) {
  const {backend,accountId,user,role,account}=ctx;
  if(!confirmed||!accountId||!user?.uid||!['owner','editor','requester'].includes(role))throw Error('Confirm reviewed purchases in the selected shopping account.');
  if(!Array.isArray(selected)||!selected.length||selected.length>MAX_HISTORY_BATCH)throw Error('Choose 1–100 reviewed orders.');
  const headers=await backend.listReceiptHeaders(accountId),result=[];
  const cats=account?.categories||HOUSEHOLD_CATEGORIES;
  for(const entry of selected){
    try{
      const o=validateHistoryOrder(entry.order);
      const dup=duplicateHistoryOrder(o,headers);
      if(dup.kind==='existing'){result.push({key:o.key,status:'duplicate'});continue;}
      if(dup.kind==='possible'&&!entry.possibleConfirmed)throw Error('Review the possible duplicate before saving.');
      const {receiptId,guardId}=await historyIdentity(o);
      const receipt={store:o.retailer,retailer:o.retailer,retailerOrderKey:o.key,orderId:o.orderId,date:o.dateMs,orderDate:o.date,total:o.total,tax:null,lineCount:o.lines.length,matched:0,uploadedBy:user.uid,uploadedByName:user.name||'',createdAt:Date.now(),hasImage:false,source:'retailer_import',importSource:o.source,summaryOnly:!!o.summaryOnly,emailId:o.emailId||null};
      const ops=[{type:'set',coll:'receipts',id:receiptId,expected:null,data:receipt},{type:'set',coll:'receiptImages',id:guardId,expected:null,data:{kind:'retailer-order-guard',receiptId}}];
      o.lines.forEach((l,i)=>ops.push({type:'set',coll:'purchases',id:receiptId+'-'+i,expected:null,data:{itemId:null,name:l.name,category:guessCategory(l.name,cats),store:o.retailer,qty:l.quantity,unit:'',unitPrice:l.unitPrice,total:l.lineTotal,purchasedAt:o.dateMs,purchasedBy:user.uid,purchasedByName:user.name||'',source:'retailer_import',receiptId,rawText:''}}));
      assertCaptureTransactionSize(ops);
      try{await backend.commit(accountId,ops);}
      catch(e){
        const existing=await backend.getDocData(accountId,'receipts',receiptId).catch(()=>null);
        const guard=await backend.getDocData(accountId,'receiptImages',guardId).catch(()=>null);
        if(existing?.retailerOrderKey===o.key||guard){result.push({key:o.key,status:'duplicate'});continue;}
        throw e;
      }
      headers.push({...receipt,id:receiptId});result.push({key:o.key,status:'saved'});
    }catch(e){result.push({key:entry.order?.key,status:'error',message:e.message||'Save failed.'});}
  }
  return result;
}
