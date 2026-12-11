/**
 * Sheet access and the schema. Columns are always resolved by header name;
 * nothing in this project may hardcode a column index or letter, because
 * columns get reordered by hand.
 */

const SHEETS_TAB_EVENTS = 'Events';
const SHEETS_TAB_CONTACTS = 'Contacts';

/**
 * Header names per tab, in the order a fresh sheet gets them.
 *
 * Events has ONE ROW PER PART: a wedding with a Haldi and a Sangeet is two
 * rows sharing one event_id, with event_name "Haldi" and "Sangeet". A booking
 * has no name of its own (not every event has one).
 * Booking-level columns (client, company, money, payment, notes, audit) are
 * filled on the event's FIRST row only, so summing total_amount stays right.
 */
const SHEETS_SCHEMA = {
  'Events': [
    'event_id', 'event_name', 'date', 'start_time', 'end_time',
    'venue', 'map_link',
    'client_name', 'client_phone', 'company', 'company_phone',
    'total_amount', 'advance_paid', 'travel_charges', 'balance_due',
    'payment_status', 'notes',
    'part_id', 'client_contact_id', 'company_contact_id',
    'created_at', 'created_by', 'updated_at', 'updated_by'
  ],
  'Contacts': [
    'contact_id', 'name', 'phone', 'email', 'company', 'notes'
  ],
  'Venues': ['venue', 'map_link', 'notes']
};

/**
 * Number formats by header name. '@' is plain text: it stops Sheets turning
 * "19:00" into a time, "+91…" or "0…" phones into numbers, and hex ids like
 * "12e45678" into scientific notation.
 */
const SHEETS_FORMATS = {
  // Every text column. Plain text also stops "1/2" becoming a date and a
  // leading "=" becoming a formula.
  '@': ['event_id', 'part_id', 'contact_id', 'client_contact_id', 'company_contact_id',
        'phone', 'client_phone', 'company_phone', 'start_time', 'end_time',
        'event_name', 'venue', 'map_link', 'client_name', 'company',
        'payment_status', 'notes', 'created_by', 'updated_by', 'name', 'email'],
  'yyyy-mm-dd': ['date'],
  'yyyy-mm-dd hh:mm:ss': ['created_at', 'updated_at'],
  '#,##0': ['advance_paid', 'travel_charges', 'total_amount', 'balance_due']
};

/** The register Spreadsheet, from the SHEET_ID Script Property. */
function sheets_open() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not set. Run setupProject() from the editor first.');
  return SpreadsheetApp.openById(id);
}

/** A tab by name, or a clear error if someone renamed or deleted it. */
function sheets_tab(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('The "' + name + '" tab is missing from the Spreadsheet.');
  return sheet;
}

/**
 * Reads a whole tab with one getValues(): { sheet, map, width, rows, count }.
 * rows are raw arrays (every column, including ones we don't know about), so
 * writing them back preserves anything added by hand.
 */
function sheets_readTable(sheet, required) {
  const width = sheet.getLastColumn();
  if (!width) throw new Error('The "' + sheet.getName() + '" tab has no header row. Run setupProject().');
  const height = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, height, width).getValues();
  const map = {};
  values[0].forEach(function (h, i) {
    const name = String(h).trim();
    if (name && !(name in map)) map[name] = i;
  });
  (required || []).forEach(function (name) {
    if (!(name in map)) throw new Error('The "' + sheet.getName() + '" tab has no "' + name + '" column. Run setupProject().');
  });
  const rows = values.slice(1);
  return { sheet: sheet, map: map, width: width, rows: rows, count: rows.length };
}

/** Cell value by header name. */
function sheets_get(table, row, name) {
  return row[table.map[name]];
}

/** Sets a cell by header name; ignores names the tab doesn't have. */
function sheets_set(table, row, name, value) {
  if (name in table.map) row[table.map[name]] = value;
}

/** A blank row the width of the tab. */
function sheets_blankRow(table) {
  return new Array(table.width).fill('');
}

/**
 * Writes table.rows back over the body in one setValues(), and clears any
 * rows left over from a longer previous version.
 */
function sheets_writeTable(table) {
  const sheet = table.sheet;
  const needed = table.rows.length + 1;
  if (needed > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows() + 100);
    setup_formats(sheet);
  }
  if (table.rows.length) {
    sheet.getRange(2, 1, table.rows.length, table.width).setValues(table.rows);
  }
  if (table.count > table.rows.length) {
    sheet.getRange(2 + table.rows.length, 1, table.count - table.rows.length, table.width).clearContent();
  }
  table.count = table.rows.length;
}

/**
 * Reads row 1 into { header_name: zeroBasedIndex }. Call on every read and
 * write: never cache it, since columns may have moved since the last call.
 */
function sheets_headerMap(sheet) {
  const lastCol = sheet.getLastColumn();
  const map = {};
  if (lastCol === 0) return map;
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  headers.forEach(function (h, i) {
    const name = String(h).trim();
    if (name && !(name in map)) map[name] = i;
  });
  return map;
}
