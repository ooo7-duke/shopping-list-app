import { describe, expect, it } from 'vitest';
import { canonicalStoreName, LEGACY_STORE_ALIASES, isStoreHidden, storeGroups, storeKey, storeUsage, setStoreAlias, removeStoreAlias, setStoreHidden } from './storePreferences.js';

const day = (n) => Date.UTC(2026, 11, n);
const frederick = 'Walmart Supercenter · Frederick, MD';
const germantown = 'Walmart Supercenter · Germantown, MD';
const frederic = 'Walmart Supercenter · Frederic';
const germanto = 'Walmart Supercenter · Germanto';

describe('store preferences', () => {
  it('corrects only the two exact known truncations, not similar or location-less names', () => {
    expect(canonicalStoreName(frederic)).toBe(frederick);
    expect(canonicalStoreName(germanto)).toBe(germantown);
    expect(canonicalStoreName(' WALMART SUPERCENTER  ·  FREDERIC ')).toBe(frederick);
    expect(canonicalStoreName('Walmart Supercenter · Frederick, VA')).toBe('Walmart Supercenter · Frederick, VA');
    expect(canonicalStoreName('Walmart Supercenter · Frederick')).toBe('Walmart Supercenter · Frederick');
    expect(canonicalStoreName('Walmart Supercenter')).toBe('Walmart Supercenter');
    expect(LEGACY_STORE_ALIASES).toHaveLength(2);
  });
  it('groups saved full and truncated names without merging different locations', () => {
    const groups = storeGroups({ stores: [
      { name: 'Walmart Supercenter', place: 'Frederick, MD' }, { name: frederic },
      { name: germanto }, { name: germantown }, 'Giant',
    ], items: [{store: 'GIANT'}, {store: 'Walmart Supercenter · Frederick, VA'}], commonStores: ['Giant', 'Walmart', germantown] });
    expect(groups.saved).toContain(frederick);
    expect(groups.saved).toContain(germantown);
    expect(groups.saved).toContain('Walmart Supercenter · Frederick, VA');
    expect(groups.all.map(storeKey).length).toBe(new Set(groups.all.map(storeKey)).size);
    expect(groups.saved).toHaveLength(4);
    expect(groups.common).toEqual(['Walmart']);
  });
  it('allows explicit rename/merge chains, reversible without changing original values', () => {
    const values = [{store: 'Wrong Market'}, {store: 'Correct Market'}, {store: 'Original Name'}];
    const original = JSON.stringify(values);
    const initial = setStoreAlias({}, 'Wrong Market', 'Correct Market');
    const prefs = setStoreAlias(initial, 'Correct Market', 'Market · Frederick');
    expect(canonicalStoreName('Wrong Market', prefs)).toBe('Market · Frederick');
    const revised = removeStoreAlias(prefs, 'Correct Market');
    expect(canonicalStoreName('Wrong Market', revised)).toBe('Correct Market');
    expect(canonicalStoreName('Wrong Market', initial)).toBe('Correct Market');
    expect(storeGroups({items: values, preferences: revised}).all).toContain('Correct Market');
    expect(storeGroups({items: values, preferences: removeStoreAlias(revised, 'Wrong Market')}).all).toContain('Wrong Market');
    expect(JSON.stringify(values)).toBe(original);
  });
  it('rejects alias cycles, supports a case-only explicit rename and keeps separate households isolated', () => {
    expect(() => setStoreAlias(setStoreAlias({}, 'A', 'B'), 'B', 'A')).toThrow(/circular/);
    const householdA = setStoreAlias({}, 'ALDI', 'Aldi');
    expect(canonicalStoreName('ALDI', householdA)).toBe('Aldi');
    expect(canonicalStoreName('ALDI', {})).toBe('ALDI');
  });
  it('hides a canonical name across all sources and restores it without mutating anything', () => {
    const preferences = setStoreHidden({}, frederic);
    const sources = { stores: [{name: frederic},{name: germanto}],
      items: [{store: frederick}], receipts: [{id: 'r1',store: frederick,date: day(1)}], commonStores: [frederic, germantown] };
    expect(isStoreHidden(frederick, preferences)).toBe(true);
    const groups = storeGroups({...sources,preferences});
    expect(groups.all).toEqual([germantown]);
    expect(groups.hidden).toEqual([frederick]);
    expect(storeGroups({...sources,preferences: setStoreHidden(preferences, frederick, false)}).frequent).toEqual([frederick]);
    expect(storeGroups(sources).frequent).toEqual([frederick]); // other account remains unaffected
  });
  it('counts distinct receipts, their orphan lines, standalone purchases and delivered order batches exactly once', () => {
    const receipts = [{ id: 'r1', store: frederic, date: day(3)}, {id: 'r2', store: frederick,date: day(1)}];
    const purchases = [
      {id:'p1',receiptId:'r1',store:frederick,purchasedAt:day(3)},
      {id:'p2',receiptId:'r1',store:frederic,purchasedAt:day(3)},
      {id:'p3',receiptId:'orphan',store:germanto,purchasedAt:day(5)},
      {id:'p4',receiptId:'orphan',store:germantown,purchasedAt:day(5)},
      {id:'p5',source:'check',store:germantown,purchasedAt:day(6)},
      {id:'p5',source:'check',store:germantown,purchasedAt:day(6)}, // duplicate record not new usage
      {id:'p6',source:'order',batchId:'b1',store:'Giant',purchasedAt:day(7)},
      {id:'p7',source:'order',batchId:'b1',store:'Giant',purchasedAt:day(7)},
      {id:'p8',source:'check',store:'Unknown date'},
      {id:'p9',receiptId:'ambiguous',store:'One',purchasedAt:day(8)},
      {id:'p10',receiptId:'ambiguous',store:'Another',purchasedAt:day(8)},
    ];
    expect(storeUsage({purchases,receipts})).toEqual([
      {name:germantown,count:2,lastUsed:day(6)},
      {name:frederick,count:2,lastUsed:day(3)},
      {name:'Giant',count:1,lastUsed:day(7)},
    ]);
    const groups=storeGroups({purchases,receipts,items:[{store:'Unbought item'}],commonStores:['Giant','Target']});
    expect(groups.frequent).toEqual([germantown,frederick,'Giant']);
    expect(groups.saved).toContain('Unbought item');
    expect(groups.common).toEqual(['Target']);
  });
  it('uses receipt header when line stores differ; frequency tie is recency then label', () => {
    const receipts = [{id:'a',store:'Zebra',date:day(3)},{id:'b',store:'Alpha',date:day(3)},{id:'c',store:'Newer',date:day(4)}];
    const purchases=[{id:'line',receiptId:'a',store:'Another',purchasedAt:day(3)}];
    expect(storeUsage({receipts,purchases}).map(r=>r.name)).toEqual(['Newer','Alpha','Zebra']);
  });
  it('top five frequent stores only and never duplicates common or saved group', () => {
    const stores = ['One','Two','Three','Four','Five','Six'];
    const receipts=stores.map((store,i)=>({id:String(i),store,date:day(i+1)}));
    const groups=storeGroups({stores,receipts,commonStores:['One','Three','Extra']});
    expect(groups.frequent).toHaveLength(5);
    expect(groups.saved).toEqual(['One']);
    expect(groups.common).toEqual(['Extra']);
    expect(groups.all).toHaveLength(7);
  });
});
