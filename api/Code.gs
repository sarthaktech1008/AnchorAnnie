/**
 * The sync endpoint: one doPost.
 *
 * The app sends Content-Type text/plain;charset=utf-8 with a JSON string
 * body, so the browser never sends a CORS preflight (Apps Script cannot
 * answer one). Parse e.postData.contents; never expect application/json.
 *
 * ops: ping (validate passcode, return role), pull (everything), push
 * (upsert, delete, return everything plus tmp -> real id mapping).
 */
function doPost(e) {
  try {
    let req;
    try {
      req = JSON.parse(e && e.postData ? e.postData.contents : '');
    } catch (err) {
      return util_error('bad_request', 'The request body was not valid JSON.');
    }
    if (!req || typeof req !== 'object') {
      return util_error('bad_request', 'The request body was not a JSON object.');
    }

    // Reject a bad passcode before anything else happens.
    const role = util_requireAccess(req.passcode);
    if (!role) {
      return util_error('bad_passcode', 'That passcode was not recognised.');
    }

    switch (req.op) {
      case 'ping':
        return util_json({ ok: true, role: role });
      case 'pull':
        return util_json(code_pull(role));
      case 'push':
        return util_json(code_push(req, role));
      default:
        return util_error('bad_op', 'Unknown operation: ' + String(req.op));
    }
  } catch (err) {
    if (err && err.code) return util_error(err.code, err.message);
    console.error('doPost failed', err && err.stack ? err.stack : err);
    return util_error('server_error', 'The server hit an error: ' + (err && err.message ? err.message : err));
  }
}

function code_readTables(ss) {
  return {
    events: sheets_readTable(sheets_tab(ss, SHEETS_TAB_EVENTS), EVENTS_COLUMNS),
    days: sheets_readTable(sheets_tab(ss, SHEETS_TAB_DAYS), DAYS_COLUMNS),
    contacts: sheets_readTable(sheets_tab(ss, SHEETS_TAB_CONTACTS), CONTACTS_COLUMNS)
  };
}

function code_state(tables, tz) {
  const events = events_toJson(tables.events, tz);
  const days = days_toJson(tables.days, tz);
  // Rows added by hand often skip the computed columns: derive them from the
  // event's days so the app can place the event on the calendar.
  const byEvent = {};
  days.forEach(function (d) { (byEvent[d.event_id] = byEvent[d.event_id] || []).push(d.date); });
  events.forEach(function (e) {
    const dates = (byEvent[e.event_id] || []).sort();
    if (!dates.length) return;
    if (!e.first_date) e.first_date = dates[0];
    if (!e.last_date) e.last_date = dates[dates.length - 1];
    if (e.day_count === '') e.day_count = dates.length;
  });
  return { events: events, days: days, contacts: contacts_toJson(tables.contacts) };
}

/** Runs fn while holding the script lock, always releasing it. */
function code_withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) util_fail('busy', 'The register is busy. Try again in a moment.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function code_pull(role) {
  return code_withLock(function () {
    const tables = code_readTables(sheets_open());
    return Object.assign({ ok: true, role: role }, code_state(tables, util_tz()));
  });
}

function code_push(req, role) {
  // Validate (and refuse owner-only actions) before taking the lock.
  const contacts = contacts_parse(req.contacts);
  const events = events_parse(req, role);

  return code_withLock(function () {
    const tables = code_readTables(sheets_open());
    const result = { mapping: {}, rejected: contacts.rejected.concat(events.rejected) };
    const now = new Date();

    contacts_apply(tables.contacts, contacts.items);
    const tmpMap = events_apply(tables, events, role, now, result);

    if (contacts.items.length) sheets_writeTable(tables.contacts);
    if (events.items.length || events.deleted.length) {
      sheets_writeTable(tables.events);
      sheets_writeTable(tables.days);
    }
    if (Object.keys(result.mapping).length) events_tmpMapSave(tmpMap);

    return Object.assign({ ok: true, role: role }, code_state(tables, util_tz()), result);
  });
}

/**
 * Run from the editor after a push. Grants authorisation and confirms the
 * passcode properties resolve. Logs roles only, never the passcodes.
 */
function code_selfTest() {
  const props = PropertiesService.getScriptProperties();
  const tryPing = function (passcode) {
    const out = doPost({ postData: { contents: JSON.stringify({ op: 'ping', passcode: passcode }) } });
    return JSON.parse(out.getContent());
  };
  console.log('owner passcode ->', JSON.stringify(tryPing(props.getProperty('OWNER_PASSCODE') || '')));
  console.log('user passcode  ->', JSON.stringify(tryPing(props.getProperty('USER_PASSCODE') || '')));
  console.log('wrong passcode ->', JSON.stringify(tryPing('definitely-wrong')));
}
