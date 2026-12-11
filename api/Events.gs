/**
 * Events and their days.
 *
 * Identity rules:
 * - A new event always arrives with a tmp- id. The server assigns YYYY/NNN,
 *   or, for the owner only, uses custom_id after checking format and uniqueness.
 * - Any other event_id is an update and must already exist. So an existing
 *   event can never be renumbered, and the user role can never pick an id.
 * - A tmp- id never reaches the Sheet. The tmp -> real mapping is remembered
 *   in Script Properties, so a resent push (reply lost on bad signal) updates
 *   the same event instead of creating a duplicate.
 */

const EVENTS_COLUMNS = [
  'event_id', 'event_name', 'organizer', 'organizer_contact_id', 'client_name',
  'client_contact_id', 'location', 'map_link', 'first_date', 'last_date', 'day_count',
  'advance_paid', 'travel_charges', 'total_amount', 'balance_due', 'payment_status',
  'notes', 'created_at', 'created_by', 'updated_at', 'updated_by'
];
const DAYS_COLUMNS = [
  'day_id', 'event_id', 'day_number', 'day_name', 'date', 'all_day',
  'start_time', 'end_time', 'location'
];
const EVENTS_TMP_MAP_KEY = 'TMP_ID_MAP';
const EVENTS_TMP_MAP_KEEP = 300;

/**
 * The next generated id for a year: highest NNN among ids with that year's
 * prefix, plus one; 100 when the year has none. Filling a gap never moves the
 * counter; jumping ahead moves it for good. Call inside the script lock.
 */
function events_nextId(existingIds, year) {
  const prefix = String(year) + '/';
  let max = 99;
  existingIds.forEach(function (id) {
    const m = /^(\d{4})\/(\d+)$/.exec(String(id).trim());
    if (m && m[1] === String(year)) max = Math.max(max, parseInt(m[2], 10));
  });
  return prefix + (max + 1);
}

/** total minus advance; blank when no total was entered (blank is not zero). */
function events_balance(total, advance) {
  if (total === '' || total === null || total === undefined) return '';
  return Number(total) - (advance === '' || advance === null || advance === undefined ? 0 : Number(advance));
}

/**
 * Validates the push envelope's events, days and deletions.
 * Owner-only rules throw 'forbidden' for the whole request: the app never
 * sends them from the user role, so such a request is crafted.
 * Ordinary validation problems reject just that event.
 */
function events_parse(req, role) {
  const items = [];
  const rejected = [];
  const daysByEvent = {};
  (Array.isArray(req.days) ? req.days : []).forEach(function (d) {
    const eid = util_text(d && d.event_id, 20);
    (daysByEvent[eid] = daysByEvent[eid] || []).push(d);
  });

  (Array.isArray(req.events) ? req.events : []).slice(0, 500).forEach(function (e) {
    const id = util_text(e && e.event_id, 20);
    const reject = function (message) { rejected.push({ type: 'event', id: id, message: message }); };

    if (!UTIL_TMP_ID.test(id) && !UTIL_EVENT_ID.test(id)) return reject('Invalid event id "' + id + '".');

    const customId = util_text(e.custom_id, 20);
    if (customId) {
      if (role !== 'owner') util_fail('forbidden', 'Only the owner can set a custom event number.');
      if (!UTIL_TMP_ID.test(id)) return reject('A custom number can only be given to a new event. Existing events are never renumbered.');
      if (!UTIL_EVENT_ID.test(customId)) return reject('Custom number "' + customId + '" must look like 2026/150.');
    }

    const money = {};
    let badMoney = '';
    ['advance_paid', 'travel_charges', 'total_amount'].forEach(function (k) {
      money[k] = util_money(e[k]);
      if (money[k] === null) badMoney = k.replace('_', ' ');
    });
    if (badMoney) return reject('The ' + badMoney + ' amount is not a valid number.');

    const mapLink = util_text(e.map_link, 2000);
    if (mapLink && !/^https?:\/\//i.test(mapLink)) return reject('The map link must start with http:// or https://.');

    const contactIds = [util_text(e.organizer_contact_id, 8), util_text(e.client_contact_id, 8)];
    if (contactIds.some(function (c) { return c && !UTIL_ID8.test(c); })) return reject('Invalid contact reference.');

    const days = events_parseDays(daysByEvent[id] || []);
    if (typeof days === 'string') return reject(days);

    items.push({
      event_id: id,
      custom_id: customId,
      event_name: util_text(e.event_name, 300),
      organizer: util_text(e.organizer, 300),
      organizer_contact_id: contactIds[0],
      client_name: util_text(e.client_name, 300),
      client_contact_id: contactIds[1],
      location: util_text(e.location, 500),
      map_link: mapLink,
      advance_paid: money.advance_paid,
      travel_charges: money.travel_charges,
      total_amount: money.total_amount,
      payment_status: e.payment_status === 'Received' ? 'Received' : 'Pending',
      notes: util_text(e.notes, 5000),
      days: days
    });
  });

  const deleted = (req.deleted && Array.isArray(req.deleted.events)) ? req.deleted.events : [];
  if (deleted.length && role !== 'owner') util_fail('forbidden', 'Only the owner can delete events.');
  const deletedIds = deleted.map(function (d) { return util_text(d, 20); })
    .filter(function (d) { return UTIL_EVENT_ID.test(d); });

  return { items: items, rejected: rejected, deleted: deletedIds };
}

/** Clean, date-sorted days, or an error message. */
function events_parseDays(list) {
  if (!list.length) return 'An event needs at least one day.';
  if (list.length > 60) return 'Too many days on one event.';
  const days = [];
  const seen = {};
  for (let i = 0; i < list.length; i++) {
    const d = list[i] || {};
    const dayId = util_text(d.day_id, 8);
    if (!UTIL_ID8.test(dayId) || seen[dayId]) return 'A day has an invalid or repeated id.';
    seen[dayId] = true;
    const date = util_text(d.date, 10);
    if (!util_dateFromIso(date)) return 'Day ' + (i + 1) + ' has no valid date.';
    const start = util_text(d.start_time, 5);
    const end = util_text(d.end_time, 5);
    if (start && !UTIL_TIME.test(start)) return 'Day ' + (i + 1) + ' has an invalid start time.';
    if (end && !UTIL_TIME.test(end)) return 'Day ' + (i + 1) + ' has an invalid end time.';
    // all_day is TRUE whenever no start time was given.
    const allDay = d.all_day === true || !start;
    days.push({
      day_id: dayId,
      day_name: util_text(d.day_name, 200),
      date: date,
      all_day: allDay,
      start_time: allDay ? '' : start,
      end_time: allDay ? '' : end,
      location: util_text(d.location, 500)
    });
  }
  days.sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.start_time < b.start_time ? -1 : a.start_time > b.start_time ? 1 : 0);
  });
  return days;
}

/**
 * Applies parsed events to the in-memory Events and Event Days tables.
 * Fills result.mapping (tmp -> real) and result.rejected.
 */
function events_apply(tables, parsed, role, now, result) {
  const ev = tables.events;
  const dy = tables.days;
  const index = {};
  ev.rows.forEach(function (row, i) {
    const id = String(sheets_get(ev, row, 'event_id')).trim();
    if (id) index[id] = i;
  });
  const allIds = Object.keys(index);
  const tmpMap = events_tmpMapLoad();
  const deleted = {};
  parsed.deleted.forEach(function (id) { deleted[id] = true; });
  const replacedDays = {};

  parsed.items.forEach(function (item) {
    let id = item.event_id;
    let row;

    if (UTIL_TMP_ID.test(id)) {
      const known = tmpMap[id];
      if (known && known in index) {
        // Already created by an earlier push whose reply never arrived: update it.
        id = known;
        row = ev.rows[index[id]];
      } else if (item.custom_id) {
        if (item.custom_id in index) {
          result.rejected.push({ type: 'event', id: item.event_id,
            message: 'Event number ' + item.custom_id + ' is already taken. Choose another, or leave it blank to number automatically.' });
          return;
        }
        id = item.custom_id;
      } else {
        id = events_nextId(allIds, item.days[0].date.slice(0, 4));
      }
      if (!row) {
        row = sheets_blankRow(ev);
        sheets_set(ev, row, 'event_id', id);
        sheets_set(ev, row, 'created_at', now);
        sheets_set(ev, row, 'created_by', role);
        ev.rows.push(row);
        index[id] = ev.rows.length - 1;
        allIds.push(id);
      }
      result.mapping[item.event_id] = id;
      tmpMap[item.event_id] = id;
    } else {
      if (!(id in index)) {
        result.rejected.push({ type: 'event', id: id,
          message: 'Event ' + id + ' is no longer in the sheet (it may have been deleted), so this edit was not saved.' });
        return;
      }
      row = ev.rows[index[id]];
    }

    if (deleted[id]) return;

    ['event_name', 'organizer', 'organizer_contact_id', 'client_name', 'client_contact_id',
      'location', 'map_link', 'advance_paid', 'travel_charges', 'total_amount',
      'payment_status', 'notes'].forEach(function (name) { sheets_set(ev, row, name, item[name]); });

    sheets_set(ev, row, 'first_date', util_dateFromIso(item.days[0].date));
    sheets_set(ev, row, 'last_date', util_dateFromIso(item.days[item.days.length - 1].date));
    sheets_set(ev, row, 'day_count', item.days.length);
    sheets_set(ev, row, 'balance_due', events_balance(item.total_amount, item.advance_paid));
    sheets_set(ev, row, 'updated_at', now);
    sheets_set(ev, row, 'updated_by', role);

    replacedDays[id] = item.days;
  });

  // Replace each pushed event's days wholesale: drop its old rows, add the new set.
  dy.rows = dy.rows.filter(function (row) {
    const eid = String(sheets_get(dy, row, 'event_id')).trim();
    return !(eid in replacedDays) && !deleted[eid];
  });
  Object.keys(replacedDays).forEach(function (eventId) {
    replacedDays[eventId].forEach(function (d, i) {
      const row = sheets_blankRow(dy);
      sheets_set(dy, row, 'day_id', d.day_id);
      sheets_set(dy, row, 'event_id', eventId);
      sheets_set(dy, row, 'day_number', i + 1);
      sheets_set(dy, row, 'day_name', d.day_name);
      sheets_set(dy, row, 'date', util_dateFromIso(d.date));
      sheets_set(dy, row, 'all_day', d.all_day);
      sheets_set(dy, row, 'start_time', d.start_time);
      sheets_set(dy, row, 'end_time', d.end_time);
      sheets_set(dy, row, 'location', d.location);
      dy.rows.push(row);
    });
  });

  // Deletions (owner only, checked in events_parse).
  if (parsed.deleted.length) {
    ev.rows = ev.rows.filter(function (row) {
      return !deleted[String(sheets_get(ev, row, 'event_id')).trim()];
    });
  }

  return tmpMap;
}

function events_toJson(table, tz) {
  const out = [];
  table.rows.forEach(function (row) {
    const id = String(sheets_get(table, row, 'event_id')).trim();
    if (!id) return;
    const get = function (name) { return sheets_get(table, row, name); };
    out.push({
      event_id: id,
      event_name: String(get('event_name')).trim(),
      organizer: String(get('organizer')).trim(),
      organizer_contact_id: String(get('organizer_contact_id')).trim(),
      client_name: String(get('client_name')).trim(),
      client_contact_id: String(get('client_contact_id')).trim(),
      location: String(get('location')).trim(),
      map_link: String(get('map_link')).trim(),
      first_date: util_isoDate(get('first_date'), tz),
      last_date: util_isoDate(get('last_date'), tz),
      day_count: util_numberCell(get('day_count')),
      advance_paid: util_numberCell(get('advance_paid')),
      travel_charges: util_numberCell(get('travel_charges')),
      total_amount: util_numberCell(get('total_amount')),
      balance_due: util_numberCell(get('balance_due')),
      payment_status: String(get('payment_status')).trim() === 'Received' ? 'Received' : 'Pending',
      notes: String(get('notes')),
      created_at: util_isoTimestamp(get('created_at'), tz),
      created_by: String(get('created_by')).trim(),
      updated_at: util_isoTimestamp(get('updated_at'), tz),
      updated_by: String(get('updated_by')).trim()
    });
  });
  return out;
}

function days_toJson(table, tz) {
  const out = [];
  table.rows.forEach(function (row, i) {
    const get = function (name) { return sheets_get(table, row, name); };
    const eventId = String(get('event_id')).trim();
    if (!eventId || !util_isoDate(get('date'), tz)) return;
    // A row typed by hand may have no day_id. Give it a display-only id; the
    // app replaces it with a real one the first time the event is edited.
    const id = String(get('day_id')).trim() || ('sheet-' + (i + 2));
    const allDay = get('all_day');
    out.push({
      day_id: id,
      event_id: eventId,
      day_number: util_numberCell(get('day_number')),
      day_name: String(get('day_name')).trim(),
      date: util_isoDate(get('date'), tz),
      all_day: allDay === true || String(allDay).toUpperCase() === 'TRUE',
      start_time: util_timeText(get('start_time'), tz),
      end_time: util_timeText(get('end_time'), tz),
      location: String(get('location')).trim()
    });
  });
  return out;
}

function events_tmpMapLoad() {
  try {
    return JSON.parse(PropertiesService.getScriptProperties().getProperty(EVENTS_TMP_MAP_KEY) || '{}');
  } catch (err) {
    console.error('TMP_ID_MAP unreadable; starting fresh', err);
    return {};
  }
}

/** Keeps the most recent entries only; Script Properties are small. */
function events_tmpMapSave(map) {
  const keys = Object.keys(map);
  const trimmed = {};
  keys.slice(Math.max(0, keys.length - EVENTS_TMP_MAP_KEEP)).forEach(function (k) { trimmed[k] = map[k]; });
  PropertiesService.getScriptProperties().setProperty(EVENTS_TMP_MAP_KEY, JSON.stringify(trimmed));
}
