export const tripKey = (name) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function tripName(input, items) {
  const name = (input || '').trim().replace(/\s+/g, ' ').slice(0, 60).trim();
  return items.find((item) => name && tripKey(item.shoppingTrip) === tripKey(name))?.shoppingTrip || name;
}

export function shoppingTrips(items) {
  return [...new Map(items.filter((item) => tripKey(item.shoppingTrip))
    .map((item) => [tripKey(item.shoppingTrip), item.shoppingTrip])).values()]
    .sort((a, b) => a.localeCompare(b));
}

export function sortShoppingItems(items, order) {
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  const byDate = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
  return [...items].sort((a, b) => {
    if (order === 'az') return byName(a, b) || byDate(a, b);
    if (order === 'za') return byName(b, a) || byDate(a, b);
    // Untimestamped older records go last in either date view.
    if (order === 'oldest' && a.addedAt && b.addedAt) return byDate(b, a) || byName(a, b);
    return byDate(a, b) || byName(a, b);
  });
}
