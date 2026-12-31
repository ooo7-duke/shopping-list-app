// Plans the fewest store runs for what's on the list, using the stores the household saved
// (with how far each is from home). It needs no searches: what a store sells comes from a
// table of store types by department, plus any price the app already found at that store.

import { guessCategory, ALL_FINE_CATEGORIES } from './categories.js';

// Departments a store type carries.
const GROCERY = ['grocery'];
const ALL = ['grocery', 'household', 'personal', 'baby', 'pets', 'office', 'electronics', 'auto'];

export const STORE_TYPES = [
  { id: 'walmart', name: 'Walmart Supercenter', depts: ALL, priceStore: 'walmart' },
  { id: 'walmart_market', name: 'Walmart Neighborhood Market', depts: ['grocery', 'household', 'personal', 'baby', 'pets'], priceStore: 'walmart' },
  { id: 'target', name: 'Target', depts: ['grocery', 'household', 'personal', 'baby', 'pets', 'office', 'electronics'], priceStore: 'target' },
  { id: 'costco', name: 'Costco', depts: ALL, priceStore: 'costco' },
  { id: 'samsclub', name: "Sam's Club", depts: ALL, priceStore: 'samsclub' },
  { id: 'grocery', name: 'Grocery store (Giant, Safeway, Aldi, Weis...)', depts: ['grocery', 'household', 'personal', 'baby', 'pets'] },
  { id: 'pharmacy', name: 'Pharmacy (CVS, Walgreens)', depts: ['personal', 'baby'] },
  { id: 'autoparts', name: 'Auto parts (AutoZone, Advance, O’Reilly)', depts: ['auto'] },
  { id: 'office', name: 'Office store (Staples, Office Depot)', depts: ['office', 'electronics'] },
  { id: 'hardware', name: 'Home improvement (Home Depot, Lowe’s)', depts: ['household'] },
  { id: 'electronics', name: 'Electronics (Best Buy)', depts: ['electronics'] },
  // A store the list above doesn't cover, like H-Mart. It gets only what you move there yourself.
  { id: 'other', name: 'Other store (type its name)', depts: [] },
];
export const storeType = (id) => STORE_TYPES.find((t) => t.id === id) || null;

// Stores offered in the Store name list before the household has saved any of its own.
export const COMMON_STORES = [
  'Aldi', 'AutoZone', 'Best Buy', 'Costco', 'CVS', 'Food Lion', 'Giant', 'H-Mart', 'Harris Teeter',
  'Home Depot', 'Lidl', "Lowe's", 'Office Depot', 'Safeway', "Sam's Club", 'Staples', 'Target',
  "Trader Joe's", 'Walgreens', 'Walmart', 'Walmart Neighborhood Market', 'Wegmans', 'Weis', 'Whole Foods',
];

// What a store sells, read from its name, so a store needs only its name. A name the app
// doesn't know, like "Bob's", is an Other store: it gets only what you move there yourself.
const STORE_NAME_TYPES = [
  [/walmart\s*neighbou?rhood|neighbou?rhood\s*market/i, 'walmart_market'],
  [/wal-?mart/i, 'walmart'],
  [/\btarget\b/i, 'target'],
  [/costco/i, 'costco'],
  [/\bsam'?s\b/i, 'samsclub'],
  [/\bcvs\b|walgreens|rite\s*aid|pharmacy|\bdrug/i, 'pharmacy'],
  [/auto\s*zone|advance\s*auto|o.?reilly|\bnapa\b|auto\s*parts/i, 'autoparts'],
  [/staples|office\s*(depot|max|store)?\b/i, 'office'],
  [/home\s*depot|lowe'?s|hardware|menards|true\s*value|home\s*improvement/i, 'hardware'],
  [/best\s*buy|micro\s*center|electronics/i, 'electronics'],
  [/giant|safeway|aldi|\bweis\b|lidl|wegmans|harris\s*teeter|food\s*lion|kroger|publix|shoprite|trader\s*joe|whole\s*foods|sprouts|h-?\s?mart|lotte|patel|market|\bmart\b|grocer|foods?\b|supermarket/i, 'grocery'],
];
export function guessStoreType(name) {
  const n = String(name || '').trim();
  if (!n) return 'other';
  const hit = STORE_NAME_TYPES.find(([re]) => re.test(n));
  return hit ? hit[1] : 'other';
}

// Stores the household has named before, newest first, so they show in the Kind of store
// list next time. A name is kept once, whatever its case, and the list stays short.
export function rememberStoreKinds(prev, rows, max = 20) {
  const out = [];
  const seen = new Set();
  const push = (k) => {
    const name = String(k?.name || '').trim().slice(0, 100);
    const type = k?.type;
    if (!name || !type || !storeType(type)) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, type });
  };
  (rows || []).forEach(push);
  (prev || []).forEach(push);
  return out.slice(0, max);
}

const CATEGORY_DEPT = {
  'Produce': 'grocery', 'Dairy & eggs': 'grocery', 'Meat & seafood': 'grocery', 'Bakery': 'grocery',
  'Pantry': 'grocery', 'Frozen': 'grocery', 'Beverages': 'grocery', 'Snacks': 'grocery',
  'Household': 'household', 'Cleaning': 'household', 'Paper goods': 'household', 'Kitchen & breakroom': 'household',
  'Personal care': 'personal', 'Health': 'personal', 'Safety & first aid': 'personal',
  'Baby': 'baby', 'Pets': 'pets',
  'Meat, dairy & eggs': 'grocery', 'Health & personal care': 'personal',
  'Office & stationery': 'office', 'Printing': 'office', 'Mailing & shipping': 'office', 'Event supplies': 'office',
  'Tech & electronics': 'electronics', 'Electronics': 'electronics', 'Automotive': 'auto',
};

const AUTO = /\b(motor|engine)\s*oil\b|\boil filter\b|\bwiper|antifreeze|coolant|windshield|washer fluid|brake fluid|transmission fluid|car wash|car battery|tire|spark plug|air freshener for car/i;

// Which department an item falls in. The name decides first, so "engine oil" isn't filed
// with cooking oil even if its category says Pantry.
export function deptOf(item) {
  const name = [item.name, item.note].filter(Boolean).join(' ');
  if (AUTO.test(name)) return 'auto';
  const guessed = guessCategory(name, ALL_FINE_CATEGORIES);
  if (guessed && guessed !== 'Other') return CATEGORY_DEPT[guessed] || null;
  return CATEGORY_DEPT[item.category] || null;
}

// Stores that reliably stock a whole department, model numbers included.
const SPECIALISTS = { office: ['office'], auto: ['autoparts'], electronics: ['electronics', 'office'] };

// A product with a model number, like "Canon PG-240XL ink", is a specific product. Sizes
// such as "12oz" or "2 gal" don't count.
const UNITS = /^\d+(\.\d+)?(oz|lb|lbs|ct|pk|pack|gal|ml|l|g|kg|in|ft|qt|pt|count|rolls?)$/;
export function isSpecific(item) {
  const words = [item.name, item.note].filter(Boolean).join(' ').toLowerCase().split(/[^a-z0-9-]+/);
  return words.some((w) => /\d/.test(w) && /[a-z]/.test(w) && w.replace(/-/g, '').length >= 3 && !UNITS.test(w));
}

// Does this saved store carry the item?
// - A price already found at that chain counts as proof.
// - A specific product (with a model number) goes only to a store with that proof, or to a
//   store that specializes in its department, like an office store for printer ink. A
//   department guess is not enough: Costco sells office supplies but not every ink.
// - Everyday items go by department.
export function carries(store, item) {
  const type = storeType(store.type);
  if (!type) return false;
  if (type.priceStore && item.seenPrices?.[type.priceStore]?.price != null) return true;
  const d = deptOf(item);
  if (isSpecific(item)) return !!d && (SPECIALISTS[d] || []).includes(type.id);
  return d ? type.depts.includes(d) : ['walmart', 'costco', 'samsclub', 'target'].includes(type.id);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// A saved store's own name, like "Giant" or "H-Mart", wins over the kind of store.
export const storeLabel = (s) => [String(s.name || '').trim() || storeType(s.type)?.name.replace(/\s*\(.*\)$/, '') || 'Store', s.place].filter(Boolean).join(' · ');
const labelKey = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
// Exact branches/explicit aliases win. A bare retailer or type can match a single nearby
// location, never an arbitrary one of two branches. A qualified unmatched location stays put.
export const pinnedStore = (saved, want, { canonicalize = (label) => label } = {}) => {
  if (!want) return null;
  const target = canonicalize(want);
  const direct = saved.find((s) => labelKey(canonicalize(storeLabel(s))) === labelKey(target));
  if (direct) return direct;
  if (/[·,]/.test(target)) return null;
  const w = norm(target);
  const matches = saved.filter((s) => w && (
    norm(s.name) === w || norm(storeType(s.type)?.name).includes(w)
  ));
  return matches.length === 1 ? matches[0] : null;
};

// Returns { stops: [{ store, items, covered, miles, canWait }], unplaced: [items] }.
// Greedy: the store that covers the most remaining items goes first, the nearer one on a tie.
// Explicitly assigned stores remain visible even if hidden from future suggestions. Alias
// folding is view/plan-only: neither the saved stores nor the assigned item records are edited.
export function planTrips(items, stores = [], { canonicalize = (label) => label, isHidden = () => false } = {}) {
  const unique = new Map();
  for (const s of stores.filter((s) => storeType(s.type))) {
    const key = labelKey(canonicalize(storeLabel(s)));
    const previous = unique.get(key);
    // When aliases duplicate a record, use the location-bearing record (distance/address),
    // not the flattened name that older pickers saved. Distinct unmerged names remain separate.
    const detail = (x) => Number(Boolean(x.place)) + Number(x.miles != null && x.miles !== '');
    if (!previous || detail(s) > detail(previous)) unique.set(key, s);
  }
  const saved = [...unique.values()];
  const eligible = saved.filter((s) => !isHidden(storeLabel(s)));
  const explicit = new Map();
  const byStore = new Map();
  const add = (id, it) => { if (!byStore.has(id)) byStore.set(id, []); byStore.get(id).push(it); };
  let remaining = [];
  for (const it of items) {
    const wanted = String(it.store || '').trim();
    // Keep explicit assignments to a hidden, unmatched or ambiguous branch rather than
    // sending the item to an unrelated place. Such stops cover only their assigned items.
    const label = canonicalize(wanted);
    const pinned = pinnedStore(saved, wanted, { canonicalize });
    if (pinned) add(pinned.id, it);
    else if (label) {
      const id = `explicit:${labelKey(label)}`;
      if (!explicit.has(id)) explicit.set(id, { id, name: label, place: '', type: 'other', explicitOnly: true });
      add(id, it);
    } else remaining.push(it);
  }
  const miles = (s) => (s.miles != null && s.miles !== '' && Number.isFinite(Number(s.miles)) ? Number(s.miles) : 999);
  const order = [];
  for (const id of byStore.keys()) order.push(id);
  while (remaining.length) {
    let best = null;
    for (const s of eligible) {
      const got = remaining.filter((it) => carries(s, it));
      if (!got.length) continue;
      const score = got.length + (byStore.has(s.id) ? 0.5 : 0);
      if (!best || score > best.score || (score === best.score && miles(s) < miles(best.s))) best = { s, got, score };
    }
    if (!best) break;
    for (const it of best.got) add(best.s.id, it);
    if (!order.includes(best.s.id)) order.push(best.s.id);
    remaining = remaining.filter((it) => !best.got.includes(it));
  }
  const stops = order.map((id) => {
    const s = saved.find((x) => x.id === id) || explicit.get(id);
    const list = byStore.get(id);
    return { store: s, label: canonicalize(storeLabel(s)), hidden: isHidden(storeLabel(s)), items: list, miles: miles(s) === 999 ? null : miles(s), urgent: list.filter((i) => i.urgent).length };
  }).sort((a, b) => b.items.length - a.items.length || (a.miles ?? 999) - (b.miles ?? 999));
  // Extra stops with one or two items and nothing urgent can wait for the next run.
  stops.forEach((st, i) => { st.canWait = i > 0 && !st.urgent && st.items.length <= 2; });
  return { stops, unplaced: remaining };
}
