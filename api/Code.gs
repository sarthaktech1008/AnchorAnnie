/**
 * The sync endpoint: one doPost.
 *
 * The app sends Content-Type text/plain;charset=utf-8 with a JSON string
 * body, so the browser never sends a CORS preflight (Apps Script cannot
 * answer one). Parse e.postData.contents; never expect application/json.
 *
 * Phase 1: only `ping` exists.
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
      default:
        return util_error('bad_op', 'Unknown operation: ' + String(req.op));
    }
  } catch (err) {
    console.error('doPost failed', err && err.stack ? err.stack : err);
    return util_error('server_error', 'The server hit an error: ' + (err && err.message ? err.message : err));
  }
}

/**
 * Run from the editor once after the first push. It grants the script its
 * authorisation, then confirms doPost and the passcode properties are wired up.
 * Logs roles only, never the passcodes.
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
