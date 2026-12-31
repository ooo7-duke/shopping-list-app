// Read-only spending projection. Receipt headers represent money spent; item rows
// describe its allocation and must never be counted again as a separate expense.
// Keep actual product prices intact for item history/predictions. Never create
// fictional product quantities or write receipt adjustments to the database.
const cents = value => {
  if (value == null || value === '' || (typeof value !== 'number' && typeof value !== 'string')) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
export const INSIGHT_HISTORY_LIMIT = 5000;
export const UNALLOCATED_CATEGORY = 'Unallocated receipt spending';
export function insightSpendingRows(purchases = [], receipts = []) {
  const rows = [...purchases];
  const byReceipt = new Map();
  for (const p of purchases) {
    if (!p.receiptId) continue;
    const entry = byReceipt.get(p.receiptId) || { count: 0, total: 0 };
    entry.count++;
    entry.total += cents(p.total) ?? 0;
    byReceipt.set(p.receiptId, entry);
  }
  const seen = new Set();
  for (const receipt of receipts) {
    const total = cents(receipt.total);
    if (!receipt.id || seen.has(receipt.id) || total === null || !Number.isFinite(receipt.date) || receipt.date <= 0) continue;
    seen.add(receipt.id);
    const linked = byReceipt.get(receipt.id) || { count: 0, total: 0 };
    const balance = total - linked.total;
    // A fully itemized matching receipt has no extra amount. Preserve an unitemized
    // zero-total receipt as a real receipt, not an invented product or extra trip.
    if (!balance && linked.count) continue;
    rows.push({
      id: `insight-receipt:${receipt.id}`,
      receiptId: receipt.id,
      receiptBalance: true,
      name: linked.count ? (balance < 0 ? 'Receipt adjustment' : 'Receipt balance') : 'Receipt total (unitemized)',
      category: UNALLOCATED_CATEGORY,
      store: receipt.store || '',
      qty: null, unit: '', unitPrice: null,
      total: balance / 100,
      purchasedAt: receipt.date,
      purchasedByName: receipt.uploadedByName || '',
      source: linked.count ? 'receipt_adjustment' : 'receipt_total',
    });
  }
  return rows;
}
