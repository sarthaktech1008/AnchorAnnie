/**
 * Sheet access and the schema. Columns are always resolved by header name;
 * nothing in this project may hardcode a column index or letter, because
 * columns get reordered by hand.
 */

const SHEETS_TAB_EVENTS = 'Events';
const SHEETS_TAB_DAYS = 'Event Days';
const SHEETS_TAB_CONTACTS = 'Contacts';

/** Header names per tab, in the order a fresh sheet gets them. */
const SHEETS_SCHEMA = {
  'Events': [
    'event_id', 'event_name', 'organizer', 'organizer_contact_id',
    'client_name', 'client_contact_id', 'location', 'map_link',
    'first_date', 'last_date', 'day_count',
    'advance_paid', 'travel_charges', 'total_amount', 'balance_due',
    'payment_status', 'notes',
    'created_at', 'created_by', 'updated_at', 'updated_by'
  ],
  'Event Days': [
    'day_id', 'event_id', 'day_number', 'day_name', 'date',
    'all_day', 'start_time', 'end_time', 'location'
  ],
  'Contacts': [
    'contact_id', 'name', 'phone', 'email', 'company', 'notes'
  ]
};

/**
 * Number formats by header name. '@' is plain text: it stops Sheets turning
 * "19:00" into a time, "+91…" or "0…" phones into numbers, and hex ids like
 * "12e45678" into scientific notation.
 */
const SHEETS_FORMATS = {
  '@': ['event_id', 'day_id', 'contact_id', 'organizer_contact_id',
        'client_contact_id', 'phone', 'start_time', 'end_time'],
  'yyyy-mm-dd': ['first_date', 'last_date', 'date'],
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
