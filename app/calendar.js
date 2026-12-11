// Month grid: one pill per event part (Event Days row), drawn from local data.
// This is the calendar; there is no other.
import { esc, todayIso, parseIso } from './format.js';

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_PILLS = 2;
const SWIPE_PX = 50; // horizontal distance that counts as a swipe

// Direction of the last month change (+1 next, -1 previous), so the new month
// slides in from the matching side. Survives the re-render.
let enterFrom = 0;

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

  const grid = root.querySelector('.cal-grid');
  const goMonth = (step) => {
    enterFrom = step;
    onMonth(iso(new Date(y, m - 1 + step, 1)).slice(0, 7));
  };

  // Slide the new month in from the side it came from.
  if (enterFrom) {
    const from = enterFrom;
    enterFrom = 0;
    grid.style.transition = 'none';
    grid.style.transform = `translateX(${from * 35}%)`;
    grid.style.opacity = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      grid.style.transition = 'transform 180ms ease-out, opacity 180ms ease-out';
      grid.style.transform = '';
      grid.style.opacity = '';
    }));
  }

  root.querySelectorAll('.cell').forEach((c) => c.addEventListener('click', () => onSelect(c.dataset.date)));
  root.querySelectorAll('.nav-month').forEach((b) => b.addEventListener('click', () => goMonth(Number(b.dataset.step))));

  // ----- swipe: left = next month, right = previous; vertical scroll untouched -----
  let x0 = null;
  let y0 = 0;
  let dx = 0;
  let dragging = false;
  let swiped = false;
  grid.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    dx = 0;
    dragging = false;
    swiped = false;
    grid.style.transition = 'none';
  }, { passive: true });
  grid.addEventListener('touchmove', (e) => {
    if (x0 === null) return;
    const ddx = e.touches[0].clientX - x0;
    const ddy = e.touches[0].clientY - y0;
    if (!dragging) {
      if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.2) dragging = true;
      else if (Math.abs(ddy) > 10) { x0 = null; return; } // a vertical scroll: leave it alone
    }
    if (dragging) {
      dx = ddx;
      swiped = true;
      grid.style.transform = `translateX(${dx}px)`;
      grid.style.opacity = String(1 - Math.min(Math.abs(dx) / 400, 0.5));
    }
  }, { passive: true });
  const endSwipe = () => {
    if (x0 === null) return;
    x0 = null;
    if (dragging && Math.abs(dx) > SWIPE_PX) {
      const step = dx < 0 ? 1 : -1;
      grid.style.transition = 'transform 140ms ease-in, opacity 140ms ease-in';
      grid.style.transform = `translateX(${dx < 0 ? -100 : 100}%)`;
      grid.style.opacity = '0';
      setTimeout(() => goMonth(step), 130);
    } else {
      grid.style.transition = 'transform 180ms ease-out, opacity 180ms ease-out';
      grid.style.transform = '';
      grid.style.opacity = '';
    }
  };
  grid.addEventListener('touchend', endSwipe);
  grid.addEventListener('touchcancel', endSwipe);
  // A finger that swiped must not also "tap" the day it started on.
  grid.addEventListener('click', (e) => {
    if (swiped) {
      e.stopPropagation();
      e.preventDefault();
      swiped = false;
    }
  }, true);
  root.querySelector('.today-btn').addEventListener('click', () => {
    onMonth(today.slice(0, 7));
    onSelect(today);
  });
}
