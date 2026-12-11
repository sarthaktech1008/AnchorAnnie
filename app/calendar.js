// Month grid: one pill per event part (Event Days row), drawn from local data.
// This is the calendar; there is no other.
import { esc, todayIso, parseIso } from './format.js';

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_PILLS = 2;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Renders the grid for `month` ("2026-12") into root.
 * partsByDate: { "2026-12-14": [{ label, eventId, unsynced }] }
 * onSelect(date), onMonth(month) are called on taps.
 */
export function renderMonth(root, { month, selected, partsByDate, onSelect, onMonth }) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay()); // back to Sunday
  const today = todayIso();

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = iso(d);
    const parts = partsByDate[key] || [];
    const pills = parts.slice(0, MAX_PILLS).map((p) =>
      `<span class="pill ${p.unsynced ? 'unsynced' : ''}">${esc(p.label)}</span>`).join('');
    const more = parts.length > MAX_PILLS ? `<span class="more">+${parts.length - MAX_PILLS}</span>` : '';
    cells.push(`
      <button type="button" class="cell ${d.getMonth() !== m - 1 ? 'other' : ''} ${key === today ? 'today' : ''} ${key === selected ? 'selected' : ''}"
        data-date="${key}" aria-label="${esc(parseIso(key).toDateString())}${parts.length ? `, ${parts.length} events` : ''}">
        <span class="num">${d.getDate()}</span>${pills}${more}
      </button>`);
    // Stop after the week containing the last day of the month.
    if (i % 7 === 6 && d >= new Date(y, m, 0)) break;
  }

  root.innerHTML = `
    <div class="cal-head">
      <button type="button" class="secondary nav-month" data-step="-1" aria-label="Previous month">‹</button>
      <h2>${esc(monthTitle.format(first))}</h2>
      <button type="button" class="secondary nav-month" data-step="1" aria-label="Next month">›</button>
      <button type="button" class="link today-btn">Today</button>
    </div>
    <div class="cal-grid">
      ${WEEKDAYS.map((w) => `<span class="wd">${w}</span>`).join('')}
      ${cells.join('')}
    </div>`;

  root.querySelectorAll('.cell').forEach((c) => c.addEventListener('click', () => onSelect(c.dataset.date)));
  root.querySelectorAll('.nav-month').forEach((b) => b.addEventListener('click', () => {
    const d = new Date(y, m - 1 + Number(b.dataset.step), 1);
    onMonth(iso(d).slice(0, 7));
  }));
  root.querySelector('.today-btn').addEventListener('click', () => {
    onMonth(today.slice(0, 7));
    onSelect(today);
  });
}
