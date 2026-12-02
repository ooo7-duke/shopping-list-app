const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const fmtMoney = (n) => (n == null || Number.isNaN(Number(n)) ? '' : money.format(Number(n)));
export const fmtMoney0 = (n) => money0.format(Number(n) || 0);

export function fmtDate(ms, { withYear = false } = {}) {
  if (!ms) return '';
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear || !sameYear ? { year: 'numeric' } : {}) });
}

// Plan renewal dates are calendar dates; keep their day regardless of the viewer's time zone.
export function fmtRenewalDate(value) {
  const day = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!day) return '';
  const d = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  if (d.getFullYear() !== Number(day[1]) || d.getMonth() !== Number(day[2]) - 1 || d.getDate() !== Number(day[3])) return '';
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

// How long ago an item went on the list: "Added today", "Added 3 days ago", "Added Nov 20".
// Counts calendar days in the viewer's time zone. Returns '' when the date is missing.
export function fmtAdded(at, now = Date.now()) {
  if (!at) return '';
  const day = (ms) => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const days = Math.round((day(now) - day(at)) / 86400000);
  if (days <= 0) return 'Added today';
  if (days === 1) return 'Added yesterday';
  if (days < 7) return `Added ${days} days ago`;
  const d = new Date(at);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `Added ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

export function fmtDateLong(ms) {
  return ms ? new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
}

export function fmtQty(qty, unit) {
  const q = Number(qty) || 1;
  const n = Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return unit ? `${n} ${unit}` : q === 1 ? '' : `×${n}`;
}

export const toInputDate = (ms) => {
  const d = new Date(ms || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const fromInputDate = (s) => {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

export function initials(name) {
  return String(name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

export function firstName(name) {
  return String(name || '').split(/\s+/)[0];
}
