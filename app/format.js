// Display helpers shared by the views. No state.

const rupeeFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** 25000 -> "₹25,000"; blank stays a dash, never "₹0". */
export function rupees(v) {
  if (v === '' || v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return rupeeFmt.format(Number(v));
}

/** "2026-12-20" -> a Date at local midnight. */
export function parseIso(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(iso, n) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const weekdayFull = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** "Sat, 20 Dec 2026" or "20 – 22 Dec 2026" or "30 Dec – 2 Jan 2027". */
export function dateRange(first, last) {
  if (!first) return 'No date';
  if (!last || last === first) return weekdayFull.format(parseIso(first));
  const a = parseIso(first);
  const b = parseIso(last);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()} – ${dayMonthYear.format(b)}`;
  }
  return `${dayMonth.format(a)} – ${dayMonthYear.format(b)}`;
}

/** "19:00" -> "7:00 pm" */
export function time12(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function isTmpId(id) {
  return String(id).startsWith('tmp-');
}

/** What to show where the Event ID goes. A tmp- id is never shown as a number. */
export function displayId(id) {
  return isTmpId(id) ? 'not yet numbered' : id;
}

/** Escapes text for safe interpolation into innerHTML. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Google Maps directions; opens the Maps app on Android with distance and drive time. */
export function mapsDirectionsUrl(origin, destination) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

export function mapsSearchUrl(q) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
