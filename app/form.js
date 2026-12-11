// The event form: one screen, fields in the spec's order, a days repeater,
// inline contact pickers. Saving is local and instant; sync runs afterwards.

import * as store from './store.js';
import { esc, rupees, displayId, isTmpId, mapsSearchUrl, todayIso } from './format.js';

const ID_PATTERN = /^\d{4}\/\d{3,}$/;

/**
 * Renders the form into `root`. `eventId` is null for a new event.
 * Calls onSaved() after a successful local save or delete.
 */
export function renderEventForm(root, { eventId, role, onSaved, defaultDate = '' }) {
  const existing = eventId ? store.getEvent(eventId) : null;
  if (eventId && !existing) {
    root.innerHTML = `<p class="empty">That event is not on this phone. <a href="#/events">Back to events</a></p>`;
    return;
  }
  const ev = existing || {
    event_name: '', organizer: '', organizer_contact_id: '', client_name: '', client_contact_id: '',
    location: '', map_link: '', advance_paid: '', travel_charges: '', total_amount: '',
    payment_status: 'Pending', notes: '',
  };
  const isOwner = role === 'owner';
  const isNew = !existing;
  const unnumbered = isNew || isTmpId(ev.event_id);
  const days = existing ? store.daysFor(existing.event_id) : [];
  const organizers = [...new Set(store.listEvents().map((e) => e.organizer).filter(Boolean))].sort();

  root.innerHTML = `
    <form class="event-form" novalidate>
      <div class="form-head">
        <h2>${isNew ? 'New event' : 'Edit event'}</h2>
        ${isOwner && !isNew ? '<button type="button" class="danger small delete">Delete</button>' : ''}
      </div>
      <p class="event-id">Event ID: <strong>${isNew ? 'numbered when it syncs' : esc(displayId(ev.event_id))}</strong></p>
      ${ev._error ? `<p class="error">${esc(ev._error)}</p>` : ''}
      ${isOwner && unnumbered ? `
        <label class="field">Custom event number <span class="hint">owner only, optional</span>
          <input name="custom_id" placeholder="e.g. 2026/150" value="${esc(ev.custom_id || '')}" autocomplete="off">
        </label>` : ''}

      <label class="field">Event name <span class="hint">e.g. Sharma wedding, JSW brand launch</span>
        <input name="event_name" required value="${esc(ev.event_name)}" autocomplete="off">
      </label>

      <fieldset class="days">
        <legend>Schedule</legend>
        <p class="hint">Add each part separately: a Haldi and a Sangeet, or Day 1 and Day 2 of a launch. Parts can share a date and have their own venue.</p>
        <div class="day-list"></div>
        <div class="schedule-actions">
          <button type="button" class="secondary pick-dates">Same time &amp; venue on more dates</button>
          <button type="button" class="secondary add-day">+ Add another event</button>
        </div>
        <div class="date-picker" hidden></div>
      </fieldset>

      <label class="field">Event by <span class="hint">event company; blank for a direct booking</span>
        <input name="organizer" list="organizer-list" value="${esc(ev.organizer)}" autocomplete="off">
        <datalist id="organizer-list">${organizers.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
      </label>

      <div class="picker" data-picker="organizer_contact"></div>
      <div class="picker" data-picker="client"></div>

      <div class="money">
        <label class="field">Advance paid
          <input name="advance_paid" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.advance_paid)}">
        </label>
        <label class="field">Travel charges
          <input name="travel_charges" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.travel_charges)}">
        </label>
        <label class="field">Total amount <span class="hint">everything included</span>
          <input name="total_amount" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.total_amount)}">
        </label>
        <p class="balance"></p>
      </div>

      <div class="field">
        <label for="event-location">Location</label>
        <div class="row">
          <input id="event-location" name="location" value="${esc(ev.location)}" autocomplete="off">
          <a class="button secondary maps" target="_blank" rel="noopener">Maps</a>
        </div>
      </div>
      <label class="field">Map link <span class="hint">optional, paste for an exact pin</span>
        <input name="map_link" type="url" inputmode="url" value="${esc(ev.map_link)}" placeholder="https://maps.app.goo.gl/…">
      </label>

      <label class="field">Payment
        <select name="payment_status">
          <option value="Pending" ${ev.payment_status !== 'Received' ? 'selected' : ''}>Pending</option>
          <option value="Received" ${ev.payment_status === 'Received' ? 'selected' : ''}>Received</option>
        </select>
      </label>

      <label class="field">Notes
        <textarea name="notes" rows="3">${esc(ev.notes)}</textarea>
      </label>

      <p class="error form-error" role="alert" hidden></p>
      <div class="actions">
        <button type="submit">Save</button>
      </div>
    </form>`;

  const form = root.querySelector('form');
  const dayList = form.querySelector('.day-list');
  const errorBox = form.querySelector('.form-error');

  // ----- days repeater -----
  const addDayRow = (d = {}) => {
    const row = document.createElement('div');
    row.className = 'day';
    // Days typed into the sheet by hand may lack a proper id: give them one.
    row.dataset.dayId = /^[0-9a-f]{8}$/.test(d.day_id || '') ? d.day_id : store.newShortId();
    row.innerHTML = `
      <div class="day-head"><span class="day-label"></span>
        <button type="button" class="link remove-day">Remove</button></div>
      <label class="field">Name <span class="hint">optional, e.g. Haldi, Sangeet</span>
        <input name="day_name" value="${esc(d.day_name || '')}" autocomplete="off"></label>
      <label class="field">Date <input type="date" name="date" required value="${esc(d.date || '')}"></label>
      <div class="times">
        <label class="field">Start <span class="hint">optional</span><input type="time" name="start_time" value="${esc(d.start_time || '')}"></label>
        <label class="field">End <span class="hint">optional</span><input type="time" name="end_time" value="${esc(d.end_time || '')}"></label>
      </div>
      <label class="field">Venue <span class="hint">blank = the event's location below</span>
        <input name="day_location" value="${esc(d.location || '')}" autocomplete="off"></label>`;
    row.querySelector('[name=day_name]').addEventListener('input', relabelDays);
    row.querySelector('.remove-day').addEventListener('click', () => {
      row.remove();
      relabelDays();
      drawPicker();
    });
    dayList.appendChild(row);
    relabelDays();
    return row;
  };
  const relabelDays = () => {
    const rows = [...dayList.querySelectorAll('.day')];
    rows.forEach((r, i) => {
      const name = r.querySelector('[name=day_name]').value.trim();
      const base = rows.length > 1 ? `Event ${i + 1}` : 'When';
      r.querySelector('.day-label').textContent = name ? `${base} · ${name}` : base;
      r.querySelector('.remove-day').hidden = rows.length === 1;
    });
  };
  // ----- multi-date picker: tap the dates an event runs on -----
  // Each tapped date gets a card copying the FIRST card's time and venue.
  // Tapping a date again removes its card (unless that date has several
  // named parts, which are removed one by one with their Remove button).
  const picker = form.querySelector('.date-picker');
  const pickerState = { month: (defaultDate || todayIso()).slice(0, 7) };
  const cards = () => [...dayList.querySelectorAll('.day')];
  const cardDate = (r) => r.querySelector('[name=date]').value;

  const sortCards = () => {
    cards().sort((a, b) => (cardDate(a) || '9999').localeCompare(cardDate(b) || '9999'))
      .forEach((r) => dayList.appendChild(r));
    relabelDays();
  };

  const toggleDate = (date) => {
    const onDate = cards().filter((r) => cardDate(r) === date);
    if (onDate.length > 1) return; // several parts that day: remove them individually
    if (onDate.length === 1) {
      if (cards().length === 1) return; // always keep one
      onDate[0].remove();
    } else {
      const blank = cards().find((r) => !cardDate(r));
      if (blank) {
        blank.querySelector('[name=date]').value = date;
      } else {
        const first = cards()[0];
        const val = (n) => first.querySelector(`[name=${n}]`).value;
        addDayRow({ date, start_time: val('start_time'), end_time: val('end_time'), location: val('day_location') });
      }
    }
    sortCards();
    drawPicker();
  };

  function drawPicker() {
    if (picker.hidden) return;
    const [y, m] = pickerState.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const chosen = new Set(cards().map(cardDate).filter(Boolean));
    const isoOf = (d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const blanks = Array.from({ length: first.getDay() }, () => '<span></span>').join('');
    const dayBtns = Array.from({ length: daysInMonth }, (_, i) => {
      const iso = isoOf(i + 1);
      return `<button type="button" class="pd ${chosen.has(iso) ? 'on' : ''}" data-date="${iso}" aria-pressed="${chosen.has(iso)}">${i + 1}</button>`;
    }).join('');
    picker.innerHTML = `
      <p class="hint">Set the time and venue on the first card, then tap every date the event runs on. Tap again to remove.</p>
      <div class="pd-head">
        <button type="button" class="secondary pd-nav" data-step="-1" aria-label="Previous month">‹</button>
        <strong>${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(first)}</strong>
        <button type="button" class="secondary pd-nav" data-step="1" aria-label="Next month">›</button>
      </div>
      <div class="pd-grid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w) => `<span class="wd">${w}</span>`).join('')}${blanks}${dayBtns}</div>
      <button type="button" class="link pd-done">Done</button>`;
  }

  picker.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.classList.contains('pd')) toggleDate(btn.dataset.date);
    else if (btn.classList.contains('pd-nav')) {
      const [y, m] = pickerState.month.split('-').map(Number);
      const d = new Date(y, m - 1 + Number(btn.dataset.step), 1);
      pickerState.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      drawPicker();
    } else if (btn.classList.contains('pd-done')) {
      picker.hidden = true;
    }
  });
  form.querySelector('.pick-dates').addEventListener('click', () => {
    const firstDate = cards().map(cardDate).find(Boolean);
    if (firstDate) pickerState.month = firstDate.slice(0, 7);
    picker.hidden = !picker.hidden;
    drawPicker();
  });
  dayList.addEventListener('change', drawPicker);

  (days.length ? days : [{ date: defaultDate }]).forEach((d) => addDayRow(d));
  form.querySelector('.add-day').addEventListener('click', () => {
    const dates = [...dayList.querySelectorAll('[name=date]')].map((i) => i.value).filter(Boolean);
    addDayRow({ date: dates.length ? dates[dates.length - 1] : '' }).querySelector('[name=day_name]').focus();
  });

  // ----- contact pickers -----
  const contactPicker = createContactPicker(form.querySelector('[data-picker=organizer_contact]'), {
    label: 'Contact', hint: 'who you deal with', contactId: ev.organizer_contact_id, text: '',
  });
  const clientPicker = createContactPicker(form.querySelector('[data-picker=client]'), {
    label: 'Client', hint: 'when a company brings you the job', contactId: ev.client_contact_id, text: ev.client_name,
  });

  // ----- money, location -----
  const field = (name) => form.querySelector(`[name=${name}]`);
  const updateBalance = () => {
    const total = field('total_amount').value;
    const adv = field('advance_paid').value;
    form.querySelector('.balance').textContent = total === '' ? '' : `Balance due ${rupees(Number(total) - (adv === '' ? 0 : Number(adv)))}`;
  };
  ['total_amount', 'advance_paid'].forEach((n) => field(n).addEventListener('input', updateBalance));
  updateBalance();

  const maps = form.querySelector('.maps');
  const updateMaps = () => {
    const q = field('location').value.trim();
    maps.href = q ? mapsSearchUrl(q) : '#';
    maps.classList.toggle('disabled', !q);
  };
  maps.addEventListener('click', (e) => { if (!field('location').value.trim()) e.preventDefault(); });
  field('location').addEventListener('input', updateMaps);
  updateMaps();

  // ----- save -----
  const fail = (msg, focusEl) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    (focusEl || errorBox).scrollIntoView({ block: 'center' });
    if (focusEl) focusEl.focus();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const dayRows = [...dayList.querySelectorAll('.day')];
    const dayRecords = [];
    for (const r of dayRows) {
      const date = r.querySelector('[name=date]').value;
      if (!date) return fail('Every part of the event needs a date.', r.querySelector('[name=date]'));
      const start = r.querySelector('[name=start_time]').value;
      const allDay = !start; // no start time given means all day
      dayRecords.push({
        day_id: r.dataset.dayId,
        date,
        day_name: r.querySelector('[name=day_name]').value.trim(),
        all_day: allDay,
        start_time: allDay ? '' : start,
        end_time: allDay ? '' : r.querySelector('[name=end_time]').value,
        location: r.querySelector('[name=day_location]').value.trim(),
      });
    }

    const name = field('event_name').value.trim();
    if (!name) return fail('Give the event a name.', field('event_name'));

    const money = {};
    for (const n of ['advance_paid', 'travel_charges', 'total_amount']) {
      const v = field(n).value.trim();
      if (v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0)) return fail('Amounts must be numbers.', field(n));
      money[n] = v === '' ? '' : Number(v); // blank stays blank, never 0
    }

    const mapLink = field('map_link').value.trim();
    if (mapLink && !/^https?:\/\//i.test(mapLink)) return fail('The map link should start with https://', field('map_link'));

    let customId = '';
    if (isOwner && unnumbered) {
      customId = field('custom_id').value.trim();
      if (customId && !ID_PATTERN.test(customId)) return fail('A custom number must look like 2026/150.', field('custom_id'));
      if (customId && store.eventIdExists(customId)) return fail(`Event number ${customId} is already taken.`, field('custom_id'));
    }

    const newContacts = [];
    const contact = contactPicker.resolve(newContacts);
    const client = clientPicker.resolve(newContacts);

    const event = {
      event_id: existing ? existing.event_id : '',
      event_name: name,
      organizer: field('organizer').value.trim(),
      organizer_contact_id: contact.id,
      client_name: client.name,
      client_contact_id: client.id,
      location: field('location').value.trim(),
      map_link: mapLink,
      ...money,
      payment_status: field('payment_status').value,
      notes: field('notes').value.trim(),
    };
    if (customId) event.custom_id = customId;
    else delete event.custom_id;

    const res = store.saveEvent({ event, days: dayRecords, newContacts });
    if (!res.ok) return fail(res.error); // the form stays filled in: nothing is lost
    onSaved(res.id);
  });

  const del = form.querySelector('.delete');
  if (del) {
    del.addEventListener('click', () => {
      if (!confirm(`Delete "${ev.event_name}" (${displayId(ev.event_id)})? This removes it from the sheet too.`)) return;
      const res = store.deleteEvent(ev.event_id);
      if (!res.ok) return fail(res.error);
      onSaved(null);
    });
  }
}

/**
 * One text input that autocompletes against saved contacts. Typing a new name
 * offers "Add as new contact", which reveals phone and email inline.
 */
function createContactPicker(root, { label, hint, contactId, text }) {
  const linked = contactId ? store.getContact(contactId) : null;
  let selectedId = linked ? linked.contact_id : '';
  const uid = `p${Math.random().toString(36).slice(2, 8)}`;

  root.innerHTML = `
    <label class="field" for="${uid}">${esc(label)} <span class="hint">${esc(hint)}</span></label>
    <input id="${uid}" autocomplete="off" value="${esc(linked ? linked.name : text || '')}" placeholder="Search or add a contact">
    <ul class="suggestions" hidden></ul>
    <p class="picked hint"></p>
    <div class="new-contact" hidden>
      <label class="field">Phone <input type="tel" inputmode="tel" name="${uid}-phone" autocomplete="off"></label>
      <label class="field">Email <input type="email" inputmode="email" name="${uid}-email" autocomplete="off"></label>
    </div>`;
  const input = root.querySelector('input');
  const list = root.querySelector('.suggestions');
  const picked = root.querySelector('.picked');
  const newBox = root.querySelector('.new-contact');

  const showPicked = () => {
    const c = selectedId ? store.getContact(selectedId) : null;
    picked.textContent = c ? [c.phone, c.email, c.company].filter(Boolean).join(' · ') || 'Saved contact' : '';
  };

  const choose = (c) => {
    selectedId = c.contact_id;
    input.value = c.name;
    newBox.hidden = true;
    list.hidden = true;
    showPicked();
  };

  const render = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { list.hidden = true; return; }
    const matches = store.listContacts()
      .filter((c) => [c.name, c.company, c.phone].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 6);
    const exact = matches.some((c) => c.name.toLowerCase() === q);
    list.innerHTML = matches.map((c) => `
      <li><button type="button" data-id="${esc(c.contact_id)}">${esc(c.name)}
        <span class="hint">${esc([c.company, c.phone].filter(Boolean).join(' · '))}</span></button></li>`).join('')
      + (exact ? '' : `<li><button type="button" class="add-new">+ Add “${esc(input.value.trim())}” as new contact</button></li>`);
    list.hidden = false;
  };

  input.addEventListener('input', () => {
    const c = selectedId ? store.getContact(selectedId) : null;
    if (!c || c.name !== input.value) selectedId = '';
    showPicked();
    render();
  });
  input.addEventListener('focus', render);
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  // pointerdown fires before the input's blur hides the list.
  list.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    e.preventDefault();
    if (btn.classList.contains('add-new')) {
      selectedId = '';
      newBox.hidden = false;
      list.hidden = true;
      picked.textContent = 'New contact: add a phone or email if you have them.';
      newBox.querySelector('input').focus();
    } else {
      const c = store.getContact(btn.dataset.id);
      if (c) choose(c);
    }
  });
  showPicked();

  return {
    /**
     * -> { id, name }. Links a picked contact; otherwise an exact name match;
     * otherwise typed text becomes a new contact (pushed into newContacts).
     */
    resolve(newContacts) {
      const name = input.value.trim();
      if (!name) return { id: '', name: '' };
      if (selectedId) return { id: selectedId, name };
      const match = store.listContacts().find((c) => c.name.toLowerCase() === name.toLowerCase())
        || newContacts.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (match) return { id: match.contact_id, name: match.name };
      const c = {
        contact_id: store.newShortId(),
        name,
        phone: newBox.querySelector('[type=tel]').value.trim(),
        email: newBox.querySelector('[type=email]').value.trim(),
        company: '',
        notes: '',
      };
      newContacts.push(c);
      return { id: c.contact_id, name };
    },
  };
}
