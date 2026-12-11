/**
 * One-time import of the Numbers "Current Events" sheet.
 *
 * 1. In the Spreadsheet: File > Import > Upload the CSV > "Insert new sheet(s)",
 *    with "Convert text to numbers, dates, and formulas" UNTICKED. Rename the
 *    new tab to _import. (Pasting the raw CSV text into column A also works.)
 * 2. Run migrate_run() from the editor.
 * 3. Delete the _import tab.
 *
 * Refuses to run if Events or Event Days already hold rows. Validates every
 * row before writing anything: one bad row means nothing is imported.
 * Writes each tab with a single setValues() to stay far inside the six-minute limit.
 */

const MIGRATE_TAB = '_import';

/** Our field -> the Numbers column header (compared trimmed, case-insensitive). */
const MIGRATE_COLUMNS = {
  id: 'Event ID',
  date: 'Dates of event',
  time: 'Time of event',
  name: 'Event Name',
  location: 'Event Location',
  organizer: 'Event Organizer/Company Name',
  advance: 'Advance Amount',
  travel: 'Travel Expense',
  total: 'Total payment',
  status: 'Received Payment/Date expected'
};

function migrate_run() {
  const ss = sheets_open();
  const src = ss.getSheetByName(MIGRATE_TAB);
  if (!src) throw new Error('There is no "' + MIGRATE_TAB + '" tab. Import the CSV into a tab with that name first.');

  const eventsSheet = sheets_tab(ss, SHEETS_TAB_EVENTS);
  const daysSheet = sheets_tab(ss, SHEETS_TAB_DAYS);
  if (eventsSheet.getLastRow() > 1 || daysSheet.getLastRow() > 1) {
    throw new Error('Events or Event Days already holds rows, so the import has already run. ' +
      'Refusing to run again: it would double every event. Nothing was changed.');
  }

  // Display values: exactly the text in each cell, never auto-converted Date objects.
  const grid = migrate_readGrid(src.getDataRange().getDisplayValues());
  const built = migrate_buildRows(grid, new Date(), util_shortId);
  if (built.errors.length) {
    throw new Error('Nothing was imported. Fix these rows in the _import tab and run again:\n' + built.errors.join('\n'));
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Could not get the script lock. Try again in a moment.');
  try {
    migrate_write(eventsSheet, built.events);
    migrate_write(daysSheet, built.days);
  } finally {
    lock.releaseLock();
  }

  const ids = built.events.map(function (e) { return e.event_id; });
  console.log(migrate_summary(built, ids));
}

/**
 * Turns the _import tab's cells into rows of strings. Handles both a properly
 * split import and raw CSV text pasted into column A.
 */
function migrate_readGrid(values) {
  const nonBlankCols = function (row) { return row.filter(function (c) { return String(c).trim() !== ''; }).length; };
  if (values.length && nonBlankCols(values[0]) === 1 && String(values[0][0]).indexOf(',') !== -1) {
    const text = values.map(function (row) { return row[0]; }).join('\n');
    return Utilities.parseCsv(text);
  }
  return values;
}

/**
 * Pure mapping from the CSV grid to Events and Event Days records. No sheet
 * access, so it can be tested outside Apps Script.
 */
function migrate_buildRows(grid, now, newId) {
  const errors = [];
  const events = [];
  const days = [];
  const seen = {};
  let direct = 0;

  const header = (grid[0] || []).map(function (h) { return String(h).trim().toLowerCase(); });
  const col = {};
  Object.keys(MIGRATE_COLUMNS).forEach(function (key) {
    const i = header.indexOf(MIGRATE_COLUMNS[key].toLowerCase());
    if (i === -1) errors.push('Missing column "' + MIGRATE_COLUMNS[key] + '" in the header row.');
    col[key] = i;
  });
  if (errors.length) return { events: events, days: days, errors: errors };

  for (let r = 1; r < grid.length; r++) {
    const row = grid[r];
    const cell = function (key) { return String(row[col[key]] === undefined ? '' : row[col[key]]).trim(); };
    if (row.every(function (c) { return String(c).trim() === ''; })) continue;

    const where = 'Row ' + (r + 1) + ' (' + (cell('id') || 'no id') + '): ';
    const rowErrors = [];

    const id = cell('id');
    if (!/^\d{4}\/\d{3,}$/.test(id)) rowErrors.push('Event ID "' + id + '" is not YYYY/NNN.');
    else if (seen[id]) rowErrors.push('Event ID ' + id + ' appears twice.');
    seen[id] = true;

    const date = migrate_parseDate(cell('date'));
    if (!date) rowErrors.push('date "' + cell('date') + '" is not yyyy-mm-dd. Re-import with conversion unticked.');

    const time = migrate_parseTime(cell('time'));
    if (!time) rowErrors.push('time "' + cell('time') + '" is not a time, "All day" or blank.');

    const money = {};
    ['advance', 'travel', 'total'].forEach(function (key) {
      money[key] = migrate_parseMoney(cell(key));
      if (money[key] === null) rowErrors.push(MIGRATE_COLUMNS[key] + ' "' + cell(key) + '" is not a number.');
    });

    if (rowErrors.length) {
      errors.push(where + rowErrors.join(' '));
      continue;
    }

    const party = migrate_splitOrganizer(cell('organizer'));
    if (party.direct) direct++;
    const status = migrate_status(cell('status'));

    events.push({
      event_id: id,
      event_name: cell('name'),
      organizer: party.organizer,
      organizer_contact_id: '',
      client_name: party.client_name,
      client_contact_id: '',
      location: cell('location'),
      map_link: '',
      first_date: date,
      last_date: date,
      day_count: 1,
      advance_paid: money.advance,
      travel_charges: money.travel,
      total_amount: money.total,
      balance_due: events_balance(money.total, money.advance),
      payment_status: status.payment_status,
      notes: status.note,
      created_at: now,
      created_by: 'owner',
      updated_at: now,
      updated_by: 'owner'
    });

    days.push({
      day_id: newId(),
      event_id: id,
      day_number: 1,
      day_name: '',
      date: date,
      all_day: time.all_day,
      start_time: time.start_time,
      end_time: '',
      location: ''
    });
  }

  // Tidy order in the sheet: by number. Identity never depends on row position.
  const num = function (id) { return parseInt(id.split('/')[1], 10) + 10000 * parseInt(id.split('/')[0], 10); };
  events.sort(function (a, b) { return num(a.event_id) - num(b.event_id); });
  days.sort(function (a, b) { return num(a.event_id) - num(b.event_id); });

  return { events: events, days: days, errors: errors, direct: direct };
}

/** "2026-07-02" -> Date at local midnight (script time zone), or null. */
function migrate_parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

/** "19:00", "19:00:00", "7:00 PM", "All day" or "" -> { all_day, start_time } or null. */
function migrate_parseTime(s) {
  if (s === '' || /^all\s*day$/i.test(s)) return { all_day: true, start_time: '' };
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    const pm = m[3].toLowerCase().charAt(0) === 'p';
    h = (h % 12) + (pm ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return { all_day: false, start_time: (h < 10 ? '0' : '') + h + ':' + m[2] };
}

/** "" and "-" -> '' (blank stays blank, never 0); "0" -> 0; "₹25,000" -> 25000; junk -> null. */
function migrate_parseMoney(s) {
  const t = s.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (t === '' || t === '-') return '';
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/**
 * "Direct …" rows are direct bookings: organizer blank, and whatever follows
 * "Direct" (minus a bare "Client") is the client's name. Anything else is the
 * event company.
 */
function migrate_splitOrganizer(s) {
  const m = /^direct\b\s*(.*)$/i.exec(s);
  if (!m) return { organizer: s, client_name: '', direct: false };
  const rest = m[1].trim();
  return { organizer: '', client_name: /^client$/i.test(rest) ? '' : rest, direct: true };
}

/** received (any case/spacing) -> Received; blank -> Pending; other text kept in notes. */
function migrate_status(s) {
  const t = s.trim().toLowerCase();
  if (t === 'received') return { payment_status: 'Received', note: '' };
  if (t === '') return { payment_status: 'Pending', note: '' };
  return { payment_status: 'Pending', note: 'Payment (imported): ' + s.trim() };
}

/** Writes records under the sheet's current headers, in one setValues(). */
function migrate_write(sheet, records) {
  if (!records.length) return;
  const map = sheets_headerMap(sheet);
  const width = sheet.getLastColumn();
  Object.keys(records[0]).forEach(function (key) {
    if (!(key in map)) throw new Error('The "' + sheet.getName() + '" tab has no "' + key + '" column. Run setupProject() first.');
  });
  const rows = records.map(function (rec) {
    const row = new Array(width).fill('');
    Object.keys(rec).forEach(function (key) { row[map[key]] = rec[key]; });
    return row;
  });
  sheet.getRange(2, 1, rows.length, width).setValues(rows);
}

function migrate_summary(built, ids) {
  const ev = built.events;
  const count = function (pred) { return ev.filter(pred).length; };
  return [
    'Imported ' + ev.length + ' events and ' + built.days.length + ' event days.',
    'First ' + ids[0] + ', last ' + ids[ids.length - 1] + '.',
    'Next generated id: ' + events_nextId(ids, 2026) + ' (2026), ' + events_nextId(ids, 2027) + ' (2027).',
    'All-day days: ' + built.days.filter(function (d) { return d.all_day; }).length + '.',
    'Payment: ' + count(function (e) { return e.payment_status === 'Received'; }) + ' Received, ' +
      count(function (e) { return e.payment_status === 'Pending'; }) + ' Pending.',
    'Direct bookings: ' + built.direct + ' (organizer blank; ' +
      count(function (e) { return e.client_name !== ''; }) + ' with a client name).',
    'Travel: ' + count(function (e) { return e.travel_charges === 0; }) + ' zero, ' +
      count(function (e) { return e.travel_charges === ''; }) + ' blank.',
    'Advance filled: ' + count(function (e) { return e.advance_paid !== ''; }) +
      '. Total filled: ' + count(function (e) { return e.total_amount !== ''; }) + '.'
  ].join('\n');
}
