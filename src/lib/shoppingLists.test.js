import { describe, expect, it, vi } from 'vitest';
import { addEntries, shoppingListState } from '../data/actions.js';
import { bestMatch } from './match.js';
import { predictItem } from './predict.js';
import { shoppingTrips, sortShoppingItems } from './shoppingLists.js';

describe('shopping lists', () => {
  it('sorts across types and places legacy undated rows after dated rows', () => {
    const rows = [{ name: 'Apples' }, { name: 'Zinc', addedAt: 10 }, { name: 'Bananas', addedAt: 20 }];
    for (const [sort, names] of [
      ['newest', ['Bananas', 'Zinc', 'Apples']],
      ['oldest', ['Zinc', 'Bananas', 'Apples']],
      ['az', ['Apples', 'Bananas', 'Zinc']],
      ['za', ['Zinc', 'Bananas', 'Apples']],
    ]) expect(sortShoppingItems(rows, sort).map((item) => item.name)).toEqual(names);
  });

  it('counts only needed items for the selected list and includes expired snoozes', () => {
    const now = 1000;
    const items = [
      { id: 'a', status: 'needed' }, { id: 'b', status: 'requested' },
      { id: 'c', status: 'snoozed', snoozeUntil: now },
      { id: 'ordered', status: 'ordered' }, { id: 'bought', status: 'bought' },
      { id: 'future', status: 'snoozed', snoozeUntil: now + 1 },
      ...Array.from({ length: 6 }, (_, i) => ({ id: 'trip-' + i, shoppingTrip: i % 2 ? 'Beach trip' : ' BEACH  TRIP ', status: 'needed' })),
      { id: 'other', shoppingTrip: 'Empty trip', status: 'ordered' },
    ];
    const everyday = shoppingListState(items, '', now);
    expect(everyday.onList.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(everyday.listItems).toHaveLength(6);
    expect(shoppingListState(items, 'beach trip', now).onList).toHaveLength(6);
    expect(shoppingListState(items, 'Empty trip', now).onList).toHaveLength(0);
    const updated = items.map((i) => i.id === 'a' ? { ...i, status: 'bought' } : i);
    expect(shoppingListState(updated, '', now).onList).toHaveLength(2);
    expect(shoppingListState(updated, 'Beach trip', now).onList).toHaveLength(6);
  });

  it('keeps identical everyday and trip entries independent', async () => {
    const everyday = { id: 'home', name: 'Sunscreen', status: 'needed' };
    const trip = { id: 'away', name: 'Sunscreen', shoppingTrip: 'Cancun Trip', status: 'needed' };
    const backend = { newId: () => 'new', commit: vi.fn() };
    const ctx = { items: [trip, everyday], accountId: 'a', backend, user: { uid: 'u', name: 'U' } };
    const outcome = await addEntries(ctx, [{ name: 'Sunscreen', qty: 3, shoppingTrip: ' cancun  trip ' }]);
    expect(outcome.added[0]).toMatchObject({ id: 'away', shoppingTrip: 'Cancun Trip' });
    expect(backend.commit.mock.calls[0][1]).toEqual([expect.objectContaining({ id: 'away' })]);
    await addEntries(ctx, [{ name: 'Sunscreen' }]);
    expect(backend.commit.mock.calls[1][1]).toEqual([expect.objectContaining({ id: 'home' })]);
    expect(bestMatch({ matchName: 'Sunscreen' }, ctx.items).item).toBe(everyday);
    expect(predictItem({ ...trip, cadence: { mode: 'manual', days: 3 } }, [])).toEqual({ basis: 'off' });
    expect(shoppingTrips(ctx.items)).toEqual(['Cancun Trip']);
  });
});
