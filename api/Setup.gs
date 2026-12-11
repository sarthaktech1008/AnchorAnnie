/**
 * setupProject(): run from the editor. Safe to run any number of times.
 *
 * - Creates "Anchor Bookings DB" once, and reuses it after that via SHEET_ID.
 * - Ensures the Events, Contacts and Venues tabs exist, never duplicating.
 * - Removes columns the app no longer uses (SETUP_RETIRED), but only when
 *   they are completely empty; a retired column holding data is left alone.
 * - Writes missing headers to the right of existing ones. It never reorders
 *   or renames columns, so hand-reordered columns survive a re-run.
 * - Freezes row 1, sets column formats (plain text for phone, ids and times),
 *   and the payment_status dropdown.
 * - Writes SHEET_ID and APP_TIMEZONE. Never touches the passcodes.
 */

const SETUP_SPREADSHEET_NAME = 'Anchor Bookings DB';
const SETUP_TIMEZONE = 'Asia/Kolkata';

/** Columns from earlier layouts, removed by setupProject if (and only if) empty. */
const SETUP_RETIRED = { 'Events': ['when'] };

function setupProject() {
  const props = PropertiesService.getScriptProperties();
  const ss = setup_spreadsheet(props);

  ss.setSpreadsheetTimeZone(SETUP_TIMEZONE);

  Object.keys(SHEETS_SCHEMA).forEach(function (name) {
    const sheet = setup_tab(ss, name);
    setup_retire(sheet, SETUP_RETIRED[name] || []);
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

/** Deletes each named column whose body is entirely blank; warns otherwise. */
function setup_retire(sheet, names) {
  names.forEach(function (name) {
    const map = sheets_headerMap(sheet);
    if (!(name in map)) return;
    const rows = Math.max(sheet.getLastRow() - 1, 0);
    const values = rows ? sheet.getRange(2, map[name] + 1, rows, 1).getValues() : [];
    const empty = values.every(function (r) { return String(r[0]).trim() === ''; });
    if (empty) {
      sheet.deleteColumn(map[name] + 1);
      console.log(sheet.getName() + ': removed unused column "' + name + '"');
    } else {
      console.warn(sheet.getName() + ': column "' + name + '" is no longer used but has data, so it was left in place.');
    }
  });
}
