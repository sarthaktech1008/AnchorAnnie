// The event form, in the order she thinks about a booking:
//   1. The events: each part with its own name (Haldi 1, Sangeet 1; optional),
//      date, time, venue and map link. A booking has no name of its own.
//   2. Event by: the client's name and phone (typed; a known phone is recognised)
//   3. Event company, if any: name and phone (remembered from earlier events)
//   4. Money, payment, notes
//   5. Custom event number (owner only, rarely used)
// Saving is local and instant; sync runs afterwards. Save sits in a bar at the
// bottom of the screen, where the "+ Add" button is on other screens.

import * as store from './store.js';
import { esc, rupees, displayId, isTmpId, mapsSearchUrl, todayIso } from './format.js';

const ID_PATTERN = /^\d{4}\/\d{3,}$/;
const LINK_PATTERN = /^https?:\/\//i;

/**
 * Renders the form into `root`. `eventId` is null for a new event.
 * Calls onSaved(id) after a save, onSaved(null) after a delete, onCancel() on Cancel.
 */
export function renderEventForm(root, { eventId, role, onSaved, onCancel, defaultDate = '' }) {
  const existing = eventId ? store.getEvent(eventId) : null;
  if (eventId && !existing) {
    root.innerHTML = `<p class="empty">That event is not on this phone. <a href="#/events">Back to events</a></p>`;
    return;
  }
  const ev = existing || {
    organizer: '', organizer_phone: '', organizer_contact_id: '',
    client_name: '', client_phone: '', client_contact_id: '',
    advance_paid: '', travel_charges: '', total_amount: '', payment_status: 'Pending', notes: '',
  };
  const isOwner = role === 'owner';
  const isNew = !existing;
  const unnumbered = isNew || isTmpId(ev.event_id);
  const days = existing ? store.daysFor(existing.event_id) : [];
  const contactOf = (id) => (id ? store.getContact(id) : null);
  const clientPhone = ev.client_phone || contactOf(ev.client_contact_id)?.phone || '';
  const companyPhone = ev.organizer_phone || contactOf(ev.organizer_contact_id)?.phone || '';

  root.innerHTML = `
    <form class="event-form" novalidate>
      <div class="form-head">
        <h2>${isNew ? 'New event' : 'Edit event'}</h2>
        ${isOwner && !isNew ? '<button type="button" class="danger small delete">Delete</button>' : ''}
      </div>
      ${isNew ? '' : `<p class="event-id">Event ID: <strong>${esc(displayId(ev.event_id))}</strong></p>`}
      ${ev._error ? `<p class="error">${esc(ev._error)}</p>` : ''}

      <section class="form-section">
        <h3>Event</h3>
        <div class="day-list"></div>
        <div class="schedule-actions">
          <button type="button" class="secondary add-day">+ Add another event</button>
          <button type="button" class="secondary pick-dates">Same time &amp; venue on more dates</button>
        </div>
        <div class="date-picker" hidden></div>
      </section>

      <section class="form-section">
        <h3>Event by <button type="button" class="link from-phone" data-for="client" hidden>From phone contacts</button></h3>
        <div class="person" data-person="client">
          <label class="field">Client name
            <input name="client_name" value="${esc(ev.client_name)}" autocomplete="off" placeholder="Search or type a name">
          </label>
          <ul class="suggestions" hidden></ul>
          <label class="field">Phone
            <input name="client_phone" type="tel" inputmode="tel" value="${esc(clientPhone)}" autocomplete="off">
          </label>
          <p class="hint known" hidden></p>
        </div>
      </section>

      <section class="form-section">
        <h3>Event company <span class="hint">if a company brought you the job</span> <button type="button" class="link from-phone" data-for="company" hidden>From phone contacts</button></h3>
        <div class="person" data-person="company">
          <label class="field">Company name
            <input name="organizer" value="${esc(ev.organizer)}" autocomplete="off" placeholder="Blank for a direct booking">
          </label>
          <ul class="suggestions" hidden></ul>
          <label class="field">Company phone
            <input name="organizer_phone" type="tel" inputmode="tel" value="${esc(companyPhone)}" autocomplete="off">
          </label>
          <p class="hint known" hidden></p>
        </div>
      </section>

      <section class="form-section">
        <h3>Money</h3>
        <div class="money">
          <label class="field">Total amount <span class="hint">everything included</span>
            <input name="total_amount" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.total_amount)}">
          </label>
          <label class="field">Advance paid
            <input name="advance_paid" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.advance_paid)}">
          </label>
          <label class="field">Travel charges
            <input name="travel_charges" type="number" inputmode="decimal" min="0" step="any" value="${esc(ev.travel_charges)}">
          </label>
          <p class="balance"></p>
        </div>
        <label class="field">Payment
          <select name="payment_status">
            <option value="Pending" ${ev.payment_status !== 'Received' ? 'selected' : ''}>Pending</option>
            <option value="Received" ${ev.payment_status === 'Received' ? 'selected' : ''}>Received</option>
          </select>
        </label>
        <label class="field">Notes
          <textarea name="notes" rows="3">${esc(ev.notes)}</textarea>
        </label>
      </section>

      ${isOwner && unnumbered ? `
        <section class="form-section">
          <label class="field">Custom event number <span class="hint">optional; leave blank to number it automatically</span>
            <input name="custom_id" placeholder="e.g. 2026/150" value="${esc(ev.custom_id || '')}" autocomplete="off">
          </label>
        </section>` : ''}

      <p class="error form-error" role="alert" hidden></p>
      <div class="form-bar">
        <button type="button" class="secondary cancel">Cancel</button>
        <button type="submit" class="save">Save event</button>
      </div>
    </form>`;

  const form = root.querySelector('form');
  const dayList = form.querySelector('.day-list');
  const errorBox = form.querySelector('.form-error');
  const field = (name) => form.querySelector(`[name=${name}]`);

  // ----- parts: When · date · time · venue · map link -----
  const addDayRow = (d = {}) => {
    const row = document.createElement('div');
    row.className = 'day';
    // Rows typed into the sheet by hand may lack a proper id: give them one.
    row.dataset.dayId = /^[0-9a-f]{8}$/.test(d.day_id || '') ? d.day_id : store.newShortId();
    row.innerHTML = `
      <div class="day-head"><span class="day-label"></span>
        <button type="button" class="link remove-day">Remove</button></div>
      <label class="field">Event name <span class="hint">optional, e.g. Haldi 1, Sangeet 1</span>
        <input name="day_name" value="${esc(d.day_name || '')}" autocomplete="off"></label>
      <label class="field">Date <input type="date" name="date" required value="${esc(d.date || '')}"></label>
      <div class="times">
        <label class="field">Start <span class="hint">optional</span><input type="time" name="start_time" value="${esc(d.start_time || '')}"></label>
        <label class="field">End <span class="hint">optional</span><input type="time" name="end_time" value="${esc(d.end_time || '')}"></label>
      </div>
      <div class="venue-box">
        <label class="field">Venue
          <input name="day_location" value="${esc(d.location || '')}" autocomplete="off" placeholder="Search or type a venue"></label>
        <ul class="suggestions" hidden></ul>
      </div>
      <label class="field">Google Maps link <span class="hint">optional; the exact spot, used for routes</span>
        <input name="day_map_link" type="url" inputmode="url" value="${esc(d.map_link || '')}" autocomplete="off" placeholder="https://maps.app.goo.gl/…"></label>
      <a class="link find-venue" target="_blank" rel="noopener">Find this venue on Google Maps to copy its link ›</a>`;
    row.querySelector('[name=day_name]').addEventListener('input', relabelDays);
    const venue = row.querySelector('[name=day_location]');
    const find = row.querySelector('.find-venue');
    const updateFind = () => {
      const q = venue.value.trim();
      find.hidden = !q;
      find.href = q ? mapsSearchUrl(q) : '#';
    };
    venue.addEventListener('input', updateFind);
    venue.addEventListener('venue-picked', updateFind);
    updateFind();
    wireVenue(row.querySelector('.venue-box'));
    row.querySelector('.remove-day').addEventListener('click', () => {
      row.remove();
      relabelDays();
      drawPicker();
    });
    dayList.appendChild(row);
    relabelDays();
    return row;
  };
  function relabelDays() {
    const rows = [...dayList.querySelectorAll('.day')];
    rows.forEach((r, i) => {
      const name = r.querySelector('[name=day_name]').value.trim();
      const base = rows.length > 1 ? `Event ${i + 1}` : 'Event';
      r.querySelector('.day-label').textContent = name ? `${base} · ${name}` : base;
      r.querySelector('.remove-day').hidden = rows.length === 1;
    });
  }

  // ----- multi-date picker: tap the dates an event runs on -----
  // Each tapped date gets a card copying the FIRST card's time, venue and map link.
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
    if (onDate.length > 1) return; // several parts that day: remove them one by one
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
        addDayRow({
          date, start_time: val('start_time'), end_time: val('end_time'),
          location: val('day_location'), map_link: val('day_map_link'),
        });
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
    const dates = cards().map(cardDate).filter(Boolean);
    addDayRow({ date: dates.length ? dates[dates.length - 1] : '' }).querySelector('[name=day_name]').focus();
  });

  // ----- Enter moves on, never saves -----
  // On a phone keyboard "Enter"/"Go" in a one-line field would submit the form
  // (= Save). Move to the next field instead; only the Save button saves.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    const fields = [...form.querySelectorAll('input, select, textarea')].filter((el) => !el.disabled && el.offsetParent !== null);
    const next = fields[fields.indexOf(e.target) + 1];
    if (next) next.focus();
    else e.target.blur();
  });

  // ----- Event by (client) and Event company -----
  wireClient(form.querySelector('[data-person=client]'));
  wireCompany(form.querySelector('[data-person=company]'));
  wireFromPhone(form);

  // ----- money -----
  const updateBalance = () => {
    const total = field('total_amount').value;
    const adv = field('advance_paid').value;
    form.querySelector('.balance').textContent = total === '' ? '' : `Balance due ${rupees(Number(total) - (adv === '' ? 0 : Number(adv)))}`;
  };
  ['total_amount', 'advance_paid'].forEach((n) => field(n).addEventListener('input', updateBalance));
  updateBalance();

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

    const dayRecords = [];
    for (const r of cards()) {
      const date = r.querySelector('[name=date]').value;
      if (!date) return fail('Every part of the event needs a date.', r.querySelector('[name=date]'));
      const start = r.querySelector('[name=start_time]').value;
      const link = r.querySelector('[name=day_map_link]').value.trim();
      if (link && !LINK_PATTERN.test(link)) {
        return fail('A Google Maps link should start with https://', r.querySelector('[name=day_map_link]'));
      }
      dayRecords.push({
        day_id: r.dataset.dayId,
        date,
        day_name: r.querySelector('[name=day_name]').value.trim(),
        all_day: !start,
        start_time: start,
        end_time: start ? r.querySelector('[name=end_time]').value : '',
        location: r.querySelector('[name=day_location]').value.trim(),
        map_link: link,
      });
    }

    const money = {};
    for (const n of ['advance_paid', 'travel_charges', 'total_amount']) {
      const v = field(n).value.trim();
      if (v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0)) return fail('Amounts must be numbers.', field(n));
      money[n] = v === '' ? '' : Number(v); // blank stays blank, never 0
    }

    let customId = '';
    if (isOwner && unnumbered) {
      customId = field('custom_id').value.trim();
      if (customId && !ID_PATTERN.test(customId)) return fail('A custom number must look like 2026/150.', field('custom_id'));
      if (customId && store.eventIdExists(customId)) return fail(`Event number ${customId} is already taken.`, field('custom_id'));
    }

    const newContacts = [];
    const clientName = field('client_name').value.trim();
    const clientPh = field('client_phone').value.trim();
    const company = field('organizer').value.trim();
    const companyPh = field('organizer_phone').value.trim();
    const clientId = linkContact({ name: clientName, phone: clientPh, company: '' }, newContacts);
    const companyId = linkContact({ name: company, phone: companyPh, company }, newContacts);

    const event = {
      event_id: existing ? existing.event_id : '',
      client_name: clientName,
      client_phone: clientPh,
      client_contact_id: clientId,
      organizer: company,
      organizer_phone: companyPh,
      organizer_contact_id: companyId,
      ...money,
      payment_status: field('payment_status').value,
      notes: field('notes').value.trim(),
      location: '', // venues live on each part now
      map_link: '',
    };
    if (customId) event.custom_id = customId;

    const res = store.saveEvent({ event, days: dayRecords, newContacts });
    if (!res.ok) return fail(res.error); // the form stays filled in: nothing is lost
    onSaved(res.id);
  });

  form.querySelector('.cancel').addEventListener('click', () => {
    if (onCancel) onCancel();
  });

  const del = form.querySelector('.delete');
  if (del) {
    del.addEventListener('click', () => {
      if (!confirm(`Delete "${store.titleFor(ev)}" (${displayId(ev.event_id)})? This removes it from the sheet too.`)) return;
      const res = store.deleteEvent(ev.event_id);
      if (!res.ok) return fail(res.error);
      onSaved(null);
    });
  }
}

/**
 * The contact a typed name + phone belongs to, so Contacts stays searchable.
 * A known phone links to that contact; a new phone makes a new contact; with
 * no phone, an exact name match links, otherwise nothing is created.
 */
function linkContact({ name, phone, company }, newContacts) {
  if (!name && !phone) return '';
  if (phone) {
    const known = store.findContactByPhone(phone)
      || newContacts.find((c) => store.phoneKey(c.phone) === store.phoneKey(phone));
    if (known) return known.contact_id;
    const c = { contact_id: store.newShortId(), name: name || phone, phone, email: '', company, notes: '' };
    newContacts.push(c);
    return c.contact_id;
  }
  const lower = name.toLowerCase();
  const match = store.listContacts().find((c) =>
    c.name.toLowerCase() === lower || (company && String(c.company || '').toLowerCase() === lower));
  return match ? match.contact_id : '';
}

/**
 * A tappable suggestions list under an input; pointerdown beats the blur.
 * show(items, render, addText): when addText is given, the list ends with
 * '+ Add "addText"', so a new name is always a deliberate choice and is never
 * swapped for a similar saved one.
 */
function suggestionList(list, input, onPick, onAdd = () => {}) {
  let items = [];
  const hide = () => { list.hidden = true; };
  input.addEventListener('blur', () => setTimeout(hide, 150));
  list.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    e.preventDefault();
    if (btn.classList.contains('add-new')) onAdd(input.value.trim());
    else onPick(items[Number(btn.dataset.i)]);
    hide();
  });
  return (next, render, addText = '') => {
    items = next;
    list.innerHTML = items.map((it, i) => `<li><button type="button" data-i="${i}">${render(it)}</button></li>`).join('')
      + (addText ? `<li><button type="button" class="add-new">+ Add “${esc(addText)}”</button></li>` : '');
    list.hidden = !items.length && !addText;
  };
}

/** Typed text that is not exactly one of the names: offer to add it as new. */
const addOption = (typed, names) => {
  const t = typed.trim();
  return t && !names.some((n) => n.toLowerCase() === t.toLowerCase()) ? t : '';
};

/** Client: type the name and number. Search is offered, never required. */
function wireClient(box) {
  const nameIn = box.querySelector('[name=client_name]');
  const phoneIn = box.querySelector('[name=client_phone]');
  const known = box.querySelector('.known');
  const show = suggestionList(box.querySelector('.suggestions'), nameIn, (c) => {
    nameIn.value = c.name;
    phoneIn.value = c.phone || '';
    noteKnown();
  });

  const noteKnown = () => {
    const c = store.findContactByPhone(phoneIn.value);
    known.hidden = !c;
    known.textContent = c ? `Saved contact: ${c.name}${c.company ? ` · ${c.company}` : ''}` : '';
  };

  const search = () => {
    const q = nameIn.value.trim().toLowerCase();
    if (q.length < 2) return show([], () => '');
    const matches = store.listContacts()
      .filter((c) => [c.name, c.phone].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 5);
    if (!matches.length) return show([], () => ''); // nothing similar: just keep typing
    show(matches, (c) => `${esc(c.name)} <span class="hint">${esc([c.phone, c.company].filter(Boolean).join(' · '))}</span>`,
      addOption(nameIn.value, matches.map((c) => c.name)));
  };
  nameIn.addEventListener('input', search);
  nameIn.addEventListener('focus', search);

  // A number already in the app fills the name in (if it is still empty).
  phoneIn.addEventListener('input', () => {
    const c = store.findContactByPhone(phoneIn.value);
    if (c && !nameIn.value.trim()) nameIn.value = c.name;
    noteKnown();
  });
  noteKnown();
}

// ----- phone contacts (Contact Picker: Android Chrome; hidden where unsupported) -----

export const canPickContacts = () =>
  typeof navigator !== 'undefined' && navigator.contacts && typeof navigator.contacts.select === 'function';

/** Opens the phone's contact picker: [{ name, phone }], [] if cancelled. */
export async function pickPhoneContacts(multiple = false) {
  if (!canPickContacts()) return [];
  try {
    const picked = await navigator.contacts.select(['name', 'tel'], { multiple });
    return (picked || []).map((c) => ({
      name: String((c.name || [])[0] || '').trim(),
      phone: String((c.tel || [])[0] || '').replace(/[^\d+ ]/g, '').replace(/\s+/g, ' ').trim(),
    })).filter((c) => c.name || c.phone);
  } catch (err) {
    return []; // cancelled, or the picker is already open
  }
}

/** "From phone contacts": fills the client's name and phone, or the company's phone. */
function wireFromPhone(form) {
  if (!canPickContacts()) return;
  form.querySelectorAll('.from-phone').forEach((btn) => {
    btn.hidden = false;
    btn.addEventListener('click', async () => {
      const [c] = await pickPhoneContacts(false);
      if (!c) return;
      const box = form.querySelector(`[data-person=${btn.dataset.for}]`);
      const [nameIn, phoneIn] = box.querySelectorAll('input');
      if (c.name && (btn.dataset.for === 'client' || !nameIn.value.trim())) nameIn.value = c.name;
      if (c.phone) phoneIn.value = c.phone;
      phoneIn.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

/**
 * Company: earlier companies are offered below as you type; tapping one fills
 * its phone. Typing a company's exact name fills its phone too. Anything else
 * stays exactly as typed ('+ Add "ABD Evenings"' even when "ABD events" exists).
 */
function wireCompany(box) {
  const nameIn = box.querySelector('[name=organizer]');
  const phoneIn = box.querySelector('[name=organizer_phone]');
  const known = box.querySelector('.known');
  const companies = store.listCompanies();
  let lastAuto = ''; // a phone we filled in, which picking another company may replace

  const fill = (co) => {
    nameIn.value = co.name;
    if (!phoneIn.value.trim() || phoneIn.value === lastAuto) {
      phoneIn.value = co.phone || '';
      lastAuto = phoneIn.value;
    }
    known.hidden = false;
    known.textContent = `Used before${co.phone ? `: ${co.phone}` : ''}`;
  };
  const clearAuto = () => {
    if (lastAuto && phoneIn.value === lastAuto) phoneIn.value = '';
    lastAuto = '';
    known.hidden = true;
  };
  const show = suggestionList(box.querySelector('.suggestions'), nameIn, fill, () => {
    clearAuto();
    known.hidden = false;
    known.textContent = 'New company';
  });

  const search = () => {
    const q = nameIn.value.trim().toLowerCase();
    const matches = q
      ? companies.filter((co) => co.name.toLowerCase().includes(q)).slice(0, 5)
      : companies.slice(0, 5);
    show(matches, (co) => `${esc(co.name)}${co.phone ? ` <span class="hint">${esc(co.phone)}</span>` : ''}`,
      addOption(nameIn.value, companies.map((co) => co.name)));
    const exact = companies.find((co) => co.name.toLowerCase() === q);
    if (exact) fill(exact);
    else clearAuto();
  };
  nameIn.addEventListener('input', search);
  nameIn.addEventListener('focus', search);
  phoneIn.addEventListener('input', () => { lastAuto = ''; });
}

/** Venue: places used before are offered as you type; picking one fills its map link. */
function wireVenue(box) {
  const venueIn = box.querySelector('[name=day_location]');
  const linkIn = box.closest('.day').querySelector('[name=day_map_link]');
  let lastAuto = ''; // a link we filled in from a picked venue
  let picked = '';
  const dropAuto = () => {
    if (lastAuto && linkIn.value === lastAuto) linkIn.value = '';
    lastAuto = '';
  };
  const fill = (v) => {
    venueIn.value = v.name;
    picked = v.name;
    if (!linkIn.value.trim() || linkIn.value === lastAuto) {
      linkIn.value = v.link || '';
      lastAuto = linkIn.value;
    }
    venueIn.dispatchEvent(new Event('venue-picked', { bubbles: true }));
  };
  const show = suggestionList(box.querySelector('.suggestions'), venueIn, fill, dropAuto);
  const search = () => {
    // Typing a different venue takes away the link that came with the picked one.
    if (venueIn.value.trim() !== picked) dropAuto();
    const q = venueIn.value.trim().toLowerCase();
    if (!q) return show([], () => '');
    const venues = store.listVenues();
    const matches = venues.filter((v) => v.name.toLowerCase().includes(q)).slice(0, 5);
    if (!matches.length) return show([], () => '');
    show(matches, (v) => `${esc(v.name)}${v.link ? ' <span class="hint">· on Maps</span>' : ''}`,
      addOption(venueIn.value, venues.map((v) => v.name)));
  };
  venueIn.addEventListener('input', search);
  venueIn.addEventListener('focus', search);
  linkIn.addEventListener('input', () => { lastAuto = ''; });
}
