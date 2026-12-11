/**
 * setupProject(): run from the editor. Safe to run any number of times.
 *
 * - Creates "Anchor Bookings DB" once, and reuses it after that via SHEET_ID.
 * - Ensures the Events and Contacts tabs exist, never duplicating.
 * - One-time move to one-row-per-part: if the old two-tab layout (Events +
 *   Event Days) is found, the old tabs are renamed "… (old)" (never deleted)
 *   and a new Events tab is written from them. See setup_migrateToParts.
 * - Writes missing headers to the right of existing ones. It never reorders
 *   or renames columns, so hand-reordered columns survive a re-run.
 * - Freezes row 1, sets column formats (plain text for phone, ids and times),
 *   and the payment_status dropdown.
 * - Writes SHEET_ID and APP_TIMEZONE. Never touches the passcodes.
 */

const SETUP_SPREADSHEET_NAME = 'Anchor Bookings DB';
const SETUP_TIMEZONE = 'Asia/Kolkata';

function setupProject() {
  const props = PropertiesService.getScriptProperties();
  const ss = setup_spreadsheet(props);

  ss.setSpreadsheetTimeZone(SETUP_TIMEZONE);
  setup_migrateToParts(ss);

  Object.keys(SHEETS_SCHEMA).forEach(function (name) {
    const sheet = setup_tab(ss, name);
    setup_headers(sheet, SHEETS_SCHEMA[name]);
    setup_formats(sheet);
  });

  if (!props.getProperty('APP_TIMEZONE')) props.setProperty('APP_TIMEZONE', SETUP_TIMEZONE);

  ['OWNER_PASSCODE', 'USER_PASSCODE'].forEach(function (key) {
    if (!props.getProperty(key)) console.warn(key + ' is not set. Add it in Project Settings > Script Properties.');
  });

  console.log('Setup complete: ' + ss.getUrl());
}

/** Opens the existing register, or creates it on the very first run. */
function setup_spreadsheet(props) {
  const id = props.getProperty('SHEET_ID');
  if (id) {
    try {
      const existing = SpreadsheetApp.openById(id);
      console.log('Using existing Spreadsheet "' + existing.getName() + '"');
      return existing;
    } catch (err) {
      // Never quietly make a second register: the app would sync into an empty one.
      throw new Error('SHEET_ID is set to ' + id + ' but that Spreadsheet cannot be opened (' +
        err.message + '). Fix or delete the SHEET_ID property deliberately, then re-run.');
    }
  }
  const ss = SpreadsheetApp.create(SETUP_SPREADSHEET_NAME);
  // A new Spreadsheet comes with one blank tab; make it Events rather than leave it lying around.
  ss.getSheets()[0].setName(SHEETS_TAB_EVENTS);
  props.setProperty('SHEET_ID', ss.getId());
  console.log('Created Spreadsheet "' + SETUP_SPREADSHEET_NAME + '"');
  return ss;
}

function setup_tab(ss, name) {
  const existing = ss.getSheetByName(name);
  if (existing) return existing;
  console.log('Creating tab "' + name + '"');
  return ss.insertSheet(name);
}

/** Appends any missing headers after the last existing one, then freezes row 1. */
function setup_headers(sheet, wanted) {
  const map = sheets_headerMap(sheet);
  const missing = wanted.filter(function (h) { return !(h in map); });

  if (missing.length) {
    // Start after the last non-blank header cell, not after stray data further down.
    const lastCol = sheet.getLastColumn();
    const row1 = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    let lastHeader = 0;
    row1.forEach(function (h, i) { if (String(h).trim()) lastHeader = i + 1; });

    const startCol = lastHeader + 1;
    const needCols = startCol + missing.length - 1;
    if (needCols > sheet.getMaxColumns()) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), needCols - sheet.getMaxColumns());
    }
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    console.log(sheet.getName() + ': added headers ' + missing.join(', '));
  }

  const lastCol = sheet.getLastColumn();
  sheet.getRange(1, 1, 1, lastCol).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

/** Applies number formats and validation to whole columns, located by header name. */
function setup_formats(sheet) {
  const map = sheets_headerMap(sheet);
  const bodyRows = sheet.getMaxRows() - 1;
  if (bodyRows < 1) return;

  const column = function (header) {
    return sheet.getRange(2, map[header] + 1, bodyRows, 1);
  };

  Object.keys(SHEETS_FORMATS).forEach(function (format) {
    SHEETS_FORMATS[format].forEach(function (header) {
      if (header in map) column(header).setNumberFormat(format);
    });
  });

  if ('payment_status' in map) {
    column('payment_status').setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireValueInList(['Received', 'Pending'], true)
        .setAllowInvalid(false)
        .build());
  }
}

/**
 * Old layout: Events (one row per booking) + Event Days (one row per part).
 * New layout: Events, one row per part, booking columns on the first row.
 * Runs only when the Event Days tab exists and Events has no part_id column.
 * Nothing is deleted: the old tabs stay as "Events (old)" / "Event Days (old)".
 */
function setup_migrateToParts(ss) {
  const oldDays = ss.getSheetByName('Event Days');
  const oldEvents = ss.getSheetByName(SHEETS_TAB_EVENTS);
  if (!oldDays || !oldEvents || 'part_id' in sheets_headerMap(oldEvents)) return;

  const tz = SETUP_TIMEZONE;
  const evT = sheets_readTable(oldEvents, []);
  const dyT = sheets_readTable(oldDays, []);
  const contactsSheet = ss.getSheetByName(SHEETS_TAB_CONTACTS);
  const phoneOf = contactsSheet ? contacts_phoneIndex(sheets_readTable(contactsSheet, [])) : {};
  const g = function (t, row, name) { return name in t.map ? row[t.map[name]] : ''; };
  const text = function (t, row, name) { return String(g(t, row, name)).trim(); };

  const daysOf = {};
  dyT.rows.forEach(function (row) {
    const id = text(dyT, row, 'event_id');
    if (id) (daysOf[id] = daysOf[id] || []).push(row);
  });

  oldEvents.setName(setup_freeName(ss, 'Events (old)'));
  oldDays.setName(setup_freeName(ss, 'Event Days (old)'));
  const sheet = ss.insertSheet(SHEETS_TAB_EVENTS, 0);
  setup_headers(sheet, SHEETS_SCHEMA['Events']);
  setup_formats(sheet);
  const table = sheets_readTable(sheet, SHEETS_SCHEMA['Events']);

  let moved = 0;
  evT.rows.forEach(function (erow) {
    const id = text(evT, erow, 'event_id');
    if (!id) return;
    const eventLocation = text(evT, erow, 'location');
    const eventMap = text(evT, erow, 'map_link');
    let parts = (daysOf[id] || []).map(function (d) {
      return {
        part_id: text(dyT, d, 'day_id') || util_shortId(),
        when: text(dyT, d, 'day_name'),
        date: util_isoDate(g(dyT, d, 'date'), tz),
        start: util_timeText(g(dyT, d, 'start_time'), tz),
        end: util_timeText(g(dyT, d, 'end_time'), tz),
        venue: text(dyT, d, 'location')
      };
    });
    if (!parts.length) {
      parts = [{ part_id: util_shortId(), when: '', date: util_isoDate(g(evT, erow, 'first_date'), tz), start: '', end: '', venue: '' }];
    }
    parts.sort(function (a, b) { const x = a.date + a.start, y = b.date + b.start; return x < y ? -1 : x > y ? 1 : 0; });

    parts.forEach(function (p, i) {
      const row = sheets_blankRow(table);
      const venue = p.venue || eventLocation;
      sheets_set(table, row, 'event_id', id);
      sheets_set(table, row, 'event_name', events_rowName(text(evT, erow, 'event_name'), p.when));
      sheets_set(table, row, 'when', p.when);
      sheets_set(table, row, 'date', p.date ? util_dateFromIso(p.date) : '');
      sheets_set(table, row, 'start_time', p.start);
      sheets_set(table, row, 'end_time', p.start ? p.end : '');
      sheets_set(table, row, 'venue', venue);
      // The old single map link belonged to the booking's location.
      sheets_set(table, row, 'map_link', eventMap && venue === eventLocation ? eventMap : '');
      sheets_set(table, row, 'part_id', p.part_id);
      if (i === 0) {
        const clientId = text(evT, erow, 'client_contact_id');
        const companyId = text(evT, erow, 'organizer_contact_id');
        sheets_set(table, row, 'client_name', text(evT, erow, 'client_name'));
        sheets_set(table, row, 'client_phone', phoneOf[clientId] || '');
        sheets_set(table, row, 'company', text(evT, erow, 'organizer'));
        sheets_set(table, row, 'company_phone', phoneOf[companyId] || '');
        sheets_set(table, row, 'client_contact_id', clientId);
        sheets_set(table, row, 'company_contact_id', companyId);
        ['total_amount', 'advance_paid', 'travel_charges', 'balance_due', 'payment_status', 'notes',
          'created_at', 'created_by', 'updated_at', 'updated_by'].forEach(function (name) {
          sheets_set(table, row, name, g(evT, erow, name));
        });
      }
      table.rows.push(row);
    });
    moved++;
  });

  table.rows = events_sortRows(table, table.rows, tz);
  sheets_writeTable(table);
  console.log('Moved ' + moved + ' events to the one-row-per-part layout. Old tabs kept as "Events (old)" and "Event Days (old)"; delete them once you have checked the new Events tab.');
}

/** "Events (old)", or "Events (old 2)" etc. if that name is taken. */
function setup_freeName(ss, name) {
  if (!ss.getSheetByName(name)) return name;
  for (let i = 2; ; i++) {
    const candidate = name.replace(/\)$/, ' ' + i + ')');
    if (!ss.getSheetByName(candidate)) return candidate;
  }
}
