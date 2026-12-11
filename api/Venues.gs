/**
 * Venues: a list kept in the sheet (venue | map_link | notes), edited by hand.
 * The app reads it to suggest venues and their Maps links in the form.
 *
 * - The tab is created automatically the first time the endpoint runs.
 * - Rows are matched by venue name, case and spacing ignored.
 * - Edits from the app's Venues page replace that row's values (last write
 *   wins, like contacts); "was" carries the old name when it is renamed.
 * - A venue used in a saved event is added if it is new, and only ever fills
 *   a BLANK map_link, so a link checked by hand is never overwritten by it.
 */

const SHEETS_TAB_VENUES = 'Venues';
const VENUES_COLUMNS = ['venue', 'map_link', 'notes'];

function venues_key(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The Venues table; creates the tab (headers, formats) if it is missing. */
function venues_read(ss) {
  let sheet = ss.getSheetByName(SHEETS_TAB_VENUES);
  if (!sheet) sheet = ss.insertSheet(SHEETS_TAB_VENUES);
  if (!sheet.getLastColumn()) {
    setup_headers(sheet, SHEETS_SCHEMA[SHEETS_TAB_VENUES]);
    setup_formats(sheet);
  }
  return sheets_readTable(sheet, ['venue', 'map_link']);
}

/** Pushed venue edits: [{ venue, map_link, notes, was }], invalid ones dropped. */
function venues_parse(list) {
  const out = [];
  (Array.isArray(list) ? list : []).slice(0, 500).forEach(function (v) {
    const venue = util_text(v && v.venue, 300);
    const link = events_mapLink(v && v.map_link);
    if (!venue || link === null) return;
    out.push({ venue: venue, map_link: link, notes: util_text(v.notes, 2000), was: util_text(v.was, 300) });
  });
  return out;
}

/** Applies Venues-page edits: overwrite (or rename) the matching row, else add. */
function venues_edit(table, items) {
  let changed = false;
  items.forEach(function (v) {
    const find = function (name) {
      const key = venues_key(name);
      if (!key) return -1;
      for (let i = 0; i < table.rows.length; i++) {
        if (venues_key(sheets_get(table, table.rows[i], 'venue')) === key) return i;
      }
      return -1;
    };
    let i = v.was ? find(v.was) : -1;
    if (i < 0) i = find(v.venue);
    let row;
    if (i < 0) {
      row = sheets_blankRow(table);
      table.rows.push(row);
    } else {
      row = table.rows[i];
    }
    VENUES_COLUMNS.forEach(function (name) { sheets_set(table, row, name, v[name] || ''); });
    changed = true;
  });
  return changed;
}

/** Venues from the parts of pushed events. */
function venues_fromEvents(parsed) {
  const out = [];
  parsed.items.forEach(function (e) {
    e.days.forEach(function (d) {
      if (d.location) out.push({ venue: d.location, map_link: d.map_link || '', notes: '' });
    });
  });
  return out;
}

/** Adds new venues and fills blank links. Returns true if anything changed. */
function venues_apply(table, items) {
  const index = {};
  table.rows.forEach(function (row, i) {
    const key = venues_key(sheets_get(table, row, 'venue'));
    if (key && !(key in index)) index[key] = i;
  });
  let changed = false;
  items.forEach(function (v) {
    const key = venues_key(v.venue);
    if (!key) return;
    if (key in index) {
      const row = table.rows[index[key]];
      if (v.map_link && !String(sheets_get(table, row, 'map_link')).trim()) {
        sheets_set(table, row, 'map_link', v.map_link);
        changed = true;
      }
      if (v.notes && !String(sheets_get(table, row, 'notes') || '').trim()) {
        sheets_set(table, row, 'notes', v.notes);
        changed = true;
      }
      return;
    }
    const row = sheets_blankRow(table);
    VENUES_COLUMNS.forEach(function (name) { sheets_set(table, row, name, v[name] || ''); });
    table.rows.push(row);
    index[key] = table.rows.length - 1;
    changed = true;
  });
  return changed;
}

function venues_toJson(table) {
  if (!table) return [];
  const out = [];
  table.rows.forEach(function (row) {
    const venue = String(sheets_get(table, row, 'venue')).trim();
    if (!venue) return;
    out.push({
      venue: venue,
      map_link: String(sheets_get(table, row, 'map_link')).trim(),
      notes: String(sheets_get(table, row, 'notes') === undefined ? '' : sheets_get(table, row, 'notes')).trim()
    });
  });
  return out;
}
