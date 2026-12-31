import { storeLabel } from './tripPlan.js';

// This is the only automatic correction: the exact known legacy 30-character
// labels in the user's list. Never infer a branch from a similar name or chain.
export const LEGACY_STORE_ALIASES = Object.freeze([
  Object.freeze({ from: 'Walmart Supercenter · Frederic', to: 'Walmart Supercenter · Frederick, MD' }),
  Object.freeze({ from: 'Walmart Supercenter · Germanto', to: 'Walmart Supercenter · Germantown, MD' }),
]);

const label = (value) => (typeof value === 'string' ? value : '').trim().replace(/\s+/g, ' ');
export const storeKey = (name) => label(name).toLocaleLowerCase('en-US');
const rows = (value) => Array.isArray(value) ? value : [];
const aliasesOf = (preferences) => rows(preferences?.aliases).filter((entry) => storeKey(entry?.from) && storeKey(entry?.to));
const hiddenOf = (preferences) => rows(preferences?.hidden).map(label).filter(Boolean);
const aliasMap = (preferences) => new Map([...LEGACY_STORE_ALIASES, ...aliasesOf(preferences)].map(({ from, to }) => [storeKey(from), label(to)]));

function resolve(name, aliases) {
  let result = label(name);
  const seen = new Set();
  while (result && aliases.has(storeKey(result))) {
    const key = storeKey(result);
    const next = aliases.get(key);
    if (storeKey(next) === key) return next; // explicit case-only rename
    // Reject cycles when editing; handle corrupt old preferences conservatively.
    if (seen.has(key)) return label(name);
    seen.add(key);
    result = next;
  }
  return result;
}

export function canonicalStoreName(value, preferences = {}) {
  return resolve(value, aliasMap(preferences));
}

export function isStoreHidden(name, preferences = {}) {
  const key = storeKey(canonicalStoreName(name, preferences));
  return !!key && hiddenOf(preferences).some((entry) => storeKey(canonicalStoreName(entry, preferences)) === key);
}

const normalizedPrefs = (preferences) => ({ aliases: aliasesOf(preferences).map(({ from, to }) => ({ from: label(from), to: label(to) })), hidden: hiddenOf(preferences) });

export function setStoreAlias(preferences, from, to) {
  from = label(from); to = label(to);
  if (!from || !to || from.length > 120 || to.length > 120) throw new Error('Enter both store names (120 characters maximum).');
  const next = normalizedPrefs(preferences);
  next.aliases = [...next.aliases.filter((entry) => storeKey(entry.from) !== storeKey(from)), { from, to }];
  const map = aliasMap(next);
  for (const { from: start } of [...LEGACY_STORE_ALIASES, ...next.aliases]) {
    const seen = new Set();
    let key = storeKey(start);
    while (map.has(key)) {
      const target = storeKey(map.get(key));
      if (target === key) break;
      if (seen.has(key)) throw new Error('That edit would create a circular store name. Choose a different store.');
      seen.add(key);
      key = target;
    }
  }
  return next;
}

export function removeStoreAlias(preferences, from) {
  const next = normalizedPrefs(preferences);
  next.aliases = next.aliases.filter((entry) => storeKey(entry.from) !== storeKey(from));
  return next;
}

export function setStoreHidden(preferences, name, hidden = true) {
  const next = normalizedPrefs(preferences);
  const canonical = canonicalStoreName(name, next);
  if (!canonical) throw new Error('Choose a store.');
  const key = storeKey(canonical);
  next.hidden = next.hidden.filter((entry) => storeKey(canonicalStoreName(entry, next)) !== key);
  if (hidden) next.hidden.push(canonical);
  return next;
}

const dateMs = (value) => {
  const ms = typeof value === 'number' ? value : typeof value === 'string' && value ? Date.parse(value) : 0;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
};

// One receipt = one event, even when it contains many purchased items. A
// delivered order batch also counts once. A manually logged purchase without
// receipt/batch is one event. Drafts and item assignments never count.
export function storeUsage({ purchases = [], receipts = [], preferences = {} } = {}) {
  const map = aliasMap(preferences);
  const events = new Map();
  const record = (eventId, name, at, authoritative = false) => {
    if (!eventId) return;
    const canonical = resolve(name, map);
    const when = dateMs(at);
    const event = events.get(eventId) || { stores: new Map(), lastUsed: 0, authoritative: '' };
    // An authoritative receipt header wins over purchase-line names. Where
    // only lines exist, count the event only when the store is unambiguous.
    if (canonical) {
      if (authoritative) event.authoritative = canonical;
      event.stores.set(storeKey(canonical), canonical);
    }
    event.lastUsed = Math.max(event.lastUsed, when);
    events.set(eventId, event);
  };
  for (const receipt of rows(receipts)) {
    if (!receipt?.id) continue;
    record('receipt:' + receipt.id, receipt.store, receipt.date, true);
  }
  for (const purchase of rows(purchases)) {
    if (!purchase?.id) continue;
    const eventId = purchase.receiptId ? 'receipt:' + purchase.receiptId
      : purchase.source === 'order' && purchase.batchId ? 'order:' + purchase.batchId
      : 'purchase:' + purchase.id;
    record(eventId, purchase.store, purchase.purchasedAt);
  }
  const usage = new Map();
  for (const event of events.values()) {
    const name = event.authoritative || (event.stores.size === 1 ? event.stores.values().next().value : '');
    if (!name || !event.lastUsed) continue;
    const key = storeKey(name);
    const previous = usage.get(key);
    if (previous) {
      previous.count += 1;
      previous.lastUsed = Math.max(previous.lastUsed, event.lastUsed);
    } else usage.set(key, { name, count: 1, lastUsed: event.lastUsed });
  }
  return [...usage.values()].sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed || a.name.localeCompare(b.name, 'en-US'));
}

function storeName(value) {
  if (typeof value === 'string') return value;
  return value && typeof value === 'object' ? storeLabel(value) : '';
}

// Inputs must already be scoped to the active household. Never change
// receipts, purchases, trip records or item assignments to build suggestions.
export function storeGroups({ stores = [], items = [], purchases = [], receipts = [], commonStores = [], preferences = {} } = {}) {
  const canonical = (name) => canonicalStoreName(name, preferences);
  const known = new Map();
  const add = (raw) => {
    const name = canonical(raw);
    const key = storeKey(name);
    if (key && !known.has(key)) known.set(key, name);
  };
  rows(stores).forEach((store) => add(storeName(store)));
  rows(items).forEach((item) => add(item?.store));
  rows(receipts).forEach((receipt) => add(receipt?.store));
  rows(purchases).forEach((purchase) => add(purchase?.store));
  // Explicit alias targets remain manageable even when their original
  // records disappear. Hidden stores always remain visible to management.
  aliasesOf(preferences).forEach(({ to }) => add(to));
  const hidden = new Map();
  for (const raw of hiddenOf(preferences)) {
    const name = canonical(raw);
    if (name) hidden.set(storeKey(name), known.get(storeKey(name)) || name);
  }
  for (const key of hidden.keys()) known.delete(key);
  const frequent = [];
  for (const entry of storeUsage({ purchases, receipts, preferences })) {
    const key = storeKey(entry.name);
    if (hidden.has(key)) continue;
    frequent.push(known.get(key) || entry.name);
    known.delete(key);
    if (frequent.length === 5) break;
  }
  const sort = (values) => [...values].sort((a, b) => a.localeCompare(b, 'en-US'));
  const saved = sort(known.values());
  const excluded = new Set([...frequent, ...saved, ...hidden.values()].map(storeKey));
  const common = [];
  for (const raw of rows(commonStores)) {
    const name = canonical(raw);
    const key = storeKey(name);
    if (!key || excluded.has(key)) continue;
    excluded.add(key);
    common.push(name);
  }
  return { frequent, saved, common, hidden: sort(hidden.values()), all: [...frequent, ...saved, ...common] };
}
