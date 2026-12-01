// Urgent is compatible with the pre-existing Needed now flag.
export const PRIORITY_OPTIONS = [['', 'No priority'], ['urgent', 'Urgent'], ['low', 'Low Priority']];
export const itemPriority = (item) => item?.urgent ? 'urgent' : item?.priority === 'low' ? 'low' : '';
export const priorityRank = (item) => itemPriority(item) === 'urgent' ? 0 : 1;
export const priorityPatch = (value, now = Date.now()) => ({
  priority: value === 'urgent' || value === 'low' ? value : null,
  urgent: value === 'urgent', needBy: value === 'urgent' ? now : null,
});
export const priorityForEntry = (entry, existing, isActive) => {
  if (entry.priority === 'urgent' || entry.priority === 'low') return entry.priority;
  if (entry.urgent) return 'urgent';
  // Adding a duplicate without an explicit priority must not silently downgrade it.
  return isActive ? itemPriority(existing) : '';
};
export const URGENT_GROUP = '\u0000urgent';
export const priorityGroup = (item, normalGroup) => itemPriority(item) === 'urgent' ? URGENT_GROUP : normalGroup;
