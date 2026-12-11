/**
 * Shared helpers. All .gs files share one global namespace, so every
 * function here is prefixed util_.
 */

/** Serialises x as a JSON response. Never return a bare string or HtmlOutput. */
function util_json(x) {
  return ContentService
    .createTextOutput(JSON.stringify(x))
    .setMimeType(ContentService.MimeType.JSON);
}

/** A failed response the app can show as-is. */
function util_error(code, message) {
  return util_json({ ok: false, error: code, message: message });
}

/** An 8-char id (UUID slice) for day_id and contact_id. */
function util_shortId() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

/**
 * Resolves a passcode to 'owner', 'user', or null.
 * An unset Script Property never matches, so a blank passcode can never
 * get in on a half-configured project.
 */
function util_requireAccess(passcode) {
  if (typeof passcode !== 'string' || passcode.trim() === '') return null;
  const given = passcode.trim();
  const props = PropertiesService.getScriptProperties();
  const owner = props.getProperty('OWNER_PASSCODE');
  const user = props.getProperty('USER_PASSCODE');
  if (owner && given === owner) return 'owner';
  if (user && given === user) return 'user';
  return null;
}
