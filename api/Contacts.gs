/**
 * Contacts: upserted by contact_id (8-char id the app generates). Either role
 * may add or edit a contact. There is no contact deletion.
 */

const CONTACTS_COLUMNS = ['contact_id', 'name', 'phone', 'email', 'company', 'notes'];

/** Validates incoming contacts. Bad ones go to rejected; the rest are clean records. */
function contacts_parse(list) {
  const items = [];
  const rejected = [];
  (Array.isArray(list) ? list : []).slice(0, 500).forEach(function (c) {
    const id = util_text(c && c.contact_id, 8);
    if (!UTIL_ID8.test(id)) {
      rejected.push({ type: 'contact', id: id, message: 'Contact has an invalid id.' });
      return;
    }
    const name = util_text(c.name, 200);
    if (!name) {
      rejected.push({ type: 'contact', id: id, message: 'A contact needs a name.' });
      return;
    }
    items.push({
      contact_id: id,
      name: name,
      phone: util_text(c.phone, 40),
      email: util_text(c.email, 200),
      company: util_text(c.company, 200),
      notes: util_text(c.notes, 2000)
    });
  });
  return { items: items, rejected: rejected };
}

/** Upserts into the in-memory table. Last write wins. */
function contacts_apply(table, items) {
  const index = {};
  table.rows.forEach(function (row, i) {
    const id = String(sheets_get(table, row, 'contact_id')).trim();
    if (id) index[id] = i;
  });
  items.forEach(function (c) {
    let row;
    if (c.contact_id in index) {
      row = table.rows[index[c.contact_id]];
    } else {
      row = sheets_blankRow(table);
      table.rows.push(row);
      index[c.contact_id] = table.rows.length - 1;
    }
    CONTACTS_COLUMNS.forEach(function (name) { sheets_set(table, row, name, c[name]); });
  });
}

function contacts_toJson(table) {
  const out = [];
  table.rows.forEach(function (row) {
    const id = String(sheets_get(table, row, 'contact_id')).trim();
    if (!id) return;
    const c = {};
    CONTACTS_COLUMNS.forEach(function (name) { c[name] = String(sheets_get(table, row, name)).trim(); });
    out.push(c);
  });
  return out;
}

/** { contact_id: phone } for filling phone columns on event rows. */
function contacts_phoneIndex(table) {
  const out = {};
  table.rows.forEach(function (row) {
    const id = String(sheets_get(table, row, 'contact_id')).trim();
    if (id) out[id] = String(sheets_get(table, row, 'phone')).trim();
  });
  return out;
}
