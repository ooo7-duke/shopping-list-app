import { describe, expect, it } from 'vitest';
import { deleteReceipt, receiptCheckCandidates, saveReceipt, assignReceiptToList } from '../data/actions.js';

const day = new Date(2026, 10, 30, 12).getTime();
const yesterday = new Date(2026, 10, 29, 12).getTime();
const milk = { id: 'milk', name: 'Milk', qty: 2, status: 'needed', addedAt: day + 60_000, urgent: true, priority: 'urgent' };
const line = { itemId: 'milk', rawText: '2% MLK', quantity: 1, lineTotal: 3.59 };

function setup(item = milk) {
  let writes = [];
  let next = 0;
  const backend = { newId: (_, coll) => coll + ++next, commit: async (_, ops) => { writes = ops; } };
  return {
    ctx: { backend, accountId: 'home', items: [item], user: { uid: 'u', name: 'User' } },
    itemWrites: () => writes.filter((op) => op.coll === 'items'),
    purchaseWrites: () => writes.filter((op) => op.coll === 'purchases'),
  };
}

describe('saving a shopping receipt', () => {
  it('logs a historical purchase without clearing a newer list entry or its priority', async () => {
    const { ctx, itemWrites, purchaseWrites } = setup();
    await saveReceipt(ctx, { date: yesterday, store: 'Giant' }, [line]);
    expect(itemWrites()[0].data).toMatchObject({ lastPurchasedAt: yesterday, lastPrice: 3.59 });
    expect(itemWrites()[0].data).not.toHaveProperty('status');
    expect(itemWrites()[0].data).not.toHaveProperty('qty');
    expect(itemWrites()[0].data).not.toHaveProperty('priority');
    expect(purchaseWrites()[0].data).toMatchObject({ total: 3.59, purchasedAt: yesterday });
  });

  it('keeps the unbought quantity and preserves the current priority', async () => {
    const { ctx, itemWrites } = setup();
    await saveReceipt(ctx, { date: day, store: 'Giant' }, [line]);
    expect(itemWrites()[0].data).toMatchObject({ qty: 1 });
    expect(itemWrites()[0].data).not.toHaveProperty('status');
    expect(itemWrites()[0].data).not.toHaveProperty('priority');
  });

  it('applies separate receipt lines for the same item to one pending quantity', async () => {
    const { ctx, itemWrites, purchaseWrites } = setup();
    await saveReceipt(ctx, { date: day, store: 'Giant' }, [line, line]);
    expect(itemWrites()).toHaveLength(1);
    expect(itemWrites()[0].data).toMatchObject({ status: 'stocked', priority: null, urgent: false });
    expect(purchaseWrites()).toHaveLength(2);
  });

  it('attaches evidence to a checkoff instead of adding a purchase or consuming a new request', async () => {
    const { ctx, itemWrites, purchaseWrites } = setup({ ...milk, lastPurchasedAt: day });
    const check = { id: 'existing', itemId: 'milk', qty: 1, purchasedAt: day, source: 'check', total: 4, store: 'Giant' };
    const otherDay = { ...check, id: 'old', purchasedAt: yesterday };
    expect(receiptCheckCandidates([check, otherDay], day)).toEqual([check]);
    const receiptId = await saveReceipt(ctx, { date: day, store: 'Giant' }, [{ ...line, purchaseId: check.id }], [check]);
    expect(itemWrites()[0].data).not.toHaveProperty('qty');
    expect(purchaseWrites()).toHaveLength(1);
    const write = purchaseWrites()[0];
    expect(write).toMatchObject({ type: 'update', id: check.id, data: { total: 3.59, receiptId }, expected: { source: 'check', receiptId: null } });
    await deleteReceipt(ctx, { id: receiptId }, [{ id: check.id, ...write.data }]);
    const { id, ...original } = check;
    expect(purchaseWrites()).toEqual([{ type: 'set', coll: 'purchases', id, data: original }]);
  });

  it('rejects an existing purchase selected on more than one receipt line', async () => {
    const { ctx, purchaseWrites } = setup();
    const check = { id: 'existing', itemId: 'milk', qty: 1, purchasedAt: day, source: 'check' };
    const linkedLine = { ...line, purchaseId: check.id };
    await expect(saveReceipt(ctx, { date: day }, [linkedLine, linkedLine], [check])).rejects.toThrow('purchase match changed');
    expect(purchaseWrites()).toHaveLength(0);
  });
});

describe('putting a receipt on a trip list', () => {
  const xmas = 'Christmas 2026';
  const items = [
    { id: 'throw', name: 'Plush throw blanket', status: 'needed', shoppingTrip: xmas },
    { id: 'lights', name: 'String lights', status: 'needed', shoppingTrip: xmas },
    { id: 'milk', name: 'Milk', status: 'needed' },
  ];
  const purchases = [
    { id: 'p1', receiptId: 'r1', itemId: 'new1', name: 'Plush throw blanket', unitPrice: 19.99, purchasedAt: day, store: 'Burlington' },
    { id: 'p2', receiptId: 'r1', itemId: 'new2', name: 'Kids gloves', unitPrice: 6.99, purchasedAt: day, store: 'Burlington' },
    { id: 'p3', receiptId: 'r2', itemId: 'milk', name: 'Milk', unitPrice: 3.59, purchasedAt: day },
  ];
  function run(name) {
    let writes = [];
    const ctx = { backend: { commit: async (_, ops) => { writes = ops; } }, accountId: 'home', items };
    return assignReceiptToList(ctx, { id: 'r1', date: day, store: 'Burlington' }, name, purchases).then(({ checked: n, undo }) => ({ n, writes, undo, last: () => writes }));
  }
  it('saves the list on the receipt and checks off what the receipt bought from that list', async () => {
    const { n, writes } = await run('christmas 2026');
    expect(writes[0]).toMatchObject({ coll: 'receipts', id: 'r1', data: { shoppingTrip: xmas } });
    expect(n).toBe(1);
    expect(writes.filter((w) => w.coll === 'items').map((w) => w.id)).toEqual(['throw']);
    expect(writes[1].data).toMatchObject({ status: 'stocked', lastPrice: 19.99, lastStore: 'Burlington' });
  });
  it('Undo puts the receipt back on its old list and the checked-off item back on the list', async () => {
    const { undo, last } = await run('christmas 2026');
    await undo();
    const back = last();
    expect(back[0]).toMatchObject({ coll: 'receipts', id: 'r1', data: { shoppingTrip: null } });
    expect(back[1]).toMatchObject({ coll: 'items', id: 'throw', data: { status: 'needed' } });
  });
  it('takes the receipt off a list without changing any item', async () => {
    const { n, writes } = await run('');
    expect(n).toBe(0);
    expect(writes).toEqual([{ type: 'update', coll: 'receipts', id: 'r1', data: { shoppingTrip: null } }]);
  });
});
