/**
 * Events and their parts.
 *
 * The app speaks events + days (parts) as before; the SHEET stores one row
 * per part (see SHEETS_SCHEMA). This file converts between the two.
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

/** Written on an event's first row only; blank on its other part rows. */
const EVENTS_BOOKING_COLUMNS = [
  'client_name', 'client_phone', 'company', 'company_phone',
  'total_amount', 'advance_paid', 'travel_charges', 'balance_due',
  'payment_status', 'notes', 'client_contact_id', 'company_contact_id',
  'created_at', 'created_by', 'updated_at', 'updated_by'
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

/** "Shaswat" + "Haldi" -> "Shaswat - Haldi". */
function events_rowName(eventName, when) {
  if (!when) return eventName;
  if (!eventName) return when;
  return eventName + ' - ' + when;
}

/** Inverse of events_rowName for one row: the event's own name. */
function events_baseName(cell, when) {
  const name = String(cell || '').trim();
  const suffix = ' - ' + when;
  if (when && name.length > suffix.length && name.slice(-suffix.length) === suffix) {
    return name.slice(0, -suffix.length);
  }
  return name;
}

/** A map link must be a web link; anything else is refused. '' is fine. */
function events_mapLink(v) {
  const link = util_text(v, 2000);
  if (link && !/^https?:\/\//i.test(link)) return null;
  return link;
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

    const contactIds = [util_text(e.organizer_contact_id, 8), util_text(e.client_contact_id, 8)];
    if (contactIds.some(function (c) { return c && !UTIL_ID8.test(c); })) return reject('Invalid contact reference.');

    const days = events_parseDays(daysByEvent[id] || []);
    if (typeof days === 'string') return reject(days);

    items.push({
      event_id: id,
      custom_id: customId,
      event_name: util_text(e.event_name, 300),
      organizer: util_text(e.organizer, 300),
      organizer_phone: util_text(e.organizer_phone, 40),
      organizer_contact_id: contactIds[0],
      client_name: util_text(e.client_name, 300),
      client_phone: util_text(e.client_phone, 40),
      client_contact_id: contactIds[1],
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

/** Clean, date-then-time-sorted parts, or an error message. */
function events_parseDays(list) {
  if (!list.length) return 'An event needs at least one date.';
  if (list.length > 60) return 'Too many parts on one event.';
  const days = [];
  const seen = {};
  for (let i = 0; i < list.length; i++) {
    const d = list[i] || {};
    const dayId = util_text(d.day_id, 8);
    if (!UTIL_ID8.test(dayId) || seen[dayId]) return 'A part has an invalid or repeated id.';
    seen[dayId] = true;
    const label = 'Part ' + (i + 1);
    const date = util_text(d.date, 10);
    if (!util_dateFromIso(date)) return label + ' has no valid date.';
    const start = util_text(d.start_time, 5);
    const end = util_text(d.end_time, 5);
    if (start && !UTIL_TIME.test(start)) return label + ' has an invalid start time.';
    if (end && !UTIL_TIME.test(end)) return label + ' has an invalid end time.';
    const mapLink = events_mapLink(d.map_link);
    if (mapLink === null) return label + ': the map link must start with http:// or https://.';
    days.push({
      day_id: dayId,
      day_name: util_text(d.day_name, 200),
      date: date,
      start_time: start,
      end_time: start ? end : '',
      location: util_text(d.location, 500),
      map_link: mapLink
    });
  }
  days.sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.start_time < b.start_time ? -1 : a.start_time > b.start_time ? 1 : 0);
  });
  return days;
}

/** Groups the Events tab's row indexes by event_id, in sheet order. */
function events_groups(table) {
  const groups = {};
  const order = [];
  table.rows.forEach(function (row, i) {
    const id = String(sheets_get(table, row, 'event_id')).trim();
    if (!id) return;
    if (!(id in groups)) { groups[id] = []; order.push(id); }
    groups[id].push(i);
  });
  return { groups: groups, order: order };
}

/** First non-blank value of a column across an event's rows. */
function events_first(table, rows, name) {
  for (let i = 0; i < rows.length; i++) {
    const v = sheets_get(table, rows[i], name);
    if (v !== '' && v !== null && v !== undefined) return v;
  }
  return '';
}

/**
 * Applies parsed events to the in-memory Events table (one row per part).
 * Fills result.mapping (tmp -> real) and result.rejected.
 */
function events_apply(tables, parsed, role, now, result, tz) {
  const ev = tables.events;
  const grouped = events_groups(ev);
  const index = grouped.groups; // id -> [row indexes]
  const allIds = grouped.order.slice();
  const tmpMap = events_tmpMapLoad();
  const deleted = {};
  parsed.deleted.forEach(function (id) { deleted[id] = true; });
  const replaced = {}; // id -> { item, created_at, created_by }
  const phoneOf = contacts_phoneIndex(tables.contacts);

  parsed.items.forEach(function (item) {
    let id = item.event_id;
    let isNew = false;

    if (UTIL_TMP_ID.test(id)) {
      const known = tmpMap[id];
      if (known && (known in index || known in replaced)) {
        // Already created by an earlier push whose reply never arrived: update it.
        id = known;
      } else if (item.custom_id) {
        if (item.custom_id in index || item.custom_id in replaced) {
          result.rejected.push({ type: 'event', id: item.event_id,
            message: 'Event number ' + item.custom_id + ' is already taken. Choose another, or leave it blank to number automatically.' });
          return;
        }
        id = item.custom_id;
        isNew = true;
      } else {
        id = events_nextId(allIds, item.days[0].date.slice(0, 4));
        isNew = true;
      }
      if (isNew) allIds.push(id);
      result.mapping[item.event_id] = id;
      tmpMap[item.event_id] = id;
    } else if (!(id in index) && !(id in replaced)) {
      result.rejected.push({ type: 'event', id: id,
        message: 'Event ' + id + ' is no longer in the sheet (it may have been deleted), so this edit was not saved.' });
      return;
    }

    if (deleted[id]) return;

    const oldRows = (index[id] || []).map(function (i) { return ev.rows[i]; });
    replaced[id] = {
      item: item,
      created_at: isNew || !oldRows.length ? now : events_first(ev, oldRows, 'created_at') || now,
      created_by: isNew || !oldRows.length ? role : events_first(ev, oldRows, 'created_by') || role,
      oldByPart: {}
    };
    oldRows.forEach(function (row) {
      const pid = String(sheets_get(ev, row, 'part_id')).trim();
      if (pid) replaced[id].oldByPart[pid] = row;
    });
  });

  // Keep every row of events that were not touched; drop deleted and replaced ones.
  const kept = ev.rows.filter(function (row) {
    const id = String(sheets_get(ev, row, 'event_id')).trim();
    return !(id && (deleted[id] || id in replaced));
  });

  // New rows for each pushed event, one per part.
  Object.keys(replaced).forEach(function (id) {
    const r = replaced[id];
    const item = r.item;
    item.days.forEach(function (d, i) {
      // Reuse the old row so columns added by hand survive an edit.
      const row = r.oldByPart[d.day_id] ? r.oldByPart[d.day_id].slice() : sheets_blankRow(ev);
      sheets_set(ev, row, 'event_id', id);
      sheets_set(ev, row, 'event_name', events_rowName(item.event_name, d.day_name));
      sheets_set(ev, row, 'when', d.day_name);
      sheets_set(ev, row, 'date', util_dateFromIso(d.date));
      sheets_set(ev, row, 'start_time', d.start_time);
      sheets_set(ev, row, 'end_time', d.end_time);
      sheets_set(ev, row, 'venue', d.location);
      sheets_set(ev, row, 'map_link', d.map_link);
      sheets_set(ev, row, 'part_id', d.day_id);
      const first = i === 0;
      const booking = {
        client_name: item.client_name,
        client_phone: item.client_phone || phoneOf[item.client_contact_id] || '',
        company: item.organizer,
        company_phone: item.organizer_phone || phoneOf[item.organizer_contact_id] || '',
        total_amount: item.total_amount,
        advance_paid: item.advance_paid,
        travel_charges: item.travel_charges,
        balance_due: events_balance(item.total_amount, item.advance_paid),
        payment_status: item.payment_status,
        notes: item.notes,
        client_contact_id: item.client_contact_id,
        company_contact_id: item.organizer_contact_id,
        created_at: r.created_at,
        created_by: r.created_by,
        updated_at: now,
        updated_by: role
      };
      EVENTS_BOOKING_COLUMNS.forEach(function (name) {
        sheets_set(ev, row, name, first ? booking[name] : '');
      });
      kept.push(row);
    });
  });

  ev.rows = events_sortRows(ev, kept, tz);
  return tmpMap;
}

/**
 * Keeps each event's rows together, events ordered by their earliest date
 * (then id), parts by date and time. Rows without an event_id go last.
 */
function events_sortRows(table, rows, tz) {
  const keyOf = function (row) {
    return (util_isoDate(sheets_get(table, row, 'date'), tz) || '9999-99-99') + ' ' +
      util_timeText(sheets_get(table, row, 'start_time'), tz);
  };
  const groups = {};
  const loose = [];
  rows.forEach(function (row) {
    const id = String(sheets_get(table, row, 'event_id')).trim();
    if (!id) { loose.push(row); return; }
    (groups[id] = groups[id] || []).push(row);
  });
  const ids = Object.keys(groups);
  ids.forEach(function (id) {
    groups[id].sort(function (a, b) { const x = keyOf(a), y = keyOf(b); return x < y ? -1 : x > y ? 1 : 0; });
  });
  ids.sort(function (a, b) {
    const x = keyOf(groups[a][0]) + ' ' + a;
    const y = keyOf(groups[b][0]) + ' ' + b;
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const out = [];
  ids.forEach(function (id) { Array.prototype.push.apply(out, groups[id]); });
  return out.concat(loose);
}

/**
 * The Events tab as the app's JSON: { events, days }. Rows typed by hand are
 * welcome: no part_id gets a display-only id, missing booking columns are blank.
 */
function events_fromTable(table, tz) {
  const grouped = events_groups(table);
  const events = [];
  const days = [];

  grouped.order.forEach(function (id) {
    const rowIdx = grouped.groups[id];
    const rows = rowIdx.map(function (i) { return table.rows[i]; });
    const get = function (name) { return events_first(table, rows, name); };

    const parts = [];
    rowIdx.forEach(function (i) {
      const row = table.rows[i];
      const date = util_isoDate(sheets_get(table, row, 'date'), tz);
      if (!date) return;
      const when = String(sheets_get(table, row, 'when')).trim();
      const start = util_timeText(sheets_get(table, row, 'start_time'), tz);
      parts.push({
        day_id: String(sheets_get(table, row, 'part_id')).trim() || ('sheet-' + (i + 2)),
        event_id: id,
        day_name: when,
        date: date,
        all_day: !start,
        start_time: start,
        end_time: start ? util_timeText(sheets_get(table, row, 'end_time'), tz) : '',
        location: String(sheets_get(table, row, 'venue')).trim(),
        map_link: String(sheets_get(table, row, 'map_link')).trim(),
        _base: events_baseName(sheets_get(table, row, 'event_name'), when)
      });
    });
    parts.sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.start_time < b.start_time ? -1 : a.start_time > b.start_time ? 1 : 0);
    });
    parts.forEach(function (p, i) { p.day_number = i + 1; });

    // The event's own name: from its first part row, else the first named row.
    let name = parts.length ? parts[0]._base : '';
    if (!name) {
      for (let i = 0; i < rows.length && !name; i++) {
        name = events_baseName(sheets_get(table, rows[i], 'event_name'), String(sheets_get(table, rows[i], 'when')).trim());
      }
    }
    parts.forEach(function (p) { delete p._base; days.push(p); });

    events.push({
      event_id: id,
      event_name: name,
      organizer: String(get('company')).trim(),
      organizer_phone: String(get('company_phone')).trim(),
      organizer_contact_id: String(get('company_contact_id')).trim(),
      client_name: String(get('client_name')).trim(),
      client_phone: String(get('client_phone')).trim(),
      client_contact_id: String(get('client_contact_id')).trim(),
      first_date: parts.length ? parts[0].date : '',
      last_date: parts.length ? parts[parts.length - 1].date : '',
      day_count: parts.length,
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

  return { events: events, days: days };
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
