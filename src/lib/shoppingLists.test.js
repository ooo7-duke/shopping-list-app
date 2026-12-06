import { describe, expect, it, vi } from 'vitest';
import { addEntries } from '../data/actions.js';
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
