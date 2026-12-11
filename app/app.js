// Controller: session gate, hash router, list views, header sync status.
import * as store from './store.js';
import { renderEventForm, canPickContacts, pickPhoneContacts } from './form.js';
import { renderMonth } from './calendar.js';

import { esc, rupees, dateRange, displayId, isTmpId, todayIso, parseIso, time12, mapsSearchUrl, mapsDirectionsUrl, isCoords } from './format.js';

// The app's version: 1.0.0 is V1. Small fixes 1.0.1, small features 1.1.0.
// Shown in the menu; bump it together with CACHE_VERSION in sw.js.
const APP_VERSION = '1.0.0';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const statusEl = document.getElementById('sync-status');
const roleEl = document.getElementById('role');
const menuBtnEl = document.getElementById('menu-btn');

// ---------- passcode screen ----------

function renderPasscode() {
  nav.hidden = true;
  menuBtnEl.hidden = true;
  statusEl.hidden = true;
  main.innerHTML = `
    <form class="passcode" autocomplete="off">
      <h2>Enter your passcode</h2>
      <p class="hint">Once per phone. It decides what you can do.</p>
      <input id="passcode" type="password" autocapitalize="off" spellcheck="false" required>
      <button type="submit">Enter</button>
      <p class="status" role="status" aria-live="polite"></p>
    </form>`;
  const form = main.querySelector('form');
  const out = form.querySelector('.status');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const passcode = form.querySelector('#passcode').value.trim();
    if (!passcode) return;
    out.textContent = 'Checking…';
    try {
      const res = await store.callApi('ping', { passcode });
      if (!res.ok) {
        out.textContent = res.message || 'Rejected.';
        return;
      }
      if (!store.setSession(passcode, res.role)) {
        out.textContent = 'This phone would not store the passcode. Is private browsing on?';
        return;
      }
      location.hash = '#/events';
      start();
    } catch (err) {
      out.textContent = `Could not reach the server. ${err.message}`;
    }
  });
}

// ---------- events list ----------

/** "3 days" when a booking runs over several dates (its title already names the parts). */
function partsLabel(e) {
  const dates = new Set(store.daysFor(e.event_id).map((d) => d.date)).size;
  return dates > 1 ? `${dates} days` : '';
}

function eventRow(e) {
  // Title line: "Haldi 1 + Sangeet 1 · Shaswat Mishra"; the company goes underneath.
  const title = store.titleFor(e);
  const client = e.client_name && e.client_name !== title ? e.client_name : '';
  const who = e.organizer || '';
  const parts = partsLabel(e);
  const firstPart = store.daysFor(e.event_id)[0];
  const where = (firstPart && firstPart.location) || e.location || '';
  return `
    <li>
      <a class="event-row ${e._error ? 'has-error' : ''}" href="#/event/${encodeURIComponent(e.event_id)}">
        <span class="when">${esc(dateRange(e.first_date, e.last_date))}${parts ? ` · ${esc(parts)}` : ''}</span>
        <span class="name">${esc(title)}${client ? ` · ${esc(client)}` : ''}</span>
        ${who ? `<span class="who">${esc(who)}</span>` : ''}
        ${where ? `<span class="where">${esc(where)}</span>` : ''}
        <span class="meta">
          <span class="id ${isTmpId(e.event_id) ? 'unnumbered' : ''}">${esc(displayId(e.event_id))}</span>
        </span>
        ${e._error ? `<span class="error">Not synced: ${esc(e._error)}</span>` : ''}
      </a>
    </li>`;
}

// Calendar state survives re-renders (e.g. when a sync lands).
const PAST_STEP = 10; // Home's Past tab shows the latest 10, then 10 more per tap
const cal = { month: todayIso().slice(0, 7), selected: todayIso(), tab: 'upcoming', scroll: 0, pastLimit: PAST_STEP };

/** Upcoming soonest first; past most recent first. Optional text filter. */
function splitEvents(query = '') {
  const today = todayIso();
  const q = query.trim().toLowerCase();
  const all = store.listEvents().filter((e) => !q || [
    store.titleFor(e), e.client_name, e.organizer, e.event_id,
    ...store.daysFor(e.event_id).map((d) => d.location),
  ].some((v) => String(v || '').toLowerCase().includes(q)));
  return {
    all,
    upcoming: all.filter((e) => (e.last_date || e.first_date) >= today).sort((a, b) => a.first_date.localeCompare(b.first_date)),
    past: all.filter((e) => (e.last_date || e.first_date) < today).sort((a, b) => b.first_date.localeCompare(a.first_date)),
  };
}

/** Upcoming | Past tabs over one list. `scroll` makes it a fixed-height scrolling box. */
function listPanel({ upcoming, past }, tab, { scroll, pastLimit = Infinity }) {
  const all = tab === 'past' ? past : upcoming;
  const items = tab === 'past' ? past.slice(0, pastLimit) : upcoming;
  const left = all.length - items.length;
  const empty = tab === 'past' ? 'No past events.' : 'Nothing coming up.';
  return `
    <section class="list-panel">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" data-tab="upcoming" aria-selected="${tab !== 'past'}">Upcoming <span class="count">${upcoming.length}</span></button>
        <button type="button" role="tab" data-tab="past" aria-selected="${tab === 'past'}">Past <span class="count">${past.length}</span></button>
      </div>
      <div class="${scroll ? 'list-scroll' : 'list-plain'}">
        ${items.length ? `<ul class="events">${items.map(eventRow).join('')}</ul>` : `<p class="empty">${empty}</p>`}
        ${left > 0 ? `<button type="button" class="secondary show-more">Show ${Math.min(PAST_STEP, left)} more <span class="hint">(${left} older)</span></button>` : ''}
      </div>
    </section>`;
}

/** { "2026-12-14": [{ label, eventId, time, venue, unsynced }] } from every event part. */
function partsByDate() {
  const out = {};
  for (const e of store.listEvents()) {
    for (const d of store.daysFor(e.event_id)) {
      (out[d.date] = out[d.date] || []).push({
        label: d.day_name || store.titleFor(e),
        eventName: store.titleFor(e),
        client: e.client_name || '',
        partName: d.day_name,
        eventId: e.event_id,
        time: d.start_time,
        endTime: d.end_time,
        venue: d.location || e.location,
        unsynced: isTmpId(e.event_id),
      });
    }
  }
  // An event typed into the sheet with no Event Days row still gets a pill.
  for (const e of store.listEvents()) {
    if (!e.first_date || store.daysFor(e.event_id).length) continue;
    (out[e.first_date] = out[e.first_date] || []).push({
      label: store.titleFor(e), eventName: store.titleFor(e), client: e.client_name || '', partName: '', eventId: e.event_id,
      time: '', endTime: '', venue: e.location, unsynced: isTmpId(e.event_id),
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  return out;
}

const dayTitle = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

function renderEvents() {
  const lists = splitEvents();
  const byDate = partsByDate();
  const dayParts = byDate[cal.selected] || [];

  main.innerHTML = `
    <section class="calendar"></section>
    <section class="day-agenda">
      <h2>${esc(dayTitle.format(parseIso(cal.selected)))}</h2>
      ${dayParts.length ? `<ul class="agenda">${dayParts.map((p) => `
        <li><a href="#/event/${encodeURIComponent(p.eventId)}">
          <span class="time">${p.time ? esc(time12(p.time)) : 'All day'}</span>
          <span class="what"><span class="line"><strong>${esc(p.partName || p.eventName)}</strong>${p.client ? ` · ${esc(p.client)}` : ''}</span>
            ${p.venue ? `<span class="hint">${esc(p.venue)}</span>` : ''}</span>
        </a></li>`).join('')}</ul>` : '<p class="hint">Nothing on this day.</p>'}
      <a class="button secondary add-on-day" href="#/add/${cal.selected}">+ Add event on this day</a>
    </section>
    ${lists.all.length ? listPanel(lists, cal.tab, { scroll: true, pastLimit: cal.pastLimit })
    : '<p class="empty">No events yet. Tap a day, then “Add event on this day”.</p>'}`;

  // The list scrolls inside its own box; keep its place across re-renders.
  const box = main.querySelector('.list-scroll');
  if (box) {
    box.scrollTop = cal.scroll;
    box.addEventListener('scroll', () => { cal.scroll = box.scrollTop; }, { passive: true });
  }
  main.querySelectorAll('.list-panel [data-tab]').forEach((b) => b.addEventListener('click', () => {
    cal.tab = b.dataset.tab;
    cal.scroll = 0;
    cal.pastLimit = PAST_STEP;
    renderEvents();
  }));
  const more = main.querySelector('.list-panel .show-more');
  if (more) more.addEventListener('click', () => {
    cal.pastLimit += PAST_STEP;
    renderEvents(); // keeps the box's scroll position, so the new rows appear below
  });

  renderMonth(main.querySelector('.calendar'), {
    month: cal.month,
    selected: cal.selected,
    partsByDate: byDate,
    onSelect: (date) => {
      cal.selected = date;
      cal.month = date.slice(0, 7);
      renderEvents();
    },
    onMonth: (month) => {
      cal.month = month;
      renderEvents();
    },
  });
}

// ---------- all events (side menu) ----------

const allView = { tab: 'upcoming', query: '' };

function renderAllEvents() {
  main.innerHTML = `
    <h2>All events</h2>
    <input class="search" type="search" placeholder="Search event, client, company, venue or number" autocomplete="off" value="${esc(allView.query)}">
    <div class="all-list"></div>`;
  const input = main.querySelector('.search');
  const box = main.querySelector('.all-list');
  const draw = () => {
    box.innerHTML = listPanel(splitEvents(allView.query), allView.tab, { scroll: false });
    box.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      allView.tab = b.dataset.tab;
      draw();
    }));
  };
  input.addEventListener('input', () => { allView.query = input.value; draw(); });
  draw();
}

// ---------- phone numbers: always tappable ----------

const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

/** A phone number as a link that opens the phone's dialer. */
function phoneLink(phone, cls = 'tel') {
  return phone ? `<a class="${cls}" href="${esc(telHref(phone))}">${esc(phone)}</a>` : '';
}

// ---------- event page (read-only) ----------

/** On the event page a person's name dials them: tap -> the phone's call prompt. */
function personLink(name, phone) {
  if (!phone) return esc(name);
  return `<a class="tel person" href="${esc(telHref(phone))}">${esc(name)}<br><span class="hint">${esc(phone)}</span></a>`;
}

function callButton(name, phone, role) {
  if (!phone) return '';
  return `<a class="button call" href="${esc(telHref(phone))}">Call ${esc(name || phone)} <span class="hint">${esc(role)}</span></a>`;
}

/** Client and company as shown on the event page: typed phone first, else the linked contact's. */
function people(e) {
  const contactPhone = (id) => (id && store.getContact(id)?.phone) || '';
  return {
    client: { name: e.client_name || store.getContact(e.client_contact_id)?.name || '', phone: e.client_phone || contactPhone(e.client_contact_id) },
    company: { name: e.organizer || '', phone: e.organizer_phone || contactPhone(e.organizer_contact_id) },
  };
}

/** Where a part happens: its venue name, and where tapping it goes. */
function venueOf(d, e) {
  const name = d.location || e.location || '';
  const link = d.map_link || (!d.location && e.map_link) || '';
  return { name, link, href: link || (name ? mapsSearchUrl(name) : '') };
}

function renderEventDetail(id) {
  const e = store.getEvent(id);
  if (!e) {
    main.innerHTML = '<p class="empty">This event is not on this phone any more. <a href="#/events">Back to events</a></p>';
    return;
  }
  const parts = store.daysFor(e.event_id);
  const { client, company } = people(e);
  const calls = [callButton(client.name, client.phone, 'client'),
    company.phone && company.phone !== client.phone ? callButton(company.name, company.phone, 'company') : ''].join('');
  const row = (label, value) => (value ? `<div class="kv"><span>${esc(label)}</span><span>${value}</span></div>` : '');
  const anyVenue = parts.some((d) => venueOf(d, e).name || venueOf(d, e).link);

  main.innerHTML = `
    <a class="back" href="#/events">‹ Events</a>
    <article class="event-detail">
      <p class="event-id ${isTmpId(e.event_id) ? 'unnumbered' : ''}">${esc(displayId(e.event_id))}</p>
      <h2 class="title">${esc(store.titleFor(e))}</h2>
      <p class="when">${esc(dateRange(e.first_date, e.last_date))}</p>
      ${e._error ? `<p class="error">Not synced: ${esc(e._error)}</p>` : ''}
      ${calls ? `<div class="calls">${calls}</div>` : ''}

      <h3>Event</h3>
      <ul class="parts">${parts.map((d) => {
        const v = venueOf(d, e);
        // The route button sits top-right, well away from the venue row at the
        // bottom, so tapping a short venue name never starts a route by mistake.
        return `<li>
          <div class="part-head">
            <strong>${esc(d.day_name || 'Event')}</strong>
            ${v.name || v.link ? fromHomeButton(v) : ''}
          </div>
          <span>${esc(dateRange(d.date, d.date))} · ${d.start_time ? esc(time12(d.start_time) + (d.end_time ? ` – ${time12(d.end_time)}` : '')) : 'All day'}</span>
          ${v.href ? `<a class="venue" href="${esc(v.href)}" target="_blank" rel="noopener"><span>${esc(v.name || 'Open in Google Maps')}</span><span class="venue-go" aria-hidden="true">Map ›</span></a>` : ''}
        </li>`;
      }).join('')}</ul>
      ${anyVenue ? homeLine() : ''}

      <h3>Event by</h3>
      ${row('Client', client.name || client.phone ? personLink(client.name || client.phone, client.phone) : '<span class="hint">Not entered</span>')}
      ${company.name || company.phone ? row('Event company', personLink(company.name || company.phone, company.phone)) : row('Event company', '<span class="hint">Direct booking</span>')}

      <h3>Money</h3>
      ${row('Total', esc(rupees(e.total_amount)))}
      ${row('Advance paid', esc(rupees(e.advance_paid)))}
      ${row('Travel charges', esc(rupees(e.travel_charges)))}
      ${row('Balance due', `<strong>${esc(rupees(e.balance_due))}</strong>`)}
      ${row('Payment', esc(e.payment_status || 'Pending'))}

      ${e.notes ? `<h3>Notes</h3><p class="notes">${esc(e.notes)}</p>` : ''}

      <a class="button edit" href="#/edit/${encodeURIComponent(e.event_id)}">Edit event</a>
    </article>`;
}

// ---------- home -> venue directions ----------

/** Where routes start: what the home Maps link points at, else the typed address. */
function homePlace() {
  return store.placeForLink(store.getHomeLink()) || store.getHome();
}

function fromHomeButton(v) {
  const origin = homePlace();
  const destination = store.placeForLink(v.link) || v.name;
  if (!destination) return '';
  return origin
    ? `<a class="button secondary route" href="${esc(mapsDirectionsUrl(origin, destination))}" target="_blank" rel="noopener">Route ↗</a>`
    : '<a class="button secondary route" href="#/settings">Route ↗</a>';
}

function homeLine() {
  const home = store.getHome();
  const link = store.getHomeLink();
  if (!home && !link) {
    return '<div class="home-line"><span class="hint">Set your home once to get routes.</span> <a class="link" href="#/settings">Set home</a></div>';
  }
  return `<div class="home-line"><span class="hint">Routes start from home${home ? `: ${esc(home)}` : ''}</span> <a class="link" href="#/settings">Change</a></div>`;
}

/** Settings › Home location: an address and the home's Google Maps link. */
function renderSettings(saved = false) {
  const home = store.getHome();
  const link = store.getHomeLink();
  const place = store.placeForLink(link);
  const status = !link ? ''
    : place ? (isCoords(place) ? '✓ Routes start from the exact spot in your Maps link.' : `✓ Routes start from your Maps link: <strong>${esc(place)}</strong>`)
    : store.linkStatus(link) === 'pending' ? 'Reading your Maps link…'
    : 'Could not read this Maps link yet; routes start from the address until it can be read.';
  main.innerHTML = `
    <a class="back" href="#/events">‹ Home</a>
    <form class="settings-form" novalidate>
      <h2>Home location</h2>
      <p class="hint">Where “Route ↗” on an event starts from. Saved on this phone only.</p>
      <label class="field">Google Maps link
        <input name="home_link" type="url" inputmode="url" autocomplete="off" placeholder="https://maps.app.goo.gl/…" value="${esc(link)}">
      </label>
      <p class="hint">In Google Maps, open your home, tap Share, then Copy link, and paste it here.</p>
      <label class="field">Address <span class="hint">optional, a name for it</span>
        <input name="home" type="text" autocomplete="street-address" placeholder="e.g. Saheed Nagar, Bhubaneswar" value="${esc(home)}">
      </label>
      ${status ? `<p class="link-status">${status}</p>` : ''}
      ${saved ? '<p class="saved" role="status">Saved.</p>' : ''}
      <p class="error" role="alert" hidden></p>
      <div class="actions"><button type="submit">Save home</button></div>
    </form>`;
  const form = main.querySelector('form');
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const err = form.querySelector('.error');
    const newLink = form.elements.home_link.value.trim();
    if (newLink && !/^https?:\/\//i.test(newLink)) {
      err.textContent = 'Paste a Google Maps link (it starts with https://)';
      err.hidden = false;
      return;
    }
    if (!store.setHome(form.elements.home.value, newLink)) {
      err.textContent = 'Could not save the home location on this phone.';
      err.hidden = false;
      return;
    }
    renderSettings(true);
    if (newLink) store.sync(); // the endpoint reads share links
  });
}

// ---------- contacts ----------

let importNote = ''; // survives the re-render that the sync after an import causes

function renderContacts() {
  main.innerHTML = `
    <div class="page-head">
      <h2>Contacts</h2>
      ${canPickContacts() ? '<button type="button" class="secondary import-contacts">Import from phone</button>' : ''}
    </div>
    <p class="hint import-result" role="status" ${importNote ? '' : 'hidden'}>${esc(importNote)}</p>
    <input class="search" type="search" placeholder="Search name, company or phone" autocomplete="off">
    <ul class="contacts"></ul>`;
  const input = main.querySelector('.search');
  const importBtn = main.querySelector('.import-contacts');
  if (importBtn) importBtn.addEventListener('click', async () => {
    const picked = await pickPhoneContacts(true);
    if (!picked.length) return;
    let added = 0; let known = 0;
    for (const c of picked) {
      if (!c.name || (c.phone && store.findContactByPhone(c.phone))) { known += 1; continue; }
      const res = store.saveContact({ contact_id: store.newShortId(), name: c.name, phone: c.phone, email: '', company: '', notes: '' });
      if (res.ok) added += 1;
    }
    importNote = `Added ${added} contact${added === 1 ? '' : 's'}${known ? ` · ${known} already saved or without a name` : ''}.`;
    const out = main.querySelector('.import-result');
    out.hidden = false;
    out.textContent = importNote;
    draw();
    if (added) store.sync();
  });
  const list = main.querySelector('.contacts');
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const items = store.listContacts().filter((c) =>
      !q || [c.name, c.company, c.phone, c.email].some((v) => String(v || '').toLowerCase().includes(q)));
    list.innerHTML = items.length
      ? items.map((c) => `
          <li class="contact-item">
            <a class="contact-row" href="#/contact/${encodeURIComponent(c.contact_id)}">
              <span class="name">${esc(c.name)}</span>
              ${c.company ? `<span class="hint">${esc(c.company)}</span>` : ''}
            </a>
            ${c.phone ? `<a class="button call-sm" href="${esc(telHref(c.phone))}" aria-label="Call ${esc(c.name)}">Call</a>` : ''}
          </li>`).join('')
      : `<p class="empty">${q ? 'No match.' : 'No contacts yet. They are added from the event form' + (canPickContacts() ? ' or Import from phone.' : '.')}</p>`;
  };
  input.addEventListener('input', draw);
  draw();
}

function renderContact(id, editing = false) {
  const c = store.getContact(id);
  if (!c) {
    main.innerHTML = '<p class="empty">Contact not found. <a href="#/contacts">Back</a></p>';
    return;
  }
  const events = store.listEvents()
    .filter((e) => e.organizer_contact_id === id || e.client_contact_id === id)
    .sort((a, b) => b.first_date.localeCompare(a.first_date));
  const eventsHtml = `
    <section>
      <h2>Events</h2>
      ${events.length ? `<ul class="events">${events.map(eventRow).join('')}</ul>` : '<p class="empty">No events linked to this contact.</p>'}
    </section>`;
  const row = (label, value) => (value ? `<div class="kv"><span>${esc(label)}</span><span>${value}</span></div>` : '');

  if (!editing) {
    main.innerHTML = `
      <a class="back" href="#/contacts">‹ Contacts</a>
      <article class="event-detail">
        <h2 class="title">${esc(c.name)}</h2>
        ${c.company ? `<p class="when">${esc(c.company)}</p>` : ''}
        ${c.phone ? `<div class="calls"><a class="button call" href="${esc(telHref(c.phone))}">Call ${esc(c.phone)}</a></div>` : ''}
        ${row('Phone', phoneLink(c.phone))}
        ${row('Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')}
        ${c.notes ? `<h3>Notes</h3><p class="notes">${esc(c.notes)}</p>` : ''}
        <button type="button" class="secondary edit-contact">Edit contact</button>
      </article>
      ${eventsHtml}`;
    main.querySelector('.edit-contact').addEventListener('click', () => renderContact(id, true));
    return;
  }

  main.innerHTML = `
    <a class="back" href="#/contact/${encodeURIComponent(id)}">‹ ${esc(c.name)}</a>
    <form class="contact-form" novalidate>
      <h2>Edit contact</h2>
      <label class="field">Name <input name="name" required value="${esc(c.name)}"></label>
      <label class="field">Phone <input name="phone" type="tel" inputmode="tel" value="${esc(c.phone)}"></label>
      <label class="field">Email <input name="email" type="email" inputmode="email" value="${esc(c.email)}"></label>
      <label class="field">Company <input name="company" value="${esc(c.company)}"></label>
      <label class="field">Notes <textarea name="notes" rows="2">${esc(c.notes)}</textarea></label>
      <p class="error" role="alert" hidden></p>
      <div class="actions"><button type="submit">Save contact</button></div>
    </form>`;
  const form = main.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (n) => form.querySelector(`[name=${n}]`).value.trim();
    const err = form.querySelector('.error');
    if (!val('name')) {
      err.textContent = 'A contact needs a name.';
      err.hidden = false;
      return;
    }
    const res = store.saveContact({
      contact_id: id, name: val('name'), phone: val('phone'), email: val('email'),
      company: val('company'), notes: val('notes'),
    });
    if (!res.ok) {
      err.textContent = res.error;
      err.hidden = false;
      return;
    }
    store.sync();
    renderContact(id);
  });
}

// ---------- venues (the sheet's Venues tab) ----------

const venueHref = (name) => `#/venue/${encodeURIComponent(name)}`;

function renderVenues() {
  main.innerHTML = `
    <div class="page-head">
      <h2>Venues</h2>
      <a class="button secondary" href="#/venues/new">+ New venue</a>
    </div>
    <input class="search" type="search" placeholder="Search venues" autocomplete="off">
    <ul class="contacts venues"></ul>`;
  const input = main.querySelector('.search');
  const list = main.querySelector('.venues');
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const items = store.listSheetVenues().filter((v) =>
      !q || [v.venue, v.notes].some((x) => String(x || '').toLowerCase().includes(q)));
    list.innerHTML = items.length
      ? items.map((v) => `
          <li class="contact-item">
            <a class="contact-row" href="${esc(venueHref(v.venue))}">
              <span class="name">${esc(v.venue)}</span>
              <span class="hint">${v.map_link ? 'On Maps' : 'No Maps link yet'}</span>
            </a>
            ${v.map_link ? `<a class="button call-sm" href="${esc(v.map_link)}" target="_blank" rel="noopener" aria-label="Open ${esc(v.venue)} in Maps">Map</a>` : ''}
          </li>`).join('')
      : `<p class="empty">${q ? 'No match.' : 'No venues yet. Venues you use in events are added here.'}</p>`;
  };
  input.addEventListener('input', draw);
  draw();
}

function renderVenue(name, editing = false) {
  const isNew = name === '';
  const v = isNew ? { venue: '', map_link: '', notes: '' } : store.getVenue(name);
  if (!v) {
    main.innerHTML = '<p class="empty">Venue not found. <a href="#/venues">Back</a></p>';
    return;
  }

  if (!editing && !isNew) {
    const days = store.daysAtVenue(v.venue);
    const rows = days.map((d) => {
      const e = store.getEvent(d.event_id);
      if (!e) return '';
      return `<li><a class="event-row" href="#/event/${encodeURIComponent(e.event_id)}">
        <span class="name">${esc(d.day_name || store.titleFor(e))}${e.client_name ? ` · ${esc(e.client_name)}` : ''}</span>
        <span class="hint">${esc(dateRange(d.date))}</span></a></li>`;
    }).join('');
    main.innerHTML = `
      <a class="back" href="#/venues">‹ Venues</a>
      <article class="event-detail">
        <h2 class="title">${esc(v.venue)}</h2>
        <div class="calls">
          <a class="button" href="${esc(v.map_link || mapsSearchUrl(v.venue))}" target="_blank" rel="noopener">${v.map_link ? 'Open in Maps' : 'Search on Maps'}</a>
          ${fromHomeButton({ name: v.venue, link: v.map_link })}
        </div>
        ${v.map_link ? '' : '<p class="hint">No Maps link yet. Edit to add one.</p>'}
        ${v.notes ? `<h3>Notes</h3><p class="notes">${esc(v.notes)}</p>` : ''}
        <button type="button" class="secondary edit-venue">Edit venue</button>
      </article>
      <section>
        <h2>Events here</h2>
        ${rows ? `<ul class="events">${rows}</ul>` : '<p class="empty">No events at this venue yet.</p>'}
      </section>`;
    main.querySelector('.edit-venue').addEventListener('click', () => renderVenue(v.venue, true));
    return;
  }

  main.innerHTML = `
    <a class="back" href="${isNew ? '#/venues' : esc(venueHref(v.venue))}">‹ ${isNew ? 'Venues' : esc(v.venue)}</a>
    <form class="contact-form venue-form" novalidate>
      <h2>${isNew ? 'New venue' : 'Edit venue'}</h2>
      <label class="field">Name <input name="venue" required value="${esc(v.venue)}" autocomplete="off"></label>
      <label class="field">Google Maps link <span class="hint">paste from Maps › Share</span>
        <input name="map_link" type="url" inputmode="url" value="${esc(v.map_link)}" placeholder="https://maps.app.goo.gl/..." autocomplete="off">
      </label>
      <a class="link find-on-maps" href="#" target="_blank" rel="noopener">Find this venue on Google Maps</a>
      <label class="field">Notes <textarea name="notes" rows="2">${esc(v.notes)}</textarea></label>
      <p class="error" role="alert" hidden></p>
      <div class="actions"><button type="submit">Save venue</button></div>
    </form>`;
  const form = main.querySelector('form');
  const nameIn = form.querySelector('[name=venue]');
  const find = form.querySelector('.find-on-maps');
  const updateFind = () => { find.href = mapsSearchUrl(nameIn.value.trim() || 'venue'); };
  nameIn.addEventListener('input', updateFind);
  updateFind();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (n) => form.querySelector(`[name=${n}]`).value.trim();
    const err = form.querySelector('.error');
    const res = store.saveVenue({ was: isNew ? '' : v.venue, venue: val('venue'), map_link: val('map_link'), notes: val('notes') });
    if (!res.ok) {
      err.textContent = res.error;
      err.hidden = false;
      return;
    }
    store.sync();
    if (location.hash === venueHref(res.venue)) renderVenue(res.venue);
    else location.hash = venueHref(res.venue);
  });
}

// ---------- router ----------

function route() {
  if (!store.getPasscode() || !store.getRole()) {
    renderPasscode();
    return;
  }
  const [, view, param] = location.hash.match(/^#\/([^/]*)\/?(.*)$/) || [];
  // On the add/edit form the bottom bar is the form's own Cancel / Save, so
  // "+ Add" is never mistaken for Save.
  const inForm = view === 'add' || view === 'edit';
  nav.hidden = inForm;
  menuBtnEl.hidden = inForm;
  document.body.classList.toggle('in-form', inForm);
  const id = param ? decodeURIComponent(param) : '';
  const v = view || 'events';
  const tab = v === 'event' || v === 'edit' ? 'events' : v === 'contact' ? 'contacts' : v === 'venue' ? 'venues' : v;
  document.querySelectorAll('#nav a, #drawer a').forEach((a) => {
    a.classList.toggle('active', a.dataset.view === tab);
  });
  closeDrawer();
  if (v !== 'contacts') importNote = '';
  window.scrollTo(0, 0);

  // After a save, show the event; after a delete, the calendar.
  const afterSave = (savedId) => {
    location.hash = savedId ? `#/event/${encodeURIComponent(savedId)}` : '#/events';
    store.sync();
  };

  switch (view) {
    case 'add':
      renderEventForm(main, {
        eventId: null, role: store.getRole(), onSaved: afterSave, onCancel: () => { location.hash = "#/events"; },
        defaultDate: /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : '',
      });
      break;
    case 'event':
      renderEventDetail(id);
      break;
    case 'edit':
      renderEventForm(main, {
        eventId: id, role: store.getRole(), onSaved: afterSave,
        onCancel: () => { location.hash = `#/event/${encodeURIComponent(id)}`; },
      });
      break;
    case 'all':
      renderAllEvents();
      break;
    case 'settings':
      renderSettings();
      break;
    case 'contacts':
      renderContacts();
      break;
    case 'contact':
      renderContact(id);
      break;
    case 'venues':
      if (id === 'new') renderVenue('', true);
      else renderVenues();
      break;
    case 'venue':
      renderVenue(id);
      break;
    default:
      if (location.hash !== '#/events') {
        history.replaceState(null, '', '#/events');
      }
      renderEvents();
  }
}

// List views re-render when a sync lands; forms never do (she may be typing).
function refreshIfListView() {
  const [, view = 'events', param] = location.hash.match(/^#\/([^/]*)\/?(.*)$/) || [];
  if (view === 'events') renderEvents();
  else if (view === 'all' && !main.querySelector('.search:focus')) renderAllEvents();
  else if (view === 'settings' && !main.querySelector('form :focus')) renderSettings();
  else if (view === 'event') {
    // A tmp- id may just have been numbered: move the URL to the real one.
    const e = store.getEvent(decodeURIComponent(param));
    if (e && e.event_id !== decodeURIComponent(param)) history.replaceState(null, '', `#/event/${encodeURIComponent(e.event_id)}`);
    renderEventDetail(e ? e.event_id : decodeURIComponent(param));
  }
  else if (view === 'contacts' && !main.querySelector('.search:focus')) renderContacts();
  else if (view === 'venues' && !param && !main.querySelector('.search:focus')) renderVenues();
  else if (view === 'venue' && !main.querySelector('form')) renderVenue(decodeURIComponent(param));
}

// ---------- side menu ----------

const drawer = document.getElementById('drawer');
const backdrop = document.getElementById('drawer-backdrop');
const menuBtn = document.getElementById('menu-btn');

function openDrawer() {
  drawer.hidden = false;
  backdrop.hidden = false;
  requestAnimationFrame(() => document.body.classList.add('drawer-open'));
  menuBtn.setAttribute('aria-expanded', 'true');
  (drawer.querySelector('a.active') || drawer.querySelector('a')).focus();
}

function closeDrawer() {
  if (drawer.hidden) return;
  document.body.classList.remove('drawer-open');
  menuBtn.setAttribute('aria-expanded', 'false');
  drawer.hidden = true;
  backdrop.hidden = true;
}

menuBtn.addEventListener('click', () => (drawer.hidden ? openDrawer() : closeDrawer()));
backdrop.addEventListener('click', closeDrawer);
drawer.querySelector('.drawer-close').addEventListener('click', closeDrawer);
// Tapping the page you are already on still closes the menu.
drawer.addEventListener('click', (e) => { if (e.target.closest('a')) closeDrawer(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

// Home while already on the calendar: no hashchange fires, so scroll up here.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href="#/events"]');
  if (!a) return;
  const here = location.hash === '#/events' || location.hash === '' || location.hash === '#/';
  if (!here) return;
  e.preventDefault();
  closeDrawer();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---------- header status ----------

function renderStatus(s) {
  let text;
  let kind;
  if (s.phase === 'syncing') { text = s.pending ? `Syncing ${s.pending}…` : 'Syncing…'; kind = 'busy'; }
  else if (s.phase === 'offline') { text = s.pending ? `Offline · ${s.pending} pending` : 'Offline'; kind = 'pending'; }
  else if (s.phase === 'error') { text = 'Sync failed · retry'; kind = 'error'; }
  else if (s.pending) { text = `${s.pending} pending`; kind = 'pending'; }
  else { text = 'All saved'; kind = 'ok'; }
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
  statusEl.title = s.message || '';

  const box = document.getElementById('notices');
  box.hidden = !s.notices.length;
  box.innerHTML = s.notices.length
    ? `${s.notices.map((n) => `<p>${esc(n)}</p>`).join('')}<button type="button" class="link">Dismiss</button>`
    : '';
}

statusEl.addEventListener('click', () => store.sync());
document.getElementById('notices').addEventListener('click', (e) => {
  if (e.target.closest('button')) store.dismissNotices();
});
document.getElementById('sign-out').addEventListener('click', () => {
  closeDrawer();
  if (!confirm('Sign out on this phone? Events saved here stay here.')) return;
  store.clearSession();
  route();
});

// ---------- start ----------

let started = false;
function start() {
  route();
  if (!store.getPasscode()) return;
  roleEl.textContent = `${store.getRole() === 'owner' ? 'Signed in as owner' : 'Signed in'} · v${APP_VERSION}`;
  statusEl.hidden = false;
  if (!started) {
    started = true;
    window.addEventListener('hashchange', route);
    store.onChange((s) => {
      renderStatus(s);
      if (s.phase === 'idle') refreshIfListView();
    });
  }
  renderStatus(store.getStatus());
  store.startAutoSync(); // triggers: back online, back to foreground, retry backoff
  store.sync(); // trigger: app open
}

// ---------- offline shell + install ----------

// The service worker caches the app so it opens with no signal. When a new
// version is deployed it takes over on the next open; reload then, but never
// while a form is open (that would throw away what is being typed).
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadPending = false;
  const reloadIfSafe = () => {
    const view = (location.hash || '').replace(/^#\/?/, '').split('/')[0];
    if (view === 'add' || view === 'edit' || document.querySelector('main form')) {
      reloadPending = true;
      return;
    }
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) reloadIfSafe(); // first install: nothing to refresh
  });
  window.addEventListener('hashchange', () => {
    if (reloadPending) reloadIfSafe();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.error('Service worker failed', err));
  });
}

start();
