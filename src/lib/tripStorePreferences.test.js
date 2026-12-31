import { describe, expect, it } from 'vitest';
import { planTrips, storeLabel, rememberStoreKinds } from './tripPlan.js';
import { canonicalStoreName, isStoreHidden, setStoreAlias, setStoreHidden } from './storePreferences.js';

const frederick = 'Walmart Supercenter · Frederick, MD';
const germantown = 'Walmart Supercenter · Germantown, MD';
const duplicate = 'Walmart Supercenter · Frederic';
const locations = [
  { id: 'truncated', type: 'walmart', name: duplicate, place: '', miles: null },
  { id: 'frederick', type: 'walmart', name: 'Walmart Supercenter', place: 'Frederick, MD', miles: 8 },
  { id: 'germantown', type: 'walmart', name: 'Walmart Supercenter', place: 'Germantown, MD', miles: 14 },
];
const adapter = (preferences = {}) => ({ canonicalize: (value) => canonicalStoreName(value, preferences), isHidden: (value) => isStoreHidden(value, preferences) });
const at = (id, store, name = 'Milk') => ({ id, name, store });

describe('trip store preferences', () => {
  it('combines exact known aliases in the plan without changing source records or other branches', () => {
    const items = [at('a', duplicate), at('b', frederick), at('c', germantown)];
    const snapshot = JSON.stringify({ items, locations });
    const result = planTrips(items, locations, adapter());
    expect(result.stops.map((s) => [s.store.id, s.label, s.items.map((i) => i.id)]))
      .toEqual([['frederick', frederick, ['a', 'b']], ['germantown', germantown, ['c']]]);
    expect(result.stops[0].miles).toBe(8);
    expect(JSON.stringify({ items, locations })).toBe(snapshot);
  });

  it('does not infer a specific location from an ambiguous chain or similar branch', () => {
    const unknown = 'Walmart Supercenter · Frederick, VA';
    const result = planTrips([at('a', 'Walmart'), at('b', unknown)], locations, adapter());
    expect(result.stops.map((s) => s.label)).toEqual(['Walmart', unknown]);
    expect(result.stops.every((s) => s.store.explicitOnly)).toBe(true);
  });

  it('hides a canonical branch from automatic planning but keeps explicit assignments', () => {
    const prefs = setStoreHidden({}, duplicate);
    const items = [at('a', duplicate), at('b', '')];
    const result = planTrips(items, locations, adapter(prefs));
    expect(result.stops.find((s) => s.label === frederick).hidden).toBe(true);
    expect(result.stops.find((s) => s.label === frederick).items.map((i) => i.id)).toEqual(['a']);
    expect(result.stops.find((s) => s.label === germantown).items.map((i) => i.id)).toEqual(['b']);
    expect(items[0].store).toBe(duplicate);
    expect(planTrips([at('b', '')], locations.slice(0, 2), adapter(prefs)).unplaced.map((i) => i.id)).toEqual(['b']);
  });

  it('combines user-confirmed aliases only in view with the original labels preserved', () => {
    const prefs = setStoreAlias({}, 'My grocery', 'Giant · Monrovia');
    const store = { id: 'giant', name: 'Giant', place: 'Monrovia', type: 'grocery' };
    const items = [at('a', 'My grocery'), at('b', 'Giant · Monrovia')];
    const result = planTrips(items, [store], adapter(prefs));
    expect(result.stops[0].label).toBe('Giant · Monrovia');
    expect(result.stops[0].items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(items[0].store).toBe('My grocery');
  });

  it('remembers full store labels rather than creating truncated duplicates', () => {
    const rows = [{ name: frederick, type: 'walmart' }, { name: germantown, type: 'walmart' }];
    expect(rememberStoreKinds([], rows).map((x) => x.name)).toEqual([frederick, germantown]);
    expect(storeLabel(locations[1])).toBe(frederick);
  });
});
